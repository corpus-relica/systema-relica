import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { TestMethodRegistry } from './test-method-registry';
import { MethodRuntimeService } from '../method-runtime.service';
import { MethodDefinition } from '../method-runtime.types';
import { MethodInterpreterService } from '../dsl/method-interpreter.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { TypeDetectorService } from '../resolution/type-detector';
import { ResolvedResult } from '../resolution/resolution.types';

/**
 * End-to-end tests for DSL v2b parameterized relation UIDs (#688) against a
 * live PostgreSQL + Redis instance.
 *
 * Proves that a DSL body containing `$relUid` in the relation slot of a fact
 * step, dispatched through the real runtime → interpreter → FactService
 * cycle, ends up creating real facts in PostgreSQL with the UID supplied via
 * `ctx.params` — and that different invocations of the same method with
 * different UIDs produce facts with different `rel_type_uid`s.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('MethodRuntimeService parameterized $relUid — E2E', () => {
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
    `${prefix}_param_rel_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      const linearizationService = new LinearizationService(
        graphService,
        null as any,
      );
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

  it('fact step with $relUid in the rel slot writes a real fact whose rel_type_uid matches the caller-supplied param', async () => {
    if (!servicesReady) return;

    // Generic method: create a new entity and link it to its kind via a
    // caller-supplied relation. The `$relUid` sits in the relation slot of
    // the fact step and is resolved against ctx.params at execution time.
    const method: MethodDefinition = {
      name: 'e2e_param_rel_create',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > $relUid > $kindRef`,
    };

    registry.register(method);

    const newName = uniqueName('ParamRelEntity');

    // Invoke with 1225 ("is classified as a"). The DSL's `$relUid` should
    // resolve to 1225 at interpreter time, and the fact should land with
    // rel_type_uid = 1225.
    await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      'e2e_param_rel_create',
      { newName, relUid: 1225 },
      [collectionUid],
    );

    // Query Postgres directly for the fact
    const rows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rh_object_uid, collection_uid
         FROM facts
         WHERE lh_object_name = $1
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

    createdFactUids.push(Number(row.fact_uid));
    createdEntityUids.push(Number(row.lh_object_uid));
  }, 15000);

  it('different invocations of the same method with different $relUid values write facts with different rel_type_uids', async () => {
    if (!servicesReady) return;

    // Register once; invoke twice with different rel UIDs. This is the core
    // value-add of DSL v2b: one method, many relation subtypes.
    const method: MethodDefinition = {
      name: 'e2e_param_rel_twice',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > $relUid > $kindRef`,
    };

    registry.register(method);

    // First invocation: 1225 "is classified as a"
    const nameA = uniqueName('FirstRel');
    await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      'e2e_param_rel_twice',
      { newName: nameA, relUid: 1225 },
      [collectionUid],
    );

    // Second invocation: 1146 "is a specialization of" (supertype rel) —
    // semantically nonsense here, but what we care about is that the
    // second fact lands with a DIFFERENT rel_type_uid driven entirely by
    // the param, not by any parser-time constant.
    const nameB = uniqueName('SecondRel');
    await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      'e2e_param_rel_twice',
      { newName: nameB, relUid: 1146 },
      [collectionUid],
    );

    const firstRows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, rel_type_uid FROM facts
         WHERE lh_object_name = $1 AND rh_object_uid = $2
         ORDER BY fact_uid DESC LIMIT 1`,
      [nameA, PHYSICAL_OBJECT_UID],
    );
    expect(firstRows.rows).toHaveLength(1);
    expect(Number(firstRows.rows[0].rel_type_uid)).toBe(1225);

    const secondRows = await pgPool.query(
      `SELECT fact_uid, lh_object_uid, rel_type_uid FROM facts
         WHERE lh_object_name = $1 AND rh_object_uid = $2
         ORDER BY fact_uid DESC LIMIT 1`,
      [nameB, PHYSICAL_OBJECT_UID],
    );
    expect(secondRows.rows).toHaveLength(1);
    expect(Number(secondRows.rows[0].rel_type_uid)).toBe(1146);

    // Explicitly assert they're different rel UIDs on real DB rows
    expect(Number(firstRows.rows[0].rel_type_uid)).not.toBe(
      Number(secondRows.rows[0].rel_type_uid),
    );

    createdFactUids.push(
      Number(firstRows.rows[0].fact_uid),
      Number(secondRows.rows[0].fact_uid),
    );
    createdEntityUids.push(
      Number(firstRows.rows[0].lh_object_uid),
      Number(secondRows.rows[0].lh_object_uid),
    );
  }, 15000);

  it('invoking a method that uses $relUid without providing the param throws through the real runtime cycle before any DB writes', async () => {
    if (!servicesReady) return;

    const method: MethodDefinition = {
      name: 'e2e_param_rel_missing',
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition: `let $kindRef = $entityUid.$entityName
let $newEntity = new($newName)
$newEntity > $relUid > $kindRef`,
    };

    registry.register(method);

    const newName = uniqueName('MissingRel');

    await expect(
      runtime.invoke(
        PHYSICAL_OBJECT_UID,
        'e2e_param_rel_missing',
        { newName }, // relUid intentionally omitted
        [collectionUid],
      ),
    ).rejects.toThrow(
      /Method parameter 'relUid' required for relation UID but not provided/,
    );

    // And no fact should have been created for this name
    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE lh_object_name = $1 LIMIT 1`,
      [newName],
    );
    expect(rows.rows).toHaveLength(0);
  }, 15000);
});
