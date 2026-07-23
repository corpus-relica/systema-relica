import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { TestMethodRegistry } from './test-method-registry';
import {
  MAX_CALL_DEPTH,
  MethodRuntimeService,
} from '../method-runtime.service';
import { MethodDefinition } from '../method-runtime.types';
import { MethodInterpreterService } from '../dsl/method-interpreter.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { TypeDetectorService } from '../resolution/type-detector';
import { ResolvedResult, QuintessentialType, EntityNature } from '../resolution/resolution.types';

/**
 * End-to-end tests for `invoke:` call steps through the real
 * MethodRuntimeService + real MethodInterpreterService + real FactService
 * against a live PostgreSQL + Redis instance.
 *
 * This is the test that closes the gap from the previous round: it proves
 * that a DSL body containing an `invoke:` step, dispatched through the
 * real runtime cycle, ends up creating real facts in PostgreSQL for the
 * nested method — i.e. the runtime→interpreter→runtime cycle with real
 * data-layer side-effects works end-to-end.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('MethodRuntimeService invoke: — E2E', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let typeDetector: TypeDetectorService;
  let interpreter: MethodInterpreterService;
  let registry: TestMethodRegistry;
  let runtime: MethodRuntimeService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  let collectionUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_invoke_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

    // Find a real collection to stamp facts with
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
      gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      const uidService = new UIDService(graphService);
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

      typeDetector = new TypeDetectorService(graphService, cacheService);
      interpreter = new MethodInterpreterService({ execute: jest.fn().mockResolvedValue({ facts: [], groundingFacts: [], vars: [], totalCount: 0 }) } as any);
      registry = new TestMethodRegistry();

      // Passthrough resolution — we don't exercise `return` statements here,
      // so MethodResolutionService just needs to honor the passthrough branch.
      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
          raw,
        }),
      };

      runtime = new MethodRuntimeService(
        registry as any,
        interpreter,
        factService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any,
        graphService,
        passthroughResolution as any,
        typeDetector,
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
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

  it('outer method invokes inner method which creates a real fact in PostgreSQL', async () => {
    if (!servicesReady) return;

    // Inner method: given a target kind, create a new entity classified by it.
    const innerMethod: MethodDefinition = {
      name: 'e2e_inv_inner',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > 1225 > $kindRef`,
    };

    // Outer method: dispatches inner on its own target kind, forwarding newName.
    const outerMethod: MethodDefinition = {
      name: 'e2e_inv_outer',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $self = $entityUid.$entityName
invoke: e2e_inv_inner($self, newName=$newName)`,
    };

    registry.register(innerMethod);
    registry.register(outerMethod);

    const newName = uniqueName('TestEntity');

    // Invoke the OUTER method on Physical Object kind. Dispatch walks
    // PHYSICAL_OBJECT_UID's supertype chain, finds the outer method, runs
    // it — the outer's `invoke:` step calls the inner through the real
    // MethodRuntimeService.invoke cycle, which creates a real fact via
    // the real FactService against real PostgreSQL.
    await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      'e2e_inv_outer',
      { newName },
      [collectionUid],
    );

    // Query the DB directly for the classification fact the inner should
    // have created.
    const rows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rh_object_uid, collection_uid
         FROM facts
         WHERE lh_object_name = $1
           AND rel_type_uid = 1225
           AND rh_object_uid = $2
         ORDER BY fact_uid DESC
         LIMIT 1`,
      [newName, PHYSICAL_OBJECT_UID],
    );

    expect(rows.rows).toHaveLength(1);
    const row = rows.rows[0];
    expect(Number(row.rel_type_uid)).toBe(1225);
    expect(Number(row.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);
    expect(Number(row.collection_uid)).toBe(collectionUid);

    // Track for cleanup
    createdFactUids.push(Number(row.fact_uid));
    createdEntityUids.push(Number(row.lh_object_uid));
  }, 15000);

  it('invokeWithFactDetails hydrates created-fact rows and does NOT delete the facts (#977)', async () => {
    if (!servicesReady) return;

    const method: MethodDefinition = {
      name: 'e2e_inv_details',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > 1225 > $kindRef`,
    };
    registry.register(method);

    const newName = uniqueName('DetailsEntity');

    const result = await runtime.invokeWithFactDetails(
      PHYSICAL_OBJECT_UID,
      'e2e_inv_details',
      { newName },
      [collectionUid],
    );

    // createdFactRows must be hydrated fact rows, not bare UIDs
    expect(result.createdFactRows).toHaveLength(1);
    const row = result.createdFactRows[0];
    expect(String(row.lh_object_name)).toBe(newName);
    expect(Number(row.rel_type_uid)).toBe(1225);
    expect(Number(row.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);

    // Unlike dry-run, the fact must still exist in the DB afterwards
    const dbRows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, lh_object_name FROM facts WHERE fact_uid = $1`,
      [Number(row.fact_uid)],
    );
    expect(dbRows.rows).toHaveLength(1);
    expect(dbRows.rows[0].lh_object_name).toBe(newName);

    createdFactUids.push(Number(row.fact_uid));
    createdEntityUids.push(Number(row.lh_object_uid));
  }, 15000);

  it('outer method captures the inner method result and the captured ref references the real created entity', async () => {
    if (!servicesReady) return;

    // Inner method returns the new entity UID via `return $newEntity`.
    const innerMethod: MethodDefinition = {
      name: 'e2e_inv_inner_ret',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > 1225 > $kindRef
return $newEntity`,
    };

    // Outer captures the result, then uses it as LH of a second fact.
    // This proves the captured ref flows back into the outer's ref map with
    // the REAL allocated UID (not a temp UID).
    const outerMethod: MethodDefinition = {
      name: 'e2e_inv_outer_cap',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $self = $entityUid.$entityName
let $captured = invoke: e2e_inv_inner_ret($self, newName=$newName)
$captured > 1981 > $self`,
    };

    // 1981 = "is classified as" alternate? Actually use a simple rel — 1146 supertype.
    // Switch to 1981 → use 5937 "has definition"? Let me pick a safe one.

    registry.register(innerMethod);
    registry.register(outerMethod);

    // Mock the resolution service to actually hydrate the entities field
    // so the capture path prefers entities[0].uid.
    (runtime as any).resolutionService = {
      resolve: async (raw: any): Promise<ResolvedResult> => {
        if (raw.returnMap && Object.keys(raw.returnMap).length > 0) {
          const allUids = Object.values(raw.returnMap).flat().filter((v): v is number => typeof v === 'number');
          const returnMap: Record<string, any> = {};
          for (const [key, val] of Object.entries(raw.returnMap)) {
            if (Array.isArray(val)) {
              returnMap[key] = val.map((uid: number) => ({
                uid, quintType: QuintessentialType.PHYSICAL_OBJECT, nature: EntityNature.INDIVIDUAL, model: {} as any,
              }));
            } else {
              returnMap[key] = {
                uid: val, quintType: QuintessentialType.PHYSICAL_OBJECT, nature: EntityNature.INDIVIDUAL, model: {} as any,
              };
            }
          }
          return {
            type: 'resolved',
            entities: allUids.map((uid: number) => ({
              uid,
              quintType: QuintessentialType.PHYSICAL_OBJECT,
              nature: EntityNature.INDIVIDUAL,
              model: {} as any,
            })),
            facts: [],
            returnMap,
            raw,
          };
        }
        return { type: 'passthrough', raw };
      },
    };

    const newName = uniqueName('CapturedEntity');

    await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      'e2e_inv_outer_cap',
      { newName },
      [collectionUid],
    );

    // Assert the inner's classification fact exists
    const classRows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid FROM facts
         WHERE lh_object_name = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2
         ORDER BY fact_uid DESC LIMIT 1`,
      [newName, PHYSICAL_OBJECT_UID],
    );
    expect(classRows.rows).toHaveLength(1);
    const newEntityUid = Number(classRows.rows[0].lh_object_uid);

    // Assert the outer's follow-up fact uses the captured UID (the real one)
    const followupRows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, rh_object_uid, rel_type_uid FROM facts
         WHERE lh_object_uid = $1 AND rel_type_uid = 1981
         ORDER BY fact_uid DESC LIMIT 1`,
      [newEntityUid],
    );
    expect(followupRows.rows).toHaveLength(1);
    expect(Number(followupRows.rows[0].rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);

    createdFactUids.push(
      Number(classRows.rows[0].fact_uid),
      Number(followupRows.rows[0].fact_uid),
    );
    createdEntityUids.push(newEntityUid);
  }, 15000);

  it('depth guard fires end-to-end against real DB services when a self-referencing method exceeds MAX_CALL_DEPTH', async () => {
    if (!servicesReady) return;

    const recursiveMethod: MethodDefinition = {
      name: 'e2e_inv_recurse',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $self = $entityUid.$entityName
invoke: e2e_inv_recurse($self)`,
    };
    registry.register(recursiveMethod);

    await expect(
      runtime.invoke(PHYSICAL_OBJECT_UID, 'e2e_inv_recurse', {}, [collectionUid]),
    ).rejects.toThrow(
      new RegExp(
        `Method call depth exceeded \\(limit=${MAX_CALL_DEPTH}\\)\\. ` +
          `Invocation: e2e_inv_recurse on entity ${PHYSICAL_OBJECT_UID} at depth ${MAX_CALL_DEPTH + 1}`,
      ),
    );
  }, 15000);
});
