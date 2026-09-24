import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodAuthorService } from '../../method-author.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { EntityRetrievalService } from '../../../entity-retrieval/entity-retrieval.service';
import { ValidationService } from '../../../validation/validation.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from '../../../../test/e2e/harness';

/**
 * reclassify(newKindUid) — E2E (#868)
 *
 * reclassify swaps an individual's 1225 classification, but ONLY if the roles it
 * plays in its existing lateral relations remain valid under the new kind. The
 * gate is the DSL `assert: reclassificationValid($self, $newKind)` step →
 * FactService.validateReclassification (delta-checked role-playability re-run of
 * the individual's facts with a kindOverride).
 *
 * Fixture constructs a genuine role constraint:
 *   - relR requires role1 (4731) + role2 (4733)
 *   - kindA can play both roles (4714); kindA2 ⊂ kindA (inherits); kindB cannot
 *   - individual `ind` (kindA) participates: `ind > relR > other`
 * Then:
 *   - reclassify(ind → kindA2)  → SUCCEEDS (subtype still plays role1)
 *   - reclassify(ind → kindB)   → REJECTED (kindB can't play role1)
 *
 * This method is instance-wired (2069) to 730000 — any individual can be
 * reclassified. Left defined afterwards (live DB owns the definition).
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 *
 * Since #1048 this spec runs on a throwaway clone of the database: the
 * definitions it upserts are tested here but no longer reach the dev graph
 * by running it. Deploying them is #1056.
 */
