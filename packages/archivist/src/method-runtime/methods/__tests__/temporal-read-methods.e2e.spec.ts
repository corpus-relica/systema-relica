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
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../../test/e2e/harness";
import { withRealValidation } from "../../../../test/e2e/method-services";

/**
 * End-to-end tests for temporal/causal read methods (#694).
 *
 * Verifies against a live PostgreSQL + Redis stack:
 *   - Read-pair consistency for addInvolvement (both-side visibility)
 *   - Read-pair consistency for enterState (getStates ↔ getStateOccupant)
 *   - Full state lifecycle reads: getTransitionSuccessors/Predecessors chain
 *   - Cause/effect supertype-walk dispatch: getCauses invoked on an occurrence
 *     entity reaches the State-registered method via the lineage supertype walk
 *   - Multi-hop getPeriod against setOccurrencePeriod-created occurrence
 *   - Multi-hop getPoint against refactored setOccurrencePoint-created occurrence
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Temporal/causal read methods — E2E (#694)", () => {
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

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const POINT_IN_TIME_UID = 550023;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_temporal_read_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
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

      // Provision synthetic kinds. FactService maintains their lineage caches.
      ({ uid: poKindUid } = await mintKind(factService, {
        name: uniqueName("TestPOKind"),
        parentUid: PHYSICAL_OBJECT_UID,
        parentName: "physical object",
        collectionUid,
      }));
      ({ uid: stateKindUid } = await mintKind(factService, {
        name: uniqueName("TestStateKind"),
        parentUid: STATE_UID,
        parentName: "state",
        collectionUid,
      }));
      ({ uid: occurrenceKindUid } = await mintKind(factService, {
        name: uniqueName("TestOccurrenceKind"),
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

  // =====================================================================
  // Scenario A: addInvolvement read-pair consistency
  // =====================================================================

  describe("addInvolvement read-pair consistency", () => {
    it("getInvolvements (Occ side) and getOccurrencesFor (PO side) both see the same fact", async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Valve"),
      );
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Cycle"),
      );
      const PERFORMER_REL = 5644;

      await runtime.invoke(
        occUid,
        "addInvolvement",
        { objectUid: poUid, involvementRelUid: PERFORMER_REL },
        [collectionUid],
        collectionUid,
      );

      // Read from Occurrence side
      const occReadRes: any = await runtime.invoke(
        occUid,
        "getInvolvements",
        { involvementRelUid: PERFORMER_REL },
        [collectionUid],
        collectionUid,
      );
      const occReadRaw = unwrap(occReadRes);
      expect(occReadRaw.returnMap?.results).toContain(poUid);

      // Read from PO side
      const poReadRes: any = await runtime.invoke(
        poUid,
        "getOccurrencesFor",
        { involvementRelUid: PERFORMER_REL },
        [collectionUid],
        collectionUid,
      );
      const poReadRaw = unwrap(poReadRes);
      expect(poReadRaw.returnMap?.results).toContain(occUid);
    }, 15000);
  });

  // =====================================================================
  // Scenario B: enterState read-pair consistency
  // =====================================================================

  describe("enterState read-pair consistency", () => {
    it("getStates (PO side) and getStateOccupant (State side) return symmetric results", async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Motor"),
      );

      const enterRes: any = await runtime.invoke(
        poUid,
        "enterState",
        { stateKindUid },
        [collectionUid],
        collectionUid,
      );
      const enterRaw = unwrap(enterRes);
      const stateUid = Number(enterRaw.returnMap?.state);

      // Read from PO side
      const statesRes: any = await runtime.invoke(
        poUid,
        "getStates",
        {},
        [collectionUid],
        collectionUid,
      );
      const statesRaw = unwrap(statesRes);
      expect(statesRaw.returnMap?.results).toContain(stateUid);

      // Read from State side — dispatched on the State entity
      const occupantRes: any = await runtime.invoke(
        stateUid,
        "getStateOccupant",
        {},
        [collectionUid],
        collectionUid,
      );
      const occupantRaw = unwrap(occupantRes);
      expect(occupantRaw.returnMap?.results).toContain(poUid);
    }, 15000);
  });

  // =====================================================================
  // Scenario C: full lifecycle — transition chain reads
  // =====================================================================

  describe("transition chain reads", () => {
    it("getTransitionSuccessors/Predecessors reflect enterState → transitionState writes", async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Pump"),
      );
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("SwitchEvent"),
      );

      // Enter fromState
      const fromRes: any = await runtime.invoke(
        poUid,
        "enterState",
        { stateKindUid },
        [collectionUid],
        collectionUid,
      );
      const fromStateUid = Number(unwrap(fromRes).returnMap?.state);

      // Create successor state and transition
      const toStateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("S-next"),
      );

      await runtime.invoke(
        fromStateUid,
        "transitionState",
        { toStateUid, viaOccurrenceUid: occUid },
        [collectionUid],
        collectionUid,
      );

      // getTransitionSuccessors from fromState → contains toState
      const succRes: any = await runtime.invoke(
        fromStateUid,
        "getTransitionSuccessors",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(succRes).returnMap?.results).toContain(toStateUid);

      // getTransitionPredecessors from toState → contains fromState
      const predRes: any = await runtime.invoke(
        toStateUid,
        "getTransitionPredecessors",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(predRes).returnMap?.results).toContain(fromStateUid);
    }, 15000);
  });

  // =====================================================================
  // Scenario D: getCauses dispatch reach from Occurrence (supertype walk)
  // =====================================================================

  describe("cause/effect supertype-walk dispatch", () => {
    it("getCauses (State-registered) reaches occurrence entities via supertype walk", async () => {
      if (!servicesReady) return;

      const effectOccUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Effect"),
      );
      const causeOccUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Cause"),
      );

      // Use relateCause (State-registered) on an occurrence entity — exercises supertype dispatch.
      await runtime.invoke(
        effectOccUid,
        "relateCause",
        { causeUid: causeOccUid },
        [collectionUid],
        collectionUid,
      );

      // getCauses on the occurrence effect entity must resolve to the State-registered method.
      const causesRes: any = await runtime.invoke(
        effectOccUid,
        "getCauses",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(causesRes).returnMap?.results).toContain(causeOccUid);

      // Symmetric: getEffects on the cause should surface the effect.
      const effectsRes: any = await runtime.invoke(
        causeOccUid,
        "getEffects",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(effectsRes).returnMap?.results).toContain(effectOccUid);
    }, 15000);
  });

  // =====================================================================
  // Scenario E: getPeriod multi-hop against setOccurrencePeriod
  // =====================================================================

  describe("getPeriod multi-hop", () => {
    it("returns period + start/end points + values for an occurrence anchored via setOccurrencePeriod", async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("IntervalEvent"),
      );

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      const periodRes: any = await runtime.invoke(
        occUid,
        "setOccurrencePeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const periodRaw = unwrap(periodRes);
      const periodUid = Number(periodRaw.returnMap?.period);

      const readRes: any = await runtime.invoke(
        occUid,
        "getPeriod",
        {},
        [collectionUid],
        collectionUid,
      );
      const readRaw = unwrap(readRes);

      // Multi-key returnMap: periods, startPoints, startValues, endPoints, endValues
      // Assert the period is present and the returnMap has the expected keys.
      expect(readRaw.returnMap?.periods).toContain(periodUid);
      const totalValues = Object.values(readRaw.returnMap ?? {}).flat().length;
      expect(totalValues).toBeGreaterThanOrEqual(5);
    }, 15000);

    it("returns an empty bag for an occurrence with no period anchor (graceful)", async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("NoTimeEvent"),
      );

      const readRes: any = await runtime.invoke(
        occUid,
        "getPeriod",
        {},
        [collectionUid],
        collectionUid,
      );
      const readRaw = unwrap(readRes);
      // All query-result keys present but with empty arrays (no matching facts)
      expect(Object.values(readRaw.returnMap ?? {}).flat()).toHaveLength(0);
    }, 15000);
  });

  // =====================================================================
  // Scenario F: getPoint multi-hop against refactored setOccurrencePoint
  // =====================================================================

  describe("getPoint multi-hop (direct-point model)", () => {
    it("returns point + value for an occurrence anchored via refactored setOccurrencePoint", async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("InstantEvent"),
      );

      const atMs = Date.now();
      const pointRes: any = await runtime.invoke(
        occUid,
        "setOccurrencePoint",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const pointRaw = unwrap(pointRes);
      const pointUid = Number(pointRaw.returnMap?.point);

      // Point should be classified as point-in-time
      const pointClass = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225",
        [pointUid],
      );
      expect(Number(pointClass[0].rh_object_uid)).toBe(POINT_IN_TIME_UID);

      const readRes: any = await runtime.invoke(
        occUid,
        "getPoint",
        {},
        [collectionUid],
        collectionUid,
      );
      const readRaw = unwrap(readRes);

      expect(readRaw.returnMap?.points).toContain(pointUid);
      // points + values = at least 2 entries total
      const totalValues = Object.values(readRaw.returnMap ?? {}).flat().length;
      expect(totalValues).toBeGreaterThanOrEqual(2);
    }, 15000);

    it("returns no point for an occurrence anchored only by a period (=4800 leaves out the 4872 period, #1015)", async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("PeriodOnlyEvent"),
      );

      const periodRes: any = await runtime.invoke(
        occUid,
        "setOccurrencePeriod",
        { beginMs: Date.now(), endMs: Date.now() + 1000 },
        [collectionUid],
        collectionUid,
      );

      // GEL expands a relation to its subtypes (#762), and 4872 (occurred
      // during period) specializes 4800 (location in time), so a bare 4800
      // query would find the period. getPoint reads `=4800` since #1015: a
      // period is not a point, so it answers none here.
      const readRes: any = await runtime.invoke(
        occUid,
        "getPoint",
        {},
        [collectionUid],
        collectionUid,
      );
      const readRaw = unwrap(readRes);
      expect(Object.values(readRaw.returnMap ?? {}).flat()).toEqual([]);
    }, 15000);
  });
});
