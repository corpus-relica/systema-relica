import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { MethodContext, MethodDefinition } from '../../method-runtime.types';
import { MethodRegistry } from '../../method-registry';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';

/**
 * E2E tests for findOrCreatePoint — full interpreter → PostgreSQL round-trip.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('findOrCreatePoint — E2E', () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let registry: MethodRegistry;
  let findOrCreatePointDef: MethodDefinition;
  let servicesReady = false;

  const ANYTHING_UID = 730000;
  const POINT_IN_TIME_KIND_UID = 550023;
  const TIME_MS_UID = 1000000023;

  let collectionUid: number;
  let entityUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return result.rows;
  };

  const buildContext = (params: Record<string, unknown>): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: { deleteEntity: jest.fn() } as any,
    graphService: graphService as any,
    entityUid,
    kindUid: ANYTHING_UID,
    visibleCollections: [collectionUid],
    defaultCollectionId: null,
    collectionUid,
    params,
  });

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
      console.warn('Skipping E2E: PostgreSQL unavailable.', err.message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', err.message);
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

    const instanceRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 LIMIT 1`,
    );
    if (instanceRows.rows.length === 0) {
      console.warn('Skipping E2E: no classified entity found.');
      return;
    }
    entityUid = Number(instanceRows.rows[0].lh_object_uid);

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

      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);
      const def = await registry.lookup(POINT_IN_TIME_KIND_UID, 'findOrCreatePoint');
      if (!def) {
        console.warn('Skipping E2E: findOrCreatePoint method not found in graph');
        return;
      }
      findOrCreatePointDef = def;
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
    }
  }, 15000);

  afterAll(async () => {
    if (pgPool && createdFactUids.length > 0) {
      try {
        await pgPool.query(
          `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
          [createdFactUids],
        );
      } catch { /* ignore */ }
    }
    if (pgPool && createdEntityUids.length > 0) {
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          );
        } catch { /* ignore */ }
      }
      if (redis) {
        for (const uid of createdEntityUids) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch { /* ignore */ }
        }
      }
    }
    if (graphService) {
      try { await (graphService as any)?.pool?.end?.(); } catch { /* ignore */ }
    }
    if (redis) {
      try { redis.disconnect(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  }, 15000);

  const uniqueValueMs = () => Date.now() + Math.floor(Math.random() * 1000000);

  it('first call creates point entity with 3 structural facts in PostgreSQL', async () => {
    if (!servicesReady) return;

    const valueMs = uniqueValueMs();
    const ctx = buildContext({
      valueMs,
      unitUid: TIME_MS_UID,
      unitName: 'time in milliseconds',
    });

    const result = await interpreter.execute(findOrCreatePointDef.definition, ctx);

    expect(result.createdFacts).toBeDefined();
    expect(result.createdFacts!.length).toBe(3);

    for (const fuid of result.createdFacts!) {
      createdFactUids.push(fuid);
    }

    expect(result.returnMap).toBeDefined();
    expect(result.returnMap!.point).toBeDefined();
    const pointUid = result.returnMap!.point as number;
    createdEntityUids.push(pointUid);

    // Verify classification fact: point → 1225 → point-in-time (550023)
    const classifyFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = 550023',
      [pointUid],
    );
    expect(classifyFacts.length).toBeGreaterThanOrEqual(1);

    // Verify scale-value fact: point → 5025 → value entity
    const scaleFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5025',
      [pointUid],
    );
    expect(scaleFacts.length).toBeGreaterThanOrEqual(1);
    const valueEntityUid = Number(scaleFacts[0].rh_object_uid);
    createdEntityUids.push(valueEntityUid);

    // Verify qualification fact: value → 1726 → time unit
    const qualFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1726 AND rh_object_uid = $2',
      [valueEntityUid, TIME_MS_UID],
    );
    expect(qualFacts.length).toBeGreaterThanOrEqual(1);
  }, 15000);

  it('second call with same (valueMs, unitUid) returns same point, 0 new facts', async () => {
    if (!servicesReady) return;

    const valueMs = uniqueValueMs();
    const params = {
      valueMs,
      unitUid: TIME_MS_UID,
      unitName: 'time in milliseconds',
    };

    // First call — creates the point
    const ctx1 = buildContext(params);
    const result1 = await interpreter.execute(findOrCreatePointDef.definition, ctx1);
    expect(result1.createdFacts!.length).toBe(3);
    for (const fuid of result1.createdFacts!) createdFactUids.push(fuid);
    const pointUid = result1.returnMap!.point as number;
    createdEntityUids.push(pointUid);

    // Track the value entity for cleanup
    const scaleFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5025',
      [pointUid],
    );
    if (scaleFacts.length > 0) {
      createdEntityUids.push(Number(scaleFacts[0].rh_object_uid));
    }

    // Second call — should reuse
    const ctx2 = buildContext(params);
    const result2 = await interpreter.execute(findOrCreatePointDef.definition, ctx2);

    expect(result2.returnMap).toBeDefined();
    expect(result2.returnMap!.point).toBe(pointUid);
    // if: body skipped → no facts submitted on reuse
    expect(result2.createdFacts?.length ?? 0).toBe(0);
  }, 20000);

  it('different valueMs produces different point entities', async () => {
    if (!servicesReady) return;

    const valueA = uniqueValueMs();
    const valueB = valueA + 999999;

    const ctxA = buildContext({
      valueMs: valueA,
      unitUid: TIME_MS_UID,
      unitName: 'time in milliseconds',
    });
    const resultA = await interpreter.execute(findOrCreatePointDef.definition, ctxA);
    for (const fuid of resultA.createdFacts!) createdFactUids.push(fuid);
    const pointA = resultA.returnMap!.point as number;
    createdEntityUids.push(pointA);

    const ctxB = buildContext({
      valueMs: valueB,
      unitUid: TIME_MS_UID,
      unitName: 'time in milliseconds',
    });
    const resultB = await interpreter.execute(findOrCreatePointDef.definition, ctxB);
    for (const fuid of resultB.createdFacts!) createdFactUids.push(fuid);
    const pointB = resultB.returnMap!.point as number;
    createdEntityUids.push(pointB);

    expect(pointA).not.toBe(pointB);
    expect(resultA.createdFacts!.length).toBe(3);
    expect(resultB.createdFacts!.length).toBe(3);
  }, 20000);
});