describe('reclassify(newKindUid) — E2E (#868)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  const ANYTHING_UID = 730000;
  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const REQ_ROLE1 = 4731;
  const REQ_ROLE2 = 4733;
  const CAN_PLAY = 4714;
  const CLASSIFICATION = 1225;

  let collectionUid: number;

  // Fixture kinds/roles/relation
  let kindA: number;
  let kindA2: number; // ⊂ kindA — compatible reclassify target
  let kindB: number; // ⊂ PO, sibling of A — incompatible target
  let role1: number;
  let role2: number;
  let relR: number;
  let relRName: string;
  let otherUid: number;

  const suffix = `rc_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const createKind = async (
    supertypeUid: number,
    supertypeName: string,
    name: string,
  ): Promise<number> => {
    // FactService maintains the kind's lineage and its ancestors' subtypes.
    const { uid } = await mintKind(factService, {
      name,
      parentUid: supertypeUid,
      parentName: supertypeName,
      collectionUid,
    });
    return uid;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  // `coll` overrides the fact's collection: a different UID simulates a
  // collection the caller cannot see (#898); explicit null = uncollected
  // (visible to all). Default = the suite's visible collection.
  const insertFact = async (
    lhUid: number,
    lhName: string,
    relUid: number,
    relName: string,
    rhUid: number,
    rhName: string,
    coll?: number | null,
  ): Promise<number> => {
    const [row] = await insertFacts(factService, [
      {
        lh_object_uid: lhUid,
        lh_object_name: lhName,
        rel_type_uid: relUid,
        rel_type_name: relName,
        rh_object_uid: rhUid,
        rh_object_name: rhName,
        collection_uid: coll === undefined ? collectionUid : coll,
      },
    ]);
    return Number(row.fact_uid);
  };

  const RECLASSIFY_DSL = [
    'let $self = $entityUid.$entityName',
    'let $newKind = $newKindUid.$newKindName',
    'let $grounding = query: $newKind > 1146 > *',
    'let $existingClass = query: $self > 1225 > *',
    'let [$oldFactUids, $oldKindEntities] = query: $self > 1225 > *',
    'guard: $grounding exists',
    'guard: $existingClass exists',
    'assert: reclassificationValid($self, $newKind)',
    'for_each $f, $k in $oldFactUids, $oldKindEntities:',
    '  deprecate: $f',
    'let $newClassFact = $self > 1225 > $newKind',
    'return $newClassFact',
  ].join('\n');

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
      return;
    }
    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      // Wire a REAL ValidationService (reclassify's gate must actually fire).
      // Break the FactService ↔ ValidationService ↔ EntityRetrievalService cycle
      // by constructing FactService with a null validationService, then patching.
      const conceptStub = { deleteEntity: jest.fn() } as any;
      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptStub,
        uidService,
        null as any, // validationService — patched below
        { executeQuery: jest.fn() } as any,
      );
      const entityRetrieval = new EntityRetrievalService(
        cacheService,
        graphService,
        factService,
      );
      const validationService = new ValidationService(
        entityRetrieval,
        gellishBaseService,
      );
      (factService as any).validationService = validationService;

      const conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );
      const typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(
        graphService,
        gellishBaseService,
        converter,
        processor,
      );
      const interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
          raw,
        }),
      };

      runtime = new MethodRuntimeService(
        registry,
        interpreter,
        factService,
        gellishBaseService,
        cacheService,
        conceptService as any,
        graphService,
        passthroughResolution as any,
        typeDetector,
      );

      authorService = new MethodAuthorService(
        registry,
        factService,
        uidService,
        graphService,
      );

      // Define reclassify on 730000, instance-wired (2069 — dispatches on individuals)
      const existing = await registry.lookup(ANYTHING_UID, 'reclassify');
      if (!existing) {
        await authorService.defineMethod(
          'reclassify',
          ANYTHING_UID,
          [
            {
              name: 'newKindUid',
              type: 'uid',
              required: true,
              description: 'UID of the kind to reclassify this individual under',
            },
          ] as any,
          RECLASSIFY_DSL,
          [
            {
              key: 'newClassFact',
              description: 'The new 1225 classification fact',
            },
          ] as any,
          'Reclassify an individual to a new kind, but only if the roles it plays ' +
            'in its existing relations remain valid under the new kind.',
          false, // instance-wired → 2069
        );
      } else if (existing.definition !== RECLASSIFY_DSL) {
        await authorService.updateDefinition(existing.entityUid!, {
          dsl: RECLASSIFY_DSL,
        } as any);
      }

      // ----- Fixture graph -----
      kindA = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('KindA'));
      kindA2 = await createKind(kindA, uniqueName('KindA'), uniqueName('KindA2'));
      kindB = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('KindB'));
      role1 = await createKind(ROLE_ROOT_UID, 'role', uniqueName('role1'));
      role2 = await createKind(ROLE_ROOT_UID, 'role', uniqueName('role2'));
      relR = await createKind(RELATION_ROOT_UID, 'relation', uniqueName('relR'));
      relRName = uniqueName('relR');

      // relR requires role1 (role-1) and role2 (role-2)
      await insertFact(relR, relRName, REQ_ROLE1, 'requires role-1 as a', role1, uniqueName('role1'));
      await insertFact(relR, relRName, REQ_ROLE2, 'requires role-2 as a', role2, uniqueName('role2'));
      // kindA can play BOTH roles; kindB can play neither
      await insertFact(kindA, uniqueName('KindA'), CAN_PLAY, 'can play role', role1, uniqueName('role1'));
      await insertFact(kindA, uniqueName('KindA'), CAN_PLAY, 'can play role', role2, uniqueName('role2'));

      // other individual (kindA) fills role-2 of the participation fact
      otherUid = await createIndividual(kindA, uniqueName('KindA'), uniqueName('other'));

      // FactService maintained the fixture kinds' lineage caches and put relR
      // in the 2850 descendant cone (getAllRelatedFacts needs it there to see
      // the `ind > relR > other` participation fact).

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (redis) {
      try {
        redis.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  }, 15000);

  const invoke = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const resolved: any = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  // Fresh individual (kindA) with a participation fact `ind > relR > other`.
  const freshParticipant = async (label: string): Promise<number> => {
    const ind = await createIndividual(kindA, uniqueName('KindA'), uniqueName(label));
    await insertFact(ind, uniqueName(label), relR, relRName, otherUid, uniqueName('other'));
    return ind;
  };

  it('reclassify to a compatible subtype (kindA2) succeeds — swaps 1225', async () => {
    if (!servicesReady) return;

    const ind = await freshParticipant('indOK');

    const result = await invoke(ind, 'reclassify', { newKindUid: kindA2 });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts).toHaveLength(1);
    expect(result.deletedFacts).toHaveLength(1);

    // old 1225 (→kindA) deprecated, new 1225 (→kindA2) present
    const classRows = await pgPool.query(
      `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ind, CLASSIFICATION],
    );
    expect(classRows.rows).toHaveLength(1);
    expect(Number(classRows.rows[0].rh_object_uid)).toBe(kindA2);
  }, 20000);

  it('reclassify to an incompatible kind (kindB) is rejected — no swap', async () => {
    if (!servicesReady) return;

    const ind = await freshParticipant('indBad');

    await expect(invoke(ind, 'reclassify', { newKindUid: kindB })).rejects.toThrow(
      /reclassify blocked|cannot become|can't play/i,
    );

    // classification unchanged — still kindA
    const classRows = await pgPool.query(
      `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ind, CLASSIFICATION],
    );
    expect(classRows.rows).toHaveLength(1);
    expect(Number(classRows.rows[0].rh_object_uid)).toBe(kindA);
  }, 20000);

  // ---------------------------------------------------------------------------
  // #892 — delta-check core branch: pre-existing invalid facts never block, and
  // never appear as violations; only swap-CAUSED breaks are reported.
  // ---------------------------------------------------------------------------
  it('delta-check ignores pre-existing invalid facts — only swap-caused breaks are violations', async () => {
    if (!servicesReady) return;

    // relS requires roleX for BOTH roles, and NO fixture kind can play roleX —
    // so `ind > relS > other` is invalid under kindA already (pre-existing bad
    // data) and stays invalid under every target kind.
    const roleXName = uniqueName('roleX');
    const roleX = await createKind(ROLE_ROOT_UID, 'role', roleXName);
    const relSName = uniqueName('relS');
    const relS = await createKind(RELATION_ROOT_UID, 'relation', relSName);
    await insertFact(relS, relSName, REQ_ROLE1, 'requires role-1 as a', roleX, roleXName);
    await insertFact(relS, relSName, REQ_ROLE2, 'requires role-2 as a', roleX, roleXName);

    const ind = await freshParticipant('indDelta'); // valid: ind > relR > other
    await insertFact(ind, uniqueName('indDelta'), relS, relSName, otherUid, uniqueName('other'));

    // Incompatible target: ONLY the relR fact is a violation — the relS fact
    // was invalid before the swap, so the delta-check skips it.
    const verdictB = await factService.validateReclassification(ind, kindB, [
      collectionUid,
    ]);
    expect(verdictB.valid).toBe(false);
    expect(verdictB.violations.map((v) => v.relTypeUid)).toEqual([relR]);

    // Compatible target: zero violations — pre-existing bad data never blocks.
    const verdictA2 = await factService.validateReclassification(ind, kindA2, [
      collectionUid,
    ]);
    expect(verdictA2.valid).toBe(true);
    expect(verdictA2.violations).toHaveLength(0);

    // End-to-end: the reclassify succeeds despite the invalid lateral fact.
    const result = await invoke(ind, 'reclassify', { newKindUid: kindA2 });
    expect(result.createdFacts).toHaveLength(1);
  }, 30000);

  // ---------------------------------------------------------------------------
  // #892 — RH-side coverage: the kindOverride must also apply when the
  // individual is the RH object of a participation fact (plays role-2).
  // ---------------------------------------------------------------------------
  it('rejects a role-breaking reclassify when the individual is on the RH side', async () => {
    if (!servicesReady) return;

    const indName = uniqueName('indRh');
    const ind = await createIndividual(kindA, uniqueName('KindA'), indName);
    // participation with ind on the RH: other > relR > ind (ind plays role-2)
    await insertFact(otherUid, uniqueName('other'), relR, relRName, ind, indName);

    // kindB can't play role2 → rejected even though ind is the RH object
    await expect(invoke(ind, 'reclassify', { newKindUid: kindB })).rejects.toThrow(
      /reclassify blocked|cannot become|can't play/i,
    );
    const classRows = await pgPool.query(
      `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ind, CLASSIFICATION],
    );
    expect(Number(classRows.rows[0].rh_object_uid)).toBe(kindA);

    // …and a compatible subtype still succeeds from the RH side
    const result = await invoke(ind, 'reclassify', { newKindUid: kindA2 });
    expect(result.createdFacts).toHaveLength(1);
  }, 30000);

  // ---------------------------------------------------------------------------
  // #892 — fail CLOSED: an empty 2850 cone must abort validation (it would
  // otherwise hide every participation fact and wave the swap through).
  // ---------------------------------------------------------------------------
  it('validateReclassification fails CLOSED when the relation cone cache is empty', async () => {
    if (!servicesReady) return;

    const spy = jest
      .spyOn(cacheService, 'allDescendantsOf')
      .mockResolvedValueOnce([] as any);
    try {
      await expect(
        factService.validateReclassification(otherUid, kindB, [collectionUid]),
      ).rejects.toThrow(/relation cone cache .* empty/i);
    } finally {
      spy.mockRestore();
    }
  }, 20000);

  // ---------------------------------------------------------------------------
  // #898 — validate globally, deny opaquely. The enumeration ignores the
  // caller's visibleCollections; a violation on an unseen fact rejects with a
  // generic privileges-style denial that leaks NO detail (fact UID, rel type,
  // collection, count) and never confirms the unseen fact exists.
  // ---------------------------------------------------------------------------
  describe('#898 — global validation, opaque denial', () => {
    // A collection UID guaranteed disjoint from the caller's visibility.
    // facts.collection_uid has no FK, so a fabricated UID is a valid fixture.
    const hiddenCollectionUid = 999999901;

    it('violation on an unseen-collection fact → restricted, violations redacted, generic 422', async () => {
      if (!servicesReady) return;

      const indName = uniqueName('indHidden');
      const ind = await createIndividual(kindA, uniqueName('KindA'), indName);
      // Participation fact lives in a collection the caller CANNOT see.
      const hiddenFactUid = await insertFact(
        ind,
        indName,
        relR,
        relRName,
        otherUid,
        uniqueName('other'),
        hiddenCollectionUid,
      );

      // Direct validator: globally invalid, but the caller-visible detail is empty.
      const verdict = await factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict.valid).toBe(false);
      expect(verdict.restricted).toBe(true);
      expect(verdict.violations).toHaveLength(0);

      // Empty visibleCollections used to enumerate NOTHING and wave the swap
      // through (fail-open); global enumeration closes that too.
      const verdictEmpty = await factService.validateReclassification(
        ind,
        kindB,
        [],
      );
      expect(verdictEmpty.valid).toBe(false);
      expect(verdictEmpty.restricted).toBe(true);
      expect(verdictEmpty.violations).toHaveLength(0);

      // Full invoke path: generic denial, zero leak, no swap.
      let thrown: Error | undefined;
      try {
        await invoke(ind, 'reclassify', { newKindUid: kindB });
      } catch (err) {
        thrown = err as Error;
      }
      expect(thrown).toBeDefined();
      expect(thrown!.message).toMatch(/privileges do not permit/i);
      expect(thrown!.message).not.toContain(String(hiddenFactUid));
      expect(thrown!.message).not.toContain(String(relR));
      expect(thrown!.message).not.toContain(String(hiddenCollectionUid));
      expect(thrown!.message).not.toMatch(/would break|relation\(s\)/i);

      const classRows = await pgPool.query(
        `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
        [ind, CLASSIFICATION],
      );
      expect(classRows.rows).toHaveLength(1);
      expect(Number(classRows.rows[0].rh_object_uid)).toBe(kindA);
    }, 30000);

    it('violation on visible facts only → not restricted, detailed rejection unchanged', async () => {
      if (!servicesReady) return;

      const ind = await freshParticipant('indVisible');

      const verdict = await factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict.valid).toBe(false);
      expect(verdict.restricted).toBe(false);
      expect(verdict.violations).toHaveLength(1);
      expect(verdict.violations[0].relTypeUid).toBe(relR);

      // The detailed message still names the offending relation.
      let thrown: Error | undefined;
      try {
        await invoke(ind, 'reclassify', { newKindUid: kindB });
      } catch (err) {
        thrown = err as Error;
      }
      expect(thrown).toBeDefined();
      expect(thrown!.message).toMatch(/would break/i);
      expect(thrown!.message).toContain(String(relR));
      expect(thrown!.message).not.toMatch(/privileges do not permit/i);
    }, 30000);

    it('unseen fact that survives the swap does not block — no false positives from global enumeration', async () => {
      if (!servicesReady) return;

      const indName = uniqueName('indHiddenOk');
      const ind = await createIndividual(kindA, uniqueName('KindA'), indName);
      await insertFact(
        ind,
        indName,
        relR,
        relRName,
        otherUid,
        uniqueName('other'),
        hiddenCollectionUid,
      );

      // kindA2 ⊂ kindA still plays both roles — the hidden fact is fine.
      const verdict = await factService.validateReclassification(ind, kindA2, [
        collectionUid,
      ]);
      expect(verdict.valid).toBe(true);
      expect(verdict.restricted).toBe(false);
      expect(verdict.violations).toHaveLength(0);

      const result = await invoke(ind, 'reclassify', { newKindUid: kindA2 });
      expect(result.createdFacts).toHaveLength(1);
    }, 30000);

    it('violation on an uncollected fact (collection_uid NULL) → visible to all, detailed', async () => {
      if (!servicesReady) return;

      const indName = uniqueName('indNullColl');
      const ind = await createIndividual(kindA, uniqueName('KindA'), indName);
      await insertFact(
        ind,
        indName,
        relR,
        relRName,
        otherUid,
        uniqueName('other'),
        null,
      );

      const verdict = await factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict.valid).toBe(false);
      expect(verdict.restricted).toBe(false);
      expect(verdict.violations).toHaveLength(1);
      expect(verdict.violations[0].relTypeUid).toBe(relR);
    }, 30000);
  });
});
