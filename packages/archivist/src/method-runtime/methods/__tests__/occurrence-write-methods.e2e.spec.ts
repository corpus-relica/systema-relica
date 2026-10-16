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
 * End-to-end tests for the three atomic occurrence write methods (#690):
 *   - createOccurrence
 *   - setOccurrencePeriod
 *   - setOccurrencePoint
 *
 * Exercises the full dispatch path through MethodRuntimeService.invoke,
 * including nested `invoke:` dispatches (since #1338 createOccurrence and
 * openPeriod classify their new thing themselves, not through `create`).
 * Verifies that the full set of facts (direct + nested) is produced with the
 * correct rel-type signature.
 *
 * Fact accounting: the interpreter merges nested `invoke:` createdFacts into
 * the outer method's `createdFacts` array, so `result.createdFacts.length`
 * reflects the full set of facts produced during the invocation (direct + nested).
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Atomic occurrence write methods — E2E (#690)", () => {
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
  const PERIOD_IN_TIME_UID = 2064;
  const POINT_IN_TIME_UID = 550023;
  const TIME_IN_MS_UID = 1000000023;

  let collectionUid: number;
  let occurrenceKindUid: number;
  // Only a creation or termination (1341) may play the roles of 2026
  // "triggering", so the trigger tests' occurrences are of this kind (#1266).
  let triggerKindUid: number;
  let occurrenceKindClassFactUid: number;
  let occurrenceKindName: string;

  const uniqueName = (prefix: string) =>
    `${prefix}_occ_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  /** Look up the classification fact (1225) for an entity to find its entity UID. */
  const findClassificationFactByEntity = async (
    entityUid: number,
  ): Promise<any | null> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225",
      [entityUid],
    );
    return rows[0] ?? null;
  };

  /** Collect all facts in the period chain rooted at an occurrence UID. */
  const collectPeriodChainFacts = async (
    occurrenceUid: number,
  ): Promise<any[]> => {
    const allFacts: any[] = [];

    // Occurrence classification
    const classRow = await findClassificationFactByEntity(occurrenceUid);
    if (classRow) allFacts.push(classRow);

    // Occurrence → period (4872)
    const duringRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 4872",
      [occurrenceUid],
    );
    allFacts.push(...duringRows);
    if (duringRows.length === 0) return allFacts;

    const periodUid = Number(duringRows[0].rh_object_uid);
    // Period classification + begin + end
    const periodFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN (1225, 1384, 1281)",
      [periodUid],
    );
    allFacts.push(...periodFacts);

    const pointUids: number[] = [];
    for (const pf of periodFacts) {
      if ([1384, 1281].includes(Number(pf.rel_type_uid))) {
        pointUids.push(Number(pf.rh_object_uid));
      }
    }
    const uniquePointUids = Array.from(new Set(pointUids));

    // For each unique point: classification + scale-value
    for (const pUid of uniquePointUids) {
      const pFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid IN (1225, 5025)",
        [pUid],
      );
      allFacts.push(...pFacts);

      // For each scale-value: the 1726 qualification
      for (const pf of pFacts) {
        if (Number(pf.rel_type_uid) === 5025) {
          const valueUid = Number(pf.rh_object_uid);
          const vFacts = await queryFacts(
            "lh_object_uid = $1 AND rel_type_uid = 1726",
            [valueUid],
          );
          allFacts.push(...vFacts);
        }
      }
    }

    return allFacts;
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

      // Provision a synthetic occurrence kind (specialization of Occurrence 193671).
      // FactService maintains its lineage cache, so MethodRuntimeService dispatch
      // can walk [kindUid, 193671, ...ancestors] to find registered methods.
      occurrenceKindName = uniqueName("TestMeetingKind");
      ({ uid: occurrenceKindUid, factUid: occurrenceKindClassFactUid } =
        await mintKind(factService, {
          name: occurrenceKindName,
          parentUid: OCCURRENCE_UID,
          parentName: "occurrence",
          collectionUid,
        }));
      ({ uid: triggerKindUid } = await mintKind(factService, {
        name: uniqueName("TestTriggerKind"),
        parentUid: 1341,
        parentName: "creation or termination",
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

  describe("createOccurrence", () => {
    it("delegates to `create` via invoke: and produces a real 1225 classification fact in PG", async () => {
      if (!servicesReady) return;

      const name = uniqueName("TestMeeting");
      const result: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // createOccurrence's body is all-invoke but interpreter merges nested
      // facts into outer createdFacts, so we see the 1 classification here.
      expect(raw.createdFacts).toHaveLength(1);
      expect(raw.returnMap).toBeDefined();
      const occurrenceUid = Number(raw.returnMap?.newEntity);

      // Verify the 1225 classification fact landed in PG
      const classRow = await queryFacts("fact_uid = $1", [raw.createdFacts[0]]);
      expect(classRow).toHaveLength(1);
      expect(Number(classRow[0].rel_type_uid)).toBe(1225);
      expect(Number(classRow[0].rh_object_uid)).toBe(occurrenceKindUid);
      expect(classRow[0].lh_object_name).toBe(name);
      expect(Number(classRow[0].collection_uid)).toBe(collectionUid);
    }, 15000);
  });

  describe("setOccurrencePeriod", () => {
    it("wires a 10-fact period chain onto an existing occurrence", async () => {
      if (!servicesReady) return;

      // Step 1: create an occurrence (1 fact)
      const name = uniqueName("PeriodMeeting");
      const createRes: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const createRaw = unwrap(createRes);
      const occurrenceUid = Number(createRaw.returnMap?.newEntity);

      const classRow = await findClassificationFactByEntity(occurrenceUid);
      expect(classRow).not.toBeNull();

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      // Step 2: wire the period chain
      const periodRes: any = await runtime.invoke(
        occurrenceUid,
        "setOccurrencePeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const periodRaw = unwrap(periodRes);

      // createdFacts = 10 (#727 composition):
      //   openPeriod: period 1225 [1] + findOrCreatePoint(begin) [3] + 1384 [1] = 5
      //   closePeriod: findOrCreatePoint(end) [3] + 1281 [1] = 4
      //   setOccurrencePeriod direct: 4872 [1] = 1
      expect(periodRaw.createdFacts).toHaveLength(10);

      // Verify occurred-during fact (4872) → period entity
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occurrenceUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Period classification (1225 → 2064) — created via nested invoke
      const periodClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225",
        [periodUid],
      );
      expect(periodClass).toHaveLength(1);
      expect(Number(periodClass[0].rh_object_uid)).toBe(PERIOD_IN_TIME_UID);

      // Period begin (1384) and end (1281) point to DIFFERENT entities
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);
      const startPointUid = Number(beginRows[0].rh_object_uid);

      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
      const endPointUid = Number(endRows[0].rh_object_uid);
      expect(endPointUid).not.toBe(startPointUid);

      // Start point classification (via nested invoke)
      const startClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225",
        [startPointUid],
      );
      expect(startClass).toHaveLength(1);
      expect(Number(startClass[0].rh_object_uid)).toBe(POINT_IN_TIME_UID);

      // Start point scale-value (5025)
      const startVal = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [startPointUid],
      );
      expect(startVal).toHaveLength(1);
      const startValueUid = Number(startVal[0].rh_object_uid);
      expect(startVal[0].rh_object_name).toBe(String(beginMs));

      // Start value qualification (1726 → ms)
      const startQual = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1726",
        [startValueUid],
      );
      expect(startQual).toHaveLength(1);
      expect(Number(startQual[0].rh_object_uid)).toBe(TIME_IN_MS_UID);

      // End point classification
      const endClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225",
        [endPointUid],
      );
      expect(endClass).toHaveLength(1);
      expect(Number(endClass[0].rh_object_uid)).toBe(POINT_IN_TIME_UID);

      // End point scale-value
      const endVal = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [endPointUid],
      );
      expect(endVal).toHaveLength(1);
      const endValueUid = Number(endVal[0].rh_object_uid);
      expect(endVal[0].rh_object_name).toBe(String(endMs));

      // End value qualification
      const endQual = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1726",
        [endValueUid],
      );
      expect(endQual).toHaveLength(1);
      expect(Number(endQual[0].rh_object_uid)).toBe(TIME_IN_MS_UID);

      // Sanity check: walking the period chain from the occurrence finds
      // all 11 facts (1 occurrence classification + 10 period chain).
      const chainFacts = await collectPeriodChainFacts(occurrenceUid);
      expect(chainFacts).toHaveLength(11);
    }, 30000);
  });

  describe("closePeriod double-close (#728, #1349)", () => {
    it("is refused when the period already has a 1281 (terminates at) fact", async () => {
      if (!servicesReady) return;

      // Create an occurrence with a fully-closed period
      const name = uniqueName("DoubleCloseMeeting");
      const createRes: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const createRaw = unwrap(createRes);
      const occurrenceUid = Number(createRaw.returnMap?.newEntity);

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      const periodRes: any = await runtime.invoke(
        occurrenceUid,
        "setOccurrencePeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const periodRaw = unwrap(periodRes);

      // Extract the period UID from the 4872 fact
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occurrenceUid],
      );
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Verify period already has 1281 (pre-condition)
      const preEndRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(preEndRows).toHaveLength(1);

      // Attempt to close again: refused, naming the occurrence and its end (#1349)
      await expect(
        runtime.invoke(
          periodUid,
          "closePeriod",
          { endMs: endMs + 1000 },
          [collectionUid],
          collectionUid,
        ),
      ).rejects.toThrow(
        `"${name}" (${occurrenceUid}) already ends at ${new Date(endMs).toISOString()}. reanchorEnd moves an end.`,
      );

      // Still exactly 1 terminates-at fact (no duplicate)
      const postEndRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(postEndRows).toHaveLength(1);
    }, 30000);
  });

  describe("occursAfter — temporal sequence write (#730)", () => {
    it("creates a single 1388 fact and is found by successor/predecessor read methods", async () => {
      if (!servicesReady) return;

      // Create two occurrences
      const nameA = uniqueName("OccA");
      const nameB = uniqueName("OccB");

      const resA: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name: nameA, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawA = unwrap(resA);
      const occA = Number(rawA.returnMap?.newEntity);

      const resB: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name: nameB, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawB = unwrap(resB);
      const occB = Number(rawB.returnMap?.newEntity);

      // occB.occursAfter(occA) → "B occurs after A"
      const seqRes: any = await runtime.invoke(
        occB,
        "occursAfter",
        { predecessorUid: occA },
        [collectionUid],
        collectionUid,
      );
      const seqRaw = unwrap(seqRes);

      expect(seqRaw.createdFacts).toHaveLength(1);

      // Verify the 1388 fact: occA (LH) > 1388 > occB (RH). 1388 puts the
      // predecessor first ("A occurs before B"), whichever method wrote it (#1332).
      const seqRows = await queryFacts("fact_uid = $1", [
        seqRaw.createdFacts[0],
      ]);
      expect(seqRows).toHaveLength(1);
      expect(Number(seqRows[0].lh_object_uid)).toBe(occA);
      expect(Number(seqRows[0].rel_type_uid)).toBe(1388);
      expect(Number(seqRows[0].rh_object_uid)).toBe(occB);

      // Read round-trip: getSuccessorOccurrences on occA → should find occB
      const succRes: any = await runtime.invoke(
        occA,
        "getSuccessorOccurrences",
        {},
        [collectionUid],
        collectionUid,
      );
      const succRaw = unwrap(succRes);
      const succUids = (succRaw.returnMap?.results ?? []).map(Number);
      expect(succUids).toContain(occB);

      // Read round-trip: getPredecessorOccurrences on occB → should find occA
      const predRes: any = await runtime.invoke(
        occB,
        "getPredecessorOccurrences",
        {},
        [collectionUid],
        collectionUid,
      );
      const predRaw = unwrap(predRes);
      const predUids = (predRaw.returnMap?.results ?? []).map(Number);
      expect(predUids).toContain(occA);
    }, 30000);
  });

  describe("trigger methods — triggering relation writes (#731, #811)", () => {
    it("isTriggeringOf creates a single 2026 fact", async () => {
      if (!servicesReady) return;

      const nameA = uniqueName("TrigA");
      const nameB = uniqueName("TrigB");

      const resA: any = await runtime.invoke(
        triggerKindUid,
        "createOccurrence",
        { name: nameA, kindUid: triggerKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawA = unwrap(resA);
      const occA = Number(rawA.returnMap?.newEntity);

      const resB: any = await runtime.invoke(
        triggerKindUid,
        "createOccurrence",
        { name: nameB, kindUid: triggerKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawB = unwrap(resB);
      const occB = Number(rawB.returnMap?.newEntity);

      // occA.isTriggeringOf(occB) → "A is triggering of B"
      const trigRes: any = await runtime.invoke(
        occA,
        "isTriggeringOf",
        { targetUid: occB },
        [collectionUid],
        collectionUid,
      );
      const trigRaw = unwrap(trigRes);

      expect(trigRaw.createdFacts).toHaveLength(1);

      // Verify: occA (LH, role-1 triggering) > 2026 > occB (RH, role-2 triggered)
      const rows = await queryFacts("fact_uid = $1", [trigRaw.createdFacts[0]]);
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].lh_object_uid)).toBe(occA);
      expect(Number(rows[0].rel_type_uid)).toBe(2026);
      expect(Number(rows[0].rh_object_uid)).toBe(occB);
    }, 30000);

    it("isTriggeredBy creates a single 2026 fact (trigger=lh, self=rh)", async () => {
      if (!servicesReady) return;

      const nameA = uniqueName("TbA");
      const nameB = uniqueName("TbB");

      const resA: any = await runtime.invoke(
        triggerKindUid,
        "createOccurrence",
        { name: nameA, kindUid: triggerKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawA = unwrap(resA);
      const occA = Number(rawA.returnMap?.newEntity);

      const resB: any = await runtime.invoke(
        triggerKindUid,
        "createOccurrence",
        { name: nameB, kindUid: triggerKindUid },
        [collectionUid],
        collectionUid,
      );
      const rawB = unwrap(resB);
      const occB = Number(rawB.returnMap?.newEntity);

      // occB.isTriggeredBy(occA) → "B is triggered by A"
      const trigRes: any = await runtime.invoke(
        occB,
        "isTriggeredBy",
        { triggerUid: occA },
        [collectionUid],
        collectionUid,
      );
      const trigRaw = unwrap(trigRes);

      expect(trigRaw.createdFacts).toHaveLength(1);

      // Verify: occA (LH, role-1 triggering) > 2026 > occB (RH, role-2 triggered)
      const rows = await queryFacts("fact_uid = $1", [trigRaw.createdFacts[0]]);
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].lh_object_uid)).toBe(occA);
      expect(Number(rows[0].rel_type_uid)).toBe(2026);
      expect(Number(rows[0].rh_object_uid)).toBe(occB);
    }, 30000);
  });

  describe("setOccurrencePoint", () => {
    it("wires a 4-fact direct-point anchor via 4800 (location in time)", async () => {
      if (!servicesReady) return;

      const name = uniqueName("InstantMeeting");
      const createRes: any = await runtime.invoke(
        occurrenceKindUid,
        "createOccurrence",
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
        collectionUid,
      );
      const createRaw = unwrap(createRes);
      const occurrenceUid = Number(createRaw.returnMap?.newEntity);

      const atMs = Date.now();
      const pointRes: any = await runtime.invoke(
        occurrenceUid,
        "setOccurrencePoint",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const pointRaw = unwrap(pointRes);

      // createdFacts = 4 for a new millisecond: findOrCreatePoint's 1225
      // classification, 1726 qualification and 5025 scale-value, + the 4800
      expect(pointRaw.createdFacts).toHaveLength(4);

      // Occurrence → point (4800)
      const locationRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4800",
        [occurrenceUid],
      );
      expect(locationRows).toHaveLength(1);
      const pointUid = Number(locationRows[0].rh_object_uid);

      // Point is the interned one (MDR-002 D1, #1139): classified as
      // point-in-time (550023), named <ms>·<time-in-ms UID>
      const pointClassRow = await findClassificationFactByEntity(pointUid);
      expect(pointClassRow).toBeDefined();
      expect(Number(pointClassRow.rh_object_uid)).toBe(POINT_IN_TIME_UID);
      expect(pointClassRow.lh_object_name).toBe(`${atMs}·${TIME_IN_MS_UID}`);

      // Point has scale-value matching atMs
      const scaleVal = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [pointUid],
      );
      expect(scaleVal).toHaveLength(1);
      expect(scaleVal[0].rh_object_name).toBe(String(atMs));
      const valueUid = Number(scaleVal[0].rh_object_uid);

      // Value is qualified as time-unit (1726)
      const qual = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1726",
        [valueUid],
      );
      expect(qual).toHaveLength(1);
      expect(Number(qual[0].rh_object_uid)).toBe(TIME_IN_MS_UID);

      // Confirm no 4872 (period), 1384 (begin), or 1281 (end) facts exist for this occurrence —
      // the direct-point model intentionally avoids period indirection.
      const periodRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid IN (4872, 1384, 1281)",
        [occurrenceUid],
      );
      expect(periodRows).toHaveLength(0);
    }, 30000);

    // #1139: one point per millisecond, shared
    it("reuses the interned point for an instant that already has one", async () => {
      if (!servicesReady) return;

      const occurrenceAt = async (prefix: string) => {
        const res: any = await runtime.invoke(
          occurrenceKindUid,
          "createOccurrence",
          { name: uniqueName(prefix), kindUid: occurrenceKindUid },
          [collectionUid],
          collectionUid,
        );
        return Number(unwrap(res).returnMap?.newEntity);
      };
      const anchor = async (occurrenceUid: number, atMs: number) =>
        unwrap(
          await runtime.invoke(
            occurrenceUid,
            "setOccurrencePoint",
            { atMs },
            [collectionUid],
            collectionUid,
          ),
        );

      const atMs = Date.now() + 7;
      const first = await anchor(await occurrenceAt("SharedInstantA"), atMs);
      const secondOcc = await occurrenceAt("SharedInstantB");
      const second = await anchor(secondOcc, atMs);

      // Only the 4800 fact is new; both point at the same point
      expect(first.createdFacts).toHaveLength(4);
      expect(second.createdFacts).toHaveLength(1);
      expect(Number(second.returnMap?.point)).toBe(
        Number(first.returnMap?.point),
      );
      const location = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4800",
        [secondOcc],
      );
      expect(Number(location[0].rh_object_uid)).toBe(
        Number(first.returnMap?.point),
      );
      const points = await queryFacts(
        "rel_type_uid = 1225 AND rh_object_uid = $1 AND lh_object_name = $2",
        [POINT_IN_TIME_UID, `${atMs}·${TIME_IN_MS_UID}`],
      );
      expect(points).toHaveLength(1);
    }, 30000);
  });
});
