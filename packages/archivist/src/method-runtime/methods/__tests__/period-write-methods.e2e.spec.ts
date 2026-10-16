import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../../method-registry";
import { MethodRuntimeService } from "../../method-runtime.service";
import { MethodInterpreterService } from "../../dsl/method-interpreter.service";
import { QueryService } from "../../../query/query.service";
import { GellishToSQLConverter } from "../../../query/GellishToSQLConverter";
import { QueryResultProcessor } from "../../../query/query-result-processor.service";
import { GraphServicePg } from "../../../graph/graph.service.pg";
import { FactService } from "../../../fact/fact.service";
import { CacheService } from "../../../cache/cache.service";
import { GellishBaseService } from "../../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../../linearization/linearization.service";
import { UIDService } from "../../../uid/uid.service";
import { ConceptService } from "../../../concept/concept.service";
import { TypeDetectorService } from "../../resolution/type-detector";
import { ResolvedResult } from "../../resolution/resolution.types";
import { e2ePool, e2eRedis } from "../../../../test/e2e/harness";
import { withRealValidation } from "../../../../test/e2e/method-services";

/**
 * E2E tests for canonical period-in-time write methods (#726):
 *   - openPeriod  (classify a new period + wire begin point)
 *   - closePeriod (wire end point onto existing period, refuse double-close, #1349)
 *   - periodUntil (classify a new period + wire end point, no begin, #1349)
 *
 * Exercises full dispatch through MethodRuntimeService.invoke including
 * nested invoke: findOrCreatePoint(...) (openPeriod classifies its period
 * itself since #1338, not through create).
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Canonical period write methods — E2E (#726)", () => {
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
  let servicesReady = false;

  const PERIOD_IN_TIME_UID = 2064;
  const POINT_IN_TIME_UID = 550023;

  let collectionUid: number;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL unavailable.",
        (err as Error).message,
      );
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn("Skipping E2E: Redis unavailable.", (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn("Skipping E2E: no collection found.");
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery("SELECT 1");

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
        null as any, // validationService: the real one, below
        { executeQuery: jest.fn() } as any,
      );
      withRealValidation(factService);

      conceptService = new ConceptService(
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
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: "passthrough",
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

      // Verify lineage caches for period-in-time and point-in-time kinds
      const periodLineage = await cacheService.lineageOf(PERIOD_IN_TIME_UID);
      if (periodLineage.length === 0) {
        console.warn(
          "Skipping E2E: period-in-time lineage not in Redis cache.",
        );
        return;
      }
      const pointLineage = await cacheService.lineageOf(POINT_IN_TIME_UID);
      if (pointLineage.length === 0) {
        console.warn("Skipping E2E: point-in-time lineage not in Redis cache.");
        return;
      }

      servicesReady = true;
    } catch (err) {
      console.warn(
        "Skipping E2E: service construction failed.",
        (err as Error).message,
      );
    }
  }, 15000);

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

  describe("openPeriod", () => {
    it("creates a period entity with a begin point wired via 1384", async () => {
      if (!servicesReady) return;

      const beginMs = Date.now() + Math.floor(Math.random() * 1000000);

      const result: any = await runtime.invoke(
        PERIOD_IN_TIME_UID,
        "openPeriod",
        { beginMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toBeDefined();
      expect(raw.returnMap).toBeDefined();
      expect(raw.returnMap.period).toBeDefined();

      const periodUid = Number(raw.returnMap.period);

      // Period classification: periodUid → 1225 → 2064 (period-in-time)
      const classFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
        [periodUid, PERIOD_IN_TIME_UID],
      );
      expect(classFacts.length).toBeGreaterThanOrEqual(1);

      // Begin-point fact: periodUid → 1384 → some point entity
      const beginFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginFacts).toHaveLength(1);
      const beginPointUid = Number(beginFacts[0].rh_object_uid);

      // Begin point classification: → 1225 → 550023 (point-in-time)
      const pointClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
        [beginPointUid, POINT_IN_TIME_UID],
      );
      expect(pointClass.length).toBeGreaterThanOrEqual(1);

      // Begin point scale-value (5025) with the timestamp name
      const scaleFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [beginPointUid],
      );
      expect(scaleFacts.length).toBeGreaterThanOrEqual(1);
      expect(scaleFacts[0].rh_object_name).toBe(String(beginMs));

      // No end-point fact yet (period is open)
      const endFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endFacts).toHaveLength(0);
    }, 20000);
  });

  describe("periodUntil (#1349)", () => {
    it("creates a period entity with an end point wired via 1281 and no begin", async () => {
      if (!servicesReady) return;

      const endMs = Date.now() + Math.floor(Math.random() * 1000000);

      const result: any = await runtime.invoke(
        PERIOD_IN_TIME_UID,
        "periodUntil",
        { endMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // period 1225 + findOrCreatePoint (3, a new point) + 1281
      expect(raw.createdFacts).toHaveLength(5);
      const periodUid = Number(raw.returnMap.period);

      // A period in time, named for its end
      const classFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
        [periodUid, PERIOD_IN_TIME_UID],
      );
      expect(classFacts).toHaveLength(1);
      expect(classFacts[0].lh_object_name).toBe(`period·until ${endMs}`);

      // End point: 1281 → a point in time whose value is endMs
      const endFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endFacts).toHaveLength(1);
      const endPointUid = Number(endFacts[0].rh_object_uid);
      const pointClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
        [endPointUid, POINT_IN_TIME_UID],
      );
      expect(pointClass.length).toBeGreaterThanOrEqual(1);
      const scaleFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [endPointUid],
      );
      expect(scaleFacts[0].rh_object_name).toBe(String(endMs));

      // No begin: it isn't known
      const beginFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginFacts).toHaveLength(0);
    }, 20000);
  });

  describe("closePeriod", () => {
    let openPeriodUid: number;
    let beginMs: number;

    beforeAll(async () => {
      if (!servicesReady) return;

      beginMs = Date.now() + Math.floor(Math.random() * 1000000);

      const result: any = await runtime.invoke(
        PERIOD_IN_TIME_UID,
        "openPeriod",
        { beginMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);
      openPeriodUid = Number(raw.returnMap.period);
      // The method's writes went through FactService, which maintains the
      // period's facts cache; dispatch reads the kind's lineage, not the
      // individual's.
    }, 20000);

    it("wires an end point onto an open period via 1281", async () => {
      if (!servicesReady) return;

      const endMs = beginMs + 3600_000;

      const result: any = await runtime.invoke(
        openPeriodUid,
        "closePeriod",
        { endMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toBeDefined();
      expect(raw.returnMap).toBeDefined();
      expect(Number(raw.returnMap.periodRef)).toBe(openPeriodUid);

      // End-point fact: periodUid → 1281 → some point entity
      const endFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [openPeriodUid],
      );
      expect(endFacts).toHaveLength(1);
      const endPointUid = Number(endFacts[0].rh_object_uid);

      // End point classification: → 1225 → 550023 (point-in-time)
      const pointClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
        [endPointUid, POINT_IN_TIME_UID],
      );
      expect(pointClass.length).toBeGreaterThanOrEqual(1);

      // End point scale-value (5025) with the timestamp name
      const scaleFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [endPointUid],
      );
      expect(scaleFacts.length).toBeGreaterThanOrEqual(1);
      expect(scaleFacts[0].rh_object_name).toBe(String(endMs));
    }, 20000);

    it("double-close is refused, naming the end the period has (#1349)", async () => {
      if (!servicesReady) return;

      const endMs = beginMs + 3600_000;
      const endMs2 = beginMs + 7200_000;

      // The period is the period of nothing, so the refusal names the period
      await expect(
        runtime.invoke(
          openPeriodUid,
          "closePeriod",
          { endMs: endMs2 },
          [collectionUid],
          collectionUid,
        ),
      ).rejects.toThrow(
        `"period·${beginMs}" (${openPeriodUid}) already ends at ${new Date(endMs).toISOString()}. reanchorEnd moves an end.`,
      );

      // Still only one 1281 fact (from the first close)
      const endFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [openPeriodUid],
      );
      expect(endFacts).toHaveLength(1);
    }, 15000);
  });
});
