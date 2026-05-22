import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { MethodBootstrapper } from '../../method-bootstrapper.service';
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
 * End-to-end tests for aspect methods dispatched on State entities (#689).
 *
 * Provisions a synthetic state instance directly under State (790123),
 * then exercises the full addQualifiedAspect → getAspects → removeAspect
 * lifecycle through MethodRuntimeService.invoke against a live PostgreSQL
 * + Redis. This proves that:
 *
 *   1. MethodBootstrapper actually registers the four aspect methods on
 *      State via the dual-registration loop.
 *   2. TypeDetectorService recognises a State individual.
 *   3. MethodRuntimeService.resolveDispatchChain finds the State-registered
 *      method via the dispatch chain walk.
 *   4. The kind-agnostic DSL bodies actually create real facts in PG when
 *      $entityUid resolves to a state entity.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Aspect methods on State entities — E2E (#689)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let conceptService: ConceptService;
  let typeDetector: TypeDetectorService;
  let interpreter: MethodInterpreterService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let uidService: UIDService;
  let servicesReady = false;

  const STATE_UID = 790123;

  let collectionUid: number;
  let stateInstanceUid: number;
  let stateInstanceName: string;
  let stateInstanceClassFactUid: number;

  // Discovered from existing DB rows — same approach as remove-aspect.e2e.spec.ts
  let aspectKindUid: number;
  let qualificationUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_aspects_on_state_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

    // Find a real collection
    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    // Find an existing qualified aspect to derive aspect kind + qualification UIDs
    const aspectRows = await pgPool.query(
      `SELECT f1.rh_object_uid AS aspect_uid,
              f2.rh_object_uid AS aspect_kind_uid,
              f3.rh_object_uid AS qualification_uid
         FROM facts f1
         JOIN facts f2 ON f2.lh_object_uid = f1.rh_object_uid AND f2.rel_type_uid = 1225
         JOIN facts f3 ON f3.lh_object_uid = f1.rh_object_uid AND f3.rel_type_uid = 5020
         WHERE f1.rel_type_uid = 1727
         LIMIT 1`,
    );
    if (aspectRows.rows.length === 0) {
      console.warn(
        'Skipping E2E: no qualified aspect found in DB to derive kind/qualification UIDs.',
      );
      return;
    }
    aspectKindUid = Number(aspectRows.rows[0].aspect_kind_uid);
    qualificationUid = Number(aspectRows.rows[0].qualification_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(
        graphService,
        null as any,
      );
      cacheService = new CacheService(redis, linearizationService);
      gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      // Real ConceptService for delete: steps in removeAspect
      conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );

      typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry();

      // CRITICAL: run the bootstrapper so the State-registered aspect methods
      // exist in the registry. This is exactly what's exercised by #689.
      const bootstrapper = new MethodBootstrapper(registry);
      bootstrapper.onModuleInit();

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

      // Provision a synthetic state instance classified directly under State
      // (790123). The runtime will detect it as an INDIVIDUAL of quintType
      // STATE, walk lineageOf(790123), and look up methods at 790123.
      stateInstanceName = uniqueName('TestState');
      stateInstanceUid = uidService.reserveEntityUID(1)[0];
      stateInstanceClassFactUid = uidService.reserveFactUID(1)[0];

      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1225, 'is classified as a', $4, 'state', $5)`,
        [
          stateInstanceClassFactUid,
          stateInstanceUid,
          stateInstanceName,
          STATE_UID,
          collectionUid,
        ],
      );
      // Populate Redis facts cache so cleanup / cache invalidation works
      await redis.sadd(
        `rlc:entity:${stateInstanceUid}:facts`,
        String(stateInstanceClassFactUid),
      );
      createdFactUids.push(stateInstanceClassFactUid);
      createdEntityUids.push(stateInstanceUid);

      servicesReady = true;
    } catch (err) {
      console.warn(
        'Skipping E2E: service construction failed.',
        (err as Error).message,
      );
    }
  }, 15000);

  afterAll(async () => {
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch {
          /* ignore */
        }
      }
      if (createdEntityUids.length > 0) {
        for (const uid of createdEntityUids) {
          try {
            await pgPool.query(
              `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
              [uid],
            );
          } catch {
            /* ignore */
          }
          if (redis) {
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
    }
    if (graphService) {
      try {
        await (graphService as any)?.pool?.end?.();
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

  describe('full lifecycle — addQualifiedAspect → getAspects → removeAspect on a state instance', () => {
    let createdAspectUid: number;
    let possessionFactUid: number;

    it('addQualifiedAspect dispatches to the State-registered method and writes real facts', async () => {
      if (!servicesReady) return;

      await runtime.invoke(
        stateInstanceUid,
        'addQualifiedAspect',
        { aspectKindUid, qualificationUid },
        [collectionUid],
      );

      // Verify the possession fact (1727) lh = stateInstanceUid lands in PG
      const posRows = await pgPool.query(
        `SELECT fact_uid, lh_object_uid, rh_object_uid, rel_type_uid
           FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1727
          ORDER BY fact_uid DESC
          LIMIT 1`,
        [stateInstanceUid],
      );
      expect(posRows.rows).toHaveLength(1);
      const posRow = posRows.rows[0];
      possessionFactUid = Number(posRow.fact_uid);
      createdAspectUid = Number(posRow.rh_object_uid);

      // Track for cleanup
      createdFactUids.push(possessionFactUid);
      createdEntityUids.push(createdAspectUid);

      // Verify the aspect's classification (1225) and qualification (5020) facts also exist
      const aspectFacts = await pgPool.query(
        `SELECT fact_uid, rel_type_uid, rh_object_uid
           FROM facts
          WHERE lh_object_uid = $1
          ORDER BY fact_uid ASC`,
        [createdAspectUid],
      );
      const relUids = aspectFacts.rows.map((r) => Number(r.rel_type_uid));
      expect(relUids).toEqual(expect.arrayContaining([1225, 5020]));

      const classRow = aspectFacts.rows.find(
        (r) => Number(r.rel_type_uid) === 1225,
      );
      expect(classRow).toBeDefined();
      expect(Number(classRow.rh_object_uid)).toBe(aspectKindUid);

      const qualRow = aspectFacts.rows.find(
        (r) => Number(r.rel_type_uid) === 5020,
      );
      expect(qualRow).toBeDefined();
      expect(Number(qualRow.rh_object_uid)).toBe(qualificationUid);

      // Track these aspect facts for cleanup too
      for (const r of aspectFacts.rows) {
        createdFactUids.push(Number(r.fact_uid));
      }
    }, 15000);

    it('getAspects on the state instance returns the aspect created above', async () => {
      if (!servicesReady) return;

      const result: any = await runtime.invoke(
        stateInstanceUid,
        'getAspects',
        {},
        [collectionUid],
      );

      // Passthrough resolver wraps the raw MethodResult in { type: 'passthrough', raw }
      const raw = result?.raw ?? result;
      const results: number[] = (raw?.returnMap?.results as number[] ?? []).map(Number);

      expect(results).toContain(createdAspectUid);
    }, 15000);

    it('removeAspect on the state instance deprecates the possession fact and deletes the aspect', async () => {
      if (!servicesReady) return;

      await runtime.invoke(
        stateInstanceUid,
        'removeAspect',
        { factUid: possessionFactUid, aspectUid: createdAspectUid },
        [collectionUid],
      );

      // The 1727 possession fact should be gone (deprecated → removed from facts table)
      const posAfter = await pgPool.query(
        `SELECT fact_uid FROM facts WHERE fact_uid = $1`,
        [possessionFactUid],
      );
      expect(posAfter.rows).toHaveLength(0);

      // The aspect entity should have no remaining facts
      const aspectFactsAfter = await pgPool.query(
        `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
        [createdAspectUid],
      );
      expect(aspectFactsAfter.rows).toHaveLength(0);
    }, 15000);
  });

  describe('addQuantitativeAspect — dispatches to State-registered method', () => {
    it('writes a quantitative aspect to a state instance', async () => {
      if (!servicesReady) return;

      await runtime.invoke(
        stateInstanceUid,
        'addQuantitativeAspect',
        {
          aspectKindUid,
          valueStr: '42.00',
          scalarKind: 928234,
        },
        [collectionUid],
      );

      const posRows = await pgPool.query(
        `SELECT fact_uid, rh_object_uid
           FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1727
          ORDER BY fact_uid DESC
          LIMIT 1`,
        [stateInstanceUid],
      );
      expect(posRows.rows).toHaveLength(1);

      const aspectUid = Number(posRows.rows[0].rh_object_uid);
      const possessionFactUid = Number(posRows.rows[0].fact_uid);
      createdFactUids.push(possessionFactUid);
      createdEntityUids.push(aspectUid);

      // The quantitative aspect should have a 5025 (scale-value) fact pointing at a value entity
      const valueRows = await pgPool.query(
        `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 5025 LIMIT 1`,
        [aspectUid],
      );
      expect(valueRows.rows).toHaveLength(1);
      const valueUid = Number(valueRows.rows[0].rh_object_uid);
      createdEntityUids.push(valueUid);
    }, 15000);
  });
});
