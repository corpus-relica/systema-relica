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
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';

/**
 * Kind phrase-authoring — E2E (#872, 5th T2 child of #852)
 *
 * Two write methods, both invoked ON KIND entities → wired 1727 (static),
 * dispatched via the 1146 chain:
 *
 *   addInversePhrase(phrase)  on relation 2850 — writes a 1986 inverse-phrase
 *     fact. Inverse phrases are relation-exclusive (DB: 873/874 of 1986 facts
 *     are under 2850).
 *   addSynonym(phrase)        on anything 730000 — writes a 1981 synonym fact.
 *     Synonyms are universal (DB: 58% of 1981 facts are NON-relations —
 *     aspects, physical objects, occurrences), so mounted on the root so it
 *     dispatches on every kind. Mirrors #870's universal `owns` mount.
 *
 * Both facts are SELF-REFERENTIAL: `lh_object_uid = rh_object_uid = kind`,
 * with the NEW phrase in `lh_object_name` and the forward/canonical phrase in
 * `rh_object_name` (per queries.pg.ts:349/357 + gellish-base:616-618). The DSL
 * expresses this via the #872 `[lhName=$phrase]` bracket-metadata primitive,
 * which overrides `lh_object_name` from the `$phrase` param while `$self`'s
 * resolved name supplies the forward phrase in rh.
 *
 * Fixture:
 *   relR  ⊂ 2850    (relation kind)
 *   poP   ⊂ 730044  (physical object kind — a NON-relation, exercises the
 *                    730000 mount and the addInversePhrase negative case)
 *
 * Methods are LEFT DEFINED afterwards (the definitions are the deliverable).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Kind phrase-authoring — E2E (#872)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const RELATION_ROOT_UID = 2850;
  const ANYTHING_UID = 730000;
  const INVERSE_PHRASE_REL = 1986;
  const SYNONYM_REL = 1981;

  let collectionUid: number;

  // Fixture
  let relR: number;
  let relRName: string;
  let poP: number;
  let poPName: string;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `kpa_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const createKind = async (
    supertypeUid: number,
    supertypeName: string,
    name: string,
  ): Promise<number> => {
    const kindUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, $5, $6)`,
      [factUid, kindUid, name, supertypeUid, supertypeName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${kindUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(kindUid);
    return kindUid;
  };

  // Duplicate-guarded (#892): the fact's identity is the phrase in
  // lh_object_name, so the guard needs the query-side [lhName=$phrase] filter
  // — a bare `$self > rel > $self` not_exists guard would wrongly block a
  // second, DIFFERENT phrase. Same phrase → no-op; new phrase → written.
  const ADD_INVERSE_PHRASE_DSL = [
    'let $self = $entityUid.$entityName',
    `let $existing = query: $self > ${INVERSE_PHRASE_REL} > $self [lhName=$phrase]`,
    'if: $existing not_exists',
    `  $self > ${INVERSE_PHRASE_REL} > $self [lhName=$phrase]`,
  ].join('\n');

  const ADD_SYNONYM_DSL = [
    'let $self = $entityUid.$entityName',
    `let $existing = query: $self > ${SYNONYM_REL} > $self [lhName=$phrase]`,
    'if: $existing not_exists',
    `  $self > ${SYNONYM_REL} > $self [lhName=$phrase]`,
  ].join('\n');

  const PHRASE_PARAM = [
    {
      name: 'phrase',
      type: 'string',
      required: true,
      description: 'The phrase to record.',
    },
  ];

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });
    redis = new Redis({
      host: 'localhost',
      port: 6379,
      password: 'redis',
      lazyConnect: true,
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn(
        'Skipping E2E: PostgreSQL unavailable.',
        (err as Error).message,
      );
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

      const linearizationService = new LinearizationService(
        graphService,
        null as any,
      );
      cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(
        graphService,
        cacheService,
      );
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      // Write methods, but only lateral (1981/1986) facts on the target kind —
      // stub validation (as #854/#869/#870/#871) rather than wiring the
      // FactService↔Validation cycle.
      const conceptStub = { deleteEntity: jest.fn() } as any;
      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptStub,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );
      typeDetector = new TypeDetectorService(graphService, cacheService);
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

      // Passthrough resolution — invoke() returns the raw MethodResult
      // (createdFacts + empty returnMap), which we assert against the DB.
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

      // ----- Author the two methods (idempotent), both 1727 (static) -----
      // addInversePhrase — relation-exclusive, on 2850
      if (!(await registry.lookup(RELATION_ROOT_UID, 'addInversePhrase'))) {
        await authorService.defineMethod(
          'addInversePhrase',
          RELATION_ROOT_UID,
          PHRASE_PARAM as any,
          ADD_INVERSE_PHRASE_DSL,
          undefined,
          'Record an inverse phrase (1986) for this relation kind. Written as a ' +
            'self-referential fact with the phrase in lh_object_name and the ' +
            'forward/canonical phrase in rh_object_name.',
          true, // static → 1727 (the kind itself has this method)
        );
      }
      // addSynonym — universal, on 730000 (anything)
      if (!(await registry.lookup(ANYTHING_UID, 'addSynonym'))) {
        await authorService.defineMethod(
          'addSynonym',
          ANYTHING_UID,
          PHRASE_PARAM as any,
          ADD_SYNONYM_DSL,
          undefined,
          'Record a synonym term (1981) for this kind. Written as a ' +
            'self-referential fact with the synonym in lh_object_name and the ' +
            'forward/canonical name in rh_object_name.',
          true,
        );
      }

      // ----- Fixture graph -----
      relRName = uniqueName('relR');
      relR = await createKind(RELATION_ROOT_UID, 'relation', relRName);
      poPName = uniqueName('poP');
      poP = await createKind(PHYSICAL_OBJECT_UID, 'physical object', poPName);

      // Warm lineage caches (dispatch walks)
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const relLineage = await cacheService.lineageOf(RELATION_ROOT_UID);
      if (poLineage.length === 0 || relLineage.length === 0) {
        console.warn('Skipping E2E: base lineage caches not populated.');
        return;
      }
      await cacheService.addToEntityLineageCache(relR, [relR, ...relLineage]);
      await cacheService.addToEntityLineageCache(poP, [poP, ...poLineage]);

      servicesReady = true;
    } catch (err) {
      console.warn(
        'Skipping E2E: service construction failed.',
        (err as Error).message,
      );
    }
  }, 30000);

  afterAll(async () => {
    if (pgPool && createdEntityUids.length > 0) {
      // Self-referential 1981/1986 facts live on the fixture kinds, so the
      // entity-based sweep also removes the phrases written by the methods.
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          );
        } catch {
          /* ignore */
        }
      }
      if (redis) {
        for (const uid of createdEntityUids) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch {
            /* ignore */
          }
        }
      }
    }
    if (pgPool && createdFactUids.length > 0) {
      try {
        await pgPool.query(`DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`, [
          createdFactUids,
        ]);
      } catch {
        /* ignore */
      }
    }
    if (graphService) {
      try {
        await graphService.onModuleDestroy?.();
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
      null,
      collectionUid,
    );
    const raw = resolved.raw ?? resolved;
    for (const fu of raw?.createdFacts ?? []) createdFactUids.push(Number(fu));
    return raw;
  };

  const fetchFact = async (factUid: number) => {
    const rows = await pgPool.query(
      `SELECT lh_object_uid, lh_object_name, rel_type_uid, rh_object_uid, rh_object_name
       FROM facts WHERE fact_uid = $1`,
      [factUid],
    );
    return rows.rows[0];
  };

  // ---- addInversePhrase (relation kind, 2850) ----

  it('addInversePhrase writes a self-referential 1986 fact with the phrase in lh_object_name', async () => {
    if (!servicesReady) return;
    const phrase = uniqueName('is an inverse-test of');
    const result = await invoke(relR, 'addInversePhrase', { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(Number(fact.rel_type_uid)).toBe(INVERSE_PHRASE_REL);
    expect(Number(fact.lh_object_uid)).toBe(relR);
    expect(Number(fact.rh_object_uid)).toBe(relR); // self-referential
    expect(fact.lh_object_name).toBe(phrase); // the NEW inverse phrase
    expect(fact.rh_object_name).toBe(relRName); // forward/canonical phrase
  }, 20000);

  // ---- addSynonym on a relation kind (dispatched from 730000) ----

  it('addSynonym writes a self-referential 1981 fact on a relation kind', async () => {
    if (!servicesReady) return;
    const phrase = uniqueName('rel-synonym-test');
    const result = await invoke(relR, 'addSynonym', { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(Number(fact.rel_type_uid)).toBe(SYNONYM_REL);
    expect(Number(fact.lh_object_uid)).toBe(relR);
    expect(Number(fact.rh_object_uid)).toBe(relR);
    expect(fact.lh_object_name).toBe(phrase);
    expect(fact.rh_object_name).toBe(relRName);
  }, 20000);

  // ---- addSynonym on a NON-relation kind (proves the 730000 mount) ----

  it('addSynonym dispatches on a non-relation kind (physical object) via the 730000 mount', async () => {
    if (!servicesReady) return;
    const phrase = uniqueName('po-synonym-test');
    const result = await invoke(poP, 'addSynonym', { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(Number(fact.rel_type_uid)).toBe(SYNONYM_REL);
    expect(Number(fact.lh_object_uid)).toBe(poP);
    expect(Number(fact.rh_object_uid)).toBe(poP);
    expect(fact.lh_object_name).toBe(phrase);
    expect(fact.rh_object_name).toBe(poPName);
  }, 20000);

  // ---- negative: addInversePhrase is relation-only (not on 730000) ----

  it('addInversePhrase does NOT dispatch on a non-relation kind (relation-only mount)', async () => {
    if (!servicesReady) return;
    await expect(
      invoke(poP, 'addInversePhrase', { phrase: uniqueName('nope') }),
    ).rejects.toThrow(/No method "addInversePhrase"/);
  }, 20000);

  // ---- duplicate-safety (#892): [lhName=$phrase] query filter guard ----

  it('addInversePhrase is duplicate-safe: same phrase no-ops, different phrase still writes', async () => {
    if (!servicesReady) return;
    const phrase = uniqueName('dup-inverse of');
    const first = await invoke(relR, 'addInversePhrase', { phrase });
    expect(first.createdFacts).toHaveLength(1);

    // Same phrase again → guard matches by lh_object_name → no duplicate
    const again = await invoke(relR, 'addInversePhrase', { phrase });
    expect(again.createdFacts ?? []).toHaveLength(0);
    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts
       WHERE lh_object_uid = $1 AND rh_object_uid = $1
         AND rel_type_uid = $2 AND lh_object_name = $3`,
      [relR, INVERSE_PHRASE_REL, phrase],
    );
    expect(rows.rows).toHaveLength(1);

    // A DIFFERENT phrase is NOT blocked (the guard filters on the phrase,
    // not on mere existence of any 1986 fact)
    const other = await invoke(relR, 'addInversePhrase', {
      phrase: uniqueName('other-inverse of'),
    });
    expect(other.createdFacts).toHaveLength(1);
  }, 20000);

  it('addSynonym is duplicate-safe: same phrase no-ops, different phrase still writes', async () => {
    if (!servicesReady) return;
    const phrase = uniqueName('dup-synonym');
    const first = await invoke(poP, 'addSynonym', { phrase });
    expect(first.createdFacts).toHaveLength(1);

    const again = await invoke(poP, 'addSynonym', { phrase });
    expect(again.createdFacts ?? []).toHaveLength(0);
    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts
       WHERE lh_object_uid = $1 AND rh_object_uid = $1
         AND rel_type_uid = $2 AND lh_object_name = $3`,
      [poP, SYNONYM_REL, phrase],
    );
    expect(rows.rows).toHaveLength(1);

    const other = await invoke(poP, 'addSynonym', {
      phrase: uniqueName('other-synonym'),
    });
    expect(other.createdFacts).toHaveLength(1);
  }, 20000);

  // ---- read-back through the canonical readers ----

  it('the written phrases are surfaced by getInverses / getSynonyms', async () => {
    if (!servicesReady) return;
    const inversePhrase = uniqueName('readback-inverse');
    const synonymPhrase = uniqueName('readback-synonym');
    await invoke(relR, 'addInversePhrase', { phrase: inversePhrase });
    await invoke(relR, 'addSynonym', { phrase: synonymPhrase });

    const gbs = new GellishBaseService(graphService, cacheService);
    const inverses = await gbs.getInverses(relR, [collectionUid]);
    const synonyms = await (gbs as any)._getSynonymsInternal(relR);
    expect(inverses.some((f: any) => f.lh_object_name === inversePhrase)).toBe(
      true,
    );
    expect(synonyms.some((f: any) => f.lh_object_name === synonymPhrase)).toBe(
      true,
    );
  }, 20000);
});
