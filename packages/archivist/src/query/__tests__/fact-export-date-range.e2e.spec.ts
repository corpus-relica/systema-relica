import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { QueryService } from "../query.service";
import { GellishToSQLConverter } from "../GellishToSQLConverter";
import { QueryResultProcessor } from "../query-result-processor.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { FactService } from "../../fact/fact.service";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";

/**
 * #1451, against the file's clone: the export's date range ("recorded
 * between") filters on created_at, Gellish column 22. It used to compare
 * effective_from, a text column, with a date, which Postgres refuses, so
 * every export with a date range failed. Both export paths run it: the
 * filters alone (no GEL query) and a GEL query with filters.
 */
describe("export date range — E2E (#1451)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let queryService: QueryService;
  let collectionUid: number;
  let thingUid: number;
  let factUid: number;

  const day = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * 86400000).toISOString();
  // Around now, wide enough for any database time zone.
  const aroundNow = { start: day(-1), end: day(1) };
  const longAgo = {
    start: "2000-01-01T00:00:00.000Z",
    end: "2000-12-31T23:59:59.000Z",
  };

  const uidsOf = (facts: any[]) => facts.map((f) => Number(f.fact_uid));

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    graphService = new GraphServicePg(new ConfigService());
    const linearization = new LinearizationService(graphService, null as any);
    const cacheService = new CacheService(redis, linearization);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearization as any).gellishBaseService = gellishBaseService;
    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();
    queryService = new QueryService(
      graphService,
      gellishBaseService,
      new GellishToSQLConverter({} as any),
      new QueryResultProcessor(),
    );
    const factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const kind = await mintKind(factService, {
      name: `fx_export_kind_${suffix}`,
      parentUid: 730044,
      parentName: "physical object",
      collectionUid,
    });
    const thing = await mintIndividual(factService, {
      name: `fx_export_thing_${suffix}`,
      kindUid: kind.uid,
      collectionUid,
    });
    thingUid = thing.uid;
    factUid = thing.factUid;
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("date range on the empty query: runs, and keeps only facts recorded in it", async () => {
    const recent = await queryService.executeWithFiltersOnly(
      { dateRange: aroundNow, collections: [collectionUid] },
      1,
      500,
    );
    expect(uidsOf(recent.facts)).toContain(factUid);
    expect(
      recent.facts.find((f: any) => Number(f.fact_uid) === factUid),
    ).toMatchObject({ created_at: expect.anything() });

    const old = await queryService.executeWithFiltersOnly(
      { dateRange: longAgo, collections: [collectionUid] },
      1,
      500,
    );
    expect(uidsOf(old.facts)).not.toContain(factUid);
  }, 20000);

  it("date range on a GEL query: runs, and keeps only facts recorded in it", async () => {
    const gel = `${thingUid} > 1225 > ?`;

    const recent = await queryService.execute(gel, { dateRange: aroundNow });
    expect(uidsOf(recent.facts)).toContain(factUid);

    const old = await queryService.execute(gel, { dateRange: longAgo });
    expect(uidsOf(old.facts)).not.toContain(factUid);
  }, 20000);
});
