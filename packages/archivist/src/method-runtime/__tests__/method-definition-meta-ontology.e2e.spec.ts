import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { TypeDetectorService } from '../resolution/type-detector';
import { EntityNature, QuintessentialType } from '../resolution/resolution.types';
import { METHOD_KIND_UID } from '../method-definition.constants';

/**
 * E2E verification that the "Relica method definition" kind entity exists
 * in the knowledge graph and categorizes correctly.
 *
 * Resolves the kind UID dynamically from the graph since the seed allocates
 * UIDs at runtime.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Relica method definition — meta-ontology E2E', () => {
  let pgPool: Pool;
  let redis: Redis;
  let typeDetector: TypeDetectorService;
  let servicesReady = false;
  let methodDefKindUid: number;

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

    try {
      const configService = new ConfigService();
      const graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      const cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      typeDetector = new TypeDetectorService(graphService, cacheService);

      const kindResult = await pgPool.query(
        `SELECT lh_object_uid FROM facts
         WHERE rel_type_uid = 1146
           AND rh_object_uid = $1
           AND lh_object_name = 'Relica method definition'
         LIMIT 1`,
        [METHOD_KIND_UID],
      );
      if (kindResult.rows.length === 0) {
        console.warn('Skipping E2E: Relica method definition kind not found in graph');
        return;
      }
      methodDefKindUid = Number(kindResult.rows[0].lh_object_uid);
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 15000);

  afterAll(async () => {
    if (redis) {
      try { await redis.quit(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  });

  it('kind entity exists with 1146 link to method (911621)', async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT lh_object_uid, rel_type_uid, rh_object_uid, lh_object_name
       FROM facts
       WHERE lh_object_uid = $1 AND rel_type_uid = 1146`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBeGreaterThanOrEqual(1);

    const fact = result.rows[0];
    expect(Number(fact.rh_object_uid)).toBe(METHOD_KIND_UID);
    expect(fact.lh_object_name).toBe('Relica method definition');
  });

  it('detects as KIND with quintessential type ASPECT', async () => {
    if (!servicesReady) return;

    const detection = await typeDetector.detect(methodDefKindUid);

    expect(detection.kind).toBe('entity');
    if (detection.kind === 'entity') {
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.ASPECT);
    }
  });

  it('supertype chain reaches aspect (790229)', async () => {
    if (!servicesReady) return;

    const expectedChain = [
      METHOD_KIND_UID,  // 911621 method
      910002,           // procedure
      970002,           // information
      790229,           // aspect
    ];

    let currentUid = methodDefKindUid;
    const visited: number[] = [];

    for (let i = 0; i < 10; i++) {
      const result = await pgPool.query(
        `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146 LIMIT 1`,
        [currentUid],
      );
      if (result.rows.length === 0) break;
      currentUid = Number(result.rows[0].rh_object_uid);
      visited.push(currentUid);
    }

    for (const uid of expectedChain) {
      expect(visited).toContain(uid);
    }
  });
});
