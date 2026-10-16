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
import { e2ePool, e2eRedis, mintKind } from "../../../../test/e2e/harness";
import { withRealValidation } from "../../../../test/e2e/method-services";

/**
 * End-to-end tests for the Vantage-API anchor wrapper methods (#737):
 *   - anchorAtPoint  → setOccurrencePoint
 *   - anchorWithPeriod → setOccurrencePeriod
 *   - anchorBegin → setOccurrenceBegin
 *   - anchorEnd → setOccurrenceEnd
 *
 * Each wrapper is a thin delegation — produces identical facts to its target.
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Anchor wrapper methods — E2E (#737)", () => {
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

  const OCCURRENCE_UID = 193671;
  const POINT_IN_TIME_UID = 550023;
  const PERIOD_IN_TIME_UID = 2064;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let occurrenceKindClassFactUid: number;
  let occurrenceKindName: string;

  const uniqueName = (prefix: string) =>
    `${prefix}_anchor_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const findClassificationFactByEntity = async (
    entityUid: number,
  ): Promise<any | null> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225",
      [entityUid],
    );
    return rows[0] ?? null;
  };

  const createOccurrence = async (prefix: string): Promise<number> => {
    const name = uniqueName(prefix);
    const res: any = await runtime.invoke(
      occurrenceKindUid,
      "createOccurrence",
      { name, kindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(res);
    return Number(raw.returnMap?.newEntity);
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

      uidService = new UIDService(graphService);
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

      occurrenceKindName = uniqueName("TestAnchorKind");
      // FactService maintains the kind's lineage cache.
      ({ uid: occurrenceKindUid, factUid: occurrenceKindClassFactUid } =
        await mintKind(factService, {
          name: occurrenceKindName,
          parentUid: OCCURRENCE_UID,
          parentName: "occurrence",
          collectionUid,
        }));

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

  describe("anchorAtPoint", () => {
    it("produces the same 4-fact direct-point anchor as setOccurrencePoint", async () => {
      if (!servicesReady) return;

      const occUid = await createOccurrence("AnchorPt");

      const atMs = Date.now();
      const res: any = await runtime.invoke(
        occUid,
        "anchorAtPoint",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts).toHaveLength(4);

      // 4800 fact: occurrence → point
      const locRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4800",
        [occUid],
      );
      expect(locRows).toHaveLength(1);
      const pointUid = Number(locRows[0].rh_object_uid);

      // Point classified as point-in-time (550023)
      const pointClass = await findClassificationFactByEntity(pointUid);
      expect(pointClass).toBeDefined();
      expect(Number(pointClass.rh_object_uid)).toBe(POINT_IN_TIME_UID);
      // the interned point (#1139): <ms>·<time-in-ms UID>
      expect(pointClass.lh_object_name).toMatch(new RegExp(`^${atMs}·\\d+$`));

      // No period facts (4872, 1384, 1281) on the occurrence
      const periodRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid IN (4872, 1384, 1281)",
        [occUid],
      );
      expect(periodRows).toHaveLength(0);
    }, 30000);
  });

  describe("anchorWithPeriod", () => {
    it("produces the same 10-fact period chain as setOccurrencePeriod", async () => {
      if (!servicesReady) return;

      const occUid = await createOccurrence("AnchorPeriod");

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;
      const res: any = await runtime.invoke(
        occUid,
        "anchorWithPeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts).toHaveLength(10);

      // 4872 fact: occurrence → period
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Period classified as period-in-time (2064)
      const periodClass = await findClassificationFactByEntity(periodUid);
      expect(Number(periodClass.rh_object_uid)).toBe(PERIOD_IN_TIME_UID);

      // Period has begin (1384) and end (1281)
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);
      const beginPointUid = Number(beginRows[0].rh_object_uid);

      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
      const endPointUid = Number(endRows[0].rh_object_uid);
      expect(endPointUid).not.toBe(beginPointUid);
    }, 30000);
  });

  describe("anchorBegin", () => {
    it("opens a period with begin point, no end (same as setOccurrenceBegin)", async () => {
      if (!servicesReady) return;

      const occUid = await createOccurrence("AnchorBegin");

      const atMs = Date.now();
      const res: any = await runtime.invoke(
        occUid,
        "anchorBegin",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts.length).toBeGreaterThanOrEqual(5);

      // 4872 fact exists
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Period has begin (1384) but no end (1281)
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);

      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(0);
    }, 30000);
  });

  describe("anchorEnd", () => {
    it("closes an existing open period (same as setOccurrenceEnd)", async () => {
      if (!servicesReady) return;

      const occUid = await createOccurrence("AnchorEnd");

      // First open a period via anchorBegin
      const beginMs = Date.now();
      await runtime.invoke(
        occUid,
        "anchorBegin",
        { atMs: beginMs },
        [collectionUid],
        collectionUid,
      );

      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Now close via anchorEnd
      const endMs = beginMs + 3600_000;
      const endRes: any = await runtime.invoke(
        occUid,
        "anchorEnd",
        { atMs: endMs },
        [collectionUid],
        collectionUid,
      );
      const endRaw = unwrap(endRes);

      expect(endRaw.createdFacts.length).toBeGreaterThanOrEqual(1);

      // Period now has both 1384 and 1281
      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
    }, 30000);

    it("gives an occurrence with no period one that only ends (#1349)", async () => {
      if (!servicesReady) return;

      const occUid = await createOccurrence("AnchorEndNoPeriod");

      const res: any = await runtime.invoke(
        occUid,
        "anchorEnd",
        { atMs: Date.now() },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      // periodUntil: period 1225 + new point (3) + 1281, then 4872 = 6
      expect(raw.createdFacts).toHaveLength(6);
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(0);
      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
    }, 30000);
  });
});
