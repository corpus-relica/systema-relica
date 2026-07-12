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
 * addQualification — E2E (#873, 6th T2 child of #852)
 *
 * `addQualification(name)` authors a qualitative value into an aspect kind's
 * vocabulary via rel 1726 ("is a qualification of"). Kind-wired 1727 (static)
 * on the ASPECT ROOT 790229 — dispatched via the aspect kind's own 1146 chain.
 *
 * Unlike #872's phrase methods (self-referential facts), this MINTS a NEW
 * qualification entity Q and writes `Q > 1726 > aspectKind` (role-1 4328
 * qualifier / role-2 4329 nature). Idempotent: `findOrNew($name, 1726, $self)`
 * interns Q (reuse existing same-named qualifier under $self, else mint), and a
 * `query:` + `if: not_exists` dup-guard skips the write on reuse
 * (submitBinaryFacts has no ON CONFLICT).
 *
 *   DSL:
 *     let $self = $entityUid.$entityName
 *     let $q = findOrNew($name, 1726, $self)
 *     let $existing = query: $q > 1726 > $self
 *     if: $existing not_exists
 *       let $f = $q > 1726 > $self
 *     return:
 *       qualification: $q
 *
 * Mount is aspect-EXCLUSIVE (not universal like #872 addSynonym): the 48% of
 * live 1726 usage that is non-aspect is bulk-imported reference data (units of
 * measure grouped under a "scale" entity; enumerated occurrence sub-kinds), not
 * interactive vocabulary authoring. Test 4 proves a non-aspect kind can't
 * dispatch it.
 *
 * Fixture:
 *   aspectA ⊂ 790229  (aspect kind — the vocabulary owner)
 *   poP     ⊂ 730044  (physical object kind — non-aspect, negative case)
 *
 * The method is LEFT DEFINED afterwards (the definition is the deliverable).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('addQualification — E2E (#873)', () => {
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

  const ASPECT_ROOT_UID = 790229;
  const PHYSICAL_OBJECT_UID = 730044;
  const QUALIFICATION_REL = 1726;

  let collectionUid: number;

  // Fixture
  let aspectA: number;
  let aspectAName: string;
  let poP: number;
  let poPName: string;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `addqual_e2e_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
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

  const ADD_QUALIFICATION_DSL = [
    'let $self = $entityUid.$entityName',
    `let $q = findOrNew($name, ${QUALIFICATION_REL}, $self)`,
    `let $existing = query: $q > ${QUALIFICATION_REL} > $self`,
    'if: $existing not_exists',
    `  let $f = $q > ${QUALIFICATION_REL} > $self`,
    'return:',
    '  qualification: $q',
  ].join('\n');

  const NAME_PARAM = [
    {
      name: 'name',
      type: 'string',
      required: true,
      description:
        "The qualification value name to add to this aspect kind's vocabulary.",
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

      // Only lateral (1726) + minted-entity facts on throwaway fixtures — stub
      // validation (as #854/#869/#870/#871/#872) rather than wiring the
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
      // ({ createdFacts, returnMap }), which we assert against the DB.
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

      // ----- Author addQualification (idempotent), static (1727) on 790229 -----
      if (!(await registry.lookup(ASPECT_ROOT_UID, 'addQualification'))) {
        await authorService.defineMethod(
          'addQualification',
          ASPECT_ROOT_UID,
          NAME_PARAM as any,
          ADD_QUALIFICATION_DSL,
          undefined,
          "Add a qualitative value to this aspect kind's vocabulary: mint (or " +
            'reuse) a qualification entity named `name` and wire it `Q > 1726 > ' +
            'self` (qualifier-first). Idempotent — a repeat call with the same ' +
            'name is a no-op (findOrNew intern + not_exists guard).',
          true, // static → 1727 (the kind itself has this method)
        );
      }

      // ----- Fixture graph -----
      aspectAName = uniqueName('aspectA');
      aspectA = await createKind(ASPECT_ROOT_UID, 'aspect', aspectAName);
      poPName = uniqueName('poP');
      poP = await createKind(PHYSICAL_OBJECT_UID, 'physical object', poPName);

      // Warm lineage caches (dispatch walks)
      const aspectLineage = await cacheService.lineageOf(ASPECT_ROOT_UID);
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      if (aspectLineage.length === 0 || poLineage.length === 0) {
        console.warn('Skipping E2E: base lineage caches not populated.');
        return;
      }
      await cacheService.addToEntityLineageCache(aspectA, [
        aspectA,
        ...aspectLineage,
      ]);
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
      // Fixture kinds + minted qualification entities: sweep every fact that
      // touches them (the 1726 vocabulary facts have rh = aspectA, and each
      // minted Q is defined solely by its 1726 fact, so this removes Q too).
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
        await pgPool.query(
          `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
          [createdFactUids],
        );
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

  // ---- create a qualification (aspect kind, 790229) ----

  it('addQualification mints a Q and writes Q > 1726 > aspectKind (qualifier-first)', async () => {
    if (!servicesReady) return;
    const name = uniqueName('teal');
    const result = await invoke(aspectA, 'addQualification', { name });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(Number(fact.rel_type_uid)).toBe(QUALIFICATION_REL);
    expect(fact.lh_object_name).toBe(name); // Q — the new qualifier
    expect(Number(fact.rh_object_uid)).toBe(aspectA); // the aspect kind (nature)
    expect(fact.rh_object_name).toBe(aspectAName);
    // Q's uid is the fact's lh; returnMap carries it as graph currency (bare uid)
    expect(Number(result.returnMap.qualification)).toBe(
      Number(fact.lh_object_uid),
    );
    createdEntityUids.push(Number(fact.lh_object_uid)); // sweep the minted Q
  }, 20000);

  // ---- idempotency: same name is a no-op, same Q returned ----

  it('addQualification is idempotent — repeat name writes 0 facts and returns the same Q', async () => {
    if (!servicesReady) return;
    const name = uniqueName('crimson');
    const first = await invoke(aspectA, 'addQualification', { name });
    expect(first.createdFacts).toHaveLength(1);
    const firstQ = Number(first.returnMap.qualification);
    createdEntityUids.push(firstQ);

    const second = await invoke(aspectA, 'addQualification', { name });
    // guard skipped → no new fact, but the reused Q is still returned
    expect(second.createdFacts ?? []).toHaveLength(0);
    expect(Number(second.returnMap.qualification)).toBe(firstQ);

    // exactly one 1726 fact for this name under aspectA
    const rows = await pgPool.query(
      `SELECT count(*)::int AS n FROM facts
       WHERE rel_type_uid = $1 AND rh_object_uid = $2 AND lh_object_name = $3`,
      [QUALIFICATION_REL, aspectA, name],
    );
    expect(rows.rows[0].n).toBe(1);
  }, 20000);

  // ---- a distinct name mints a distinct qualification ----

  it('a distinct name mints a distinct qualification entity + fact', async () => {
    if (!servicesReady) return;
    const name = uniqueName('amber');
    const result = await invoke(aspectA, 'addQualification', { name });
    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(fact.lh_object_name).toBe(name);
    expect(Number(fact.rh_object_uid)).toBe(aspectA);
    createdEntityUids.push(Number(fact.lh_object_uid));
  }, 20000);

  // ---- negative: aspect-exclusive mount (not on a physical object) ----

  it('addQualification does NOT dispatch on a non-aspect kind (aspect-only mount)', async () => {
    if (!servicesReady) return;
    await expect(
      invoke(poP, 'addQualification', { name: uniqueName('nope') }),
    ).rejects.toThrow(/No method "addQualification"/);
  }, 20000);

  // ---- read-back: the aspect kind's vocabulary contains the added values ----

  it("the added values appear in the aspect kind's 1726 vocabulary", async () => {
    if (!servicesReady) return;
    const v1 = uniqueName('readback-viridian');
    const v2 = uniqueName('readback-cerulean');
    const r1 = await invoke(aspectA, 'addQualification', { name: v1 });
    const r2 = await invoke(aspectA, 'addQualification', { name: v2 });
    createdEntityUids.push(Number(r1.returnMap.qualification));
    createdEntityUids.push(Number(r2.returnMap.qualification));

    const rows = await pgPool.query(
      `SELECT lh_object_name FROM facts
       WHERE rel_type_uid = $1 AND rh_object_uid = $2`,
      [QUALIFICATION_REL, aspectA],
    );
    const vocab = rows.rows.map((r: any) => r.lh_object_name);
    expect(vocab).toEqual(expect.arrayContaining([v1, v2]));
  }, 20000);
});
