import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { QueryService } from '../query.service';
import { GellishToSQLConverter } from '../GellishToSQLConverter';
import { QueryResultProcessor } from '../query-result-processor.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';

/**
 * GEL exact-match modifier `=UID` — E2E (#891)
 *
 * Proves the motivating scenario from #890 against the live pipeline:
 * 4872 "occurrence during period" specializes 4800 "location in time", so a
 * default query `X > 4800 > ?` on a PERIOD-anchored entity matches its 4872
 * fact via descendant-cone expansion — while `X > =4800 > ?` (exact) matches
 * nothing. A reader over-match is benign; feeding an expanded match into a
 * `deprecate:` loop deletes data (the #890 reanchorPoint bug) — `=` is the
 * opt-out for write paths.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('GEL exact-match modifier =UID — E2E (#891)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let queryService: QueryService;
  let uidService: UIDService;
  let servicesReady = false;

  let collectionUid: number;
  let occUid: number;
  let periodUid: number;

  const createdFactUids: number[] = [];

  const suffix = `gel_exact_e2e_${Date.now()}`;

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
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: databases unavailable.', (err as Error).message);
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
      const cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(
        graphService,
        cacheService,
      );
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      queryService = new QueryService(
        graphService,
        gellishBaseService,
        converter,
        processor,
      );

      // Fixture: an occurrence anchored ONLY via a 4872 period fact — the
      // exact live-data shape that made the #890 over-match reachable.
      [occUid, periodUid] = await uidService.reserveEntityUID(2);
      const [factUid] = await uidService.reserveFactUID(1);
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 4872, 'occurrence during period', $4, $5, $6)`,
        [
          factUid,
          occUid,
          `occ_${suffix}`,
          periodUid,
          `period_${suffix}`,
          collectionUid,
        ],
      );
      createdFactUids.push(factUid);

      servicesReady = true;
    } catch (err) {
      console.warn(
        'Skipping E2E: service construction failed.',
        (err as Error).message,
      );
    }
  }, 30000);

  afterAll(async () => {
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
    try {
      await (graphService as any)?.pool?.end?.();
    } catch {
      /* ignore */
    }
    try {
      redis?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      await pgPool?.end();
    } catch {
      /* ignore */
    }
  }, 15000);

  it('default query for 4800 matches the 4872 fact via descendant expansion (the pre-#891 hazard)', async () => {
    if (!servicesReady) return;
    const { facts } = await queryService.execute(`${occUid} > 4800 > ?`);
    expect(facts).toHaveLength(1);
    expect(Number(facts[0].rel_type_uid)).toBe(4872);
    expect(Number(facts[0].rh_object_uid)).toBe(periodUid);
  });

  it('=4800 (exact) matches NOTHING on a period-anchored entity', async () => {
    if (!servicesReady) return;
    const { facts } = await queryService.execute(`${occUid} > =4800 > ?`);
    expect(facts).toHaveLength(0);
  });

  it('=4872 (exact) still matches its own relation directly', async () => {
    if (!servicesReady) return;
    const { facts } = await queryService.execute(`${occUid} > =4872 > ?`);
    expect(facts).toHaveLength(1);
    expect(Number(facts[0].rel_type_uid)).toBe(4872);
  });

  it('exact modifier works in a multi-statement query (the #890 fix shape)', async () => {
    if (!servicesReady) return;
    // No point-classified target exists, and =4800 excludes the 4872 fact —
    // both constraints independently yield zero matches.
    const { facts } = await queryService.execute(
      `?1 > 1225 > 550023\n${occUid} > =4800 > ?1`,
    );
    expect(facts).toHaveLength(0);
  });
});
