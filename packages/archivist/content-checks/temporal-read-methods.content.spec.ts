import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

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
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("Temporal/causal read methods — content check (#694)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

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
    const { uid } = await mintIndividual(s.factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  const REQUIRED_METHODS = [
    { kindUid: 193671, name: "getPeriod" },
    { kindUid: 193671, name: "getPoint" },
    { kindUid: 193671, name: "getInvolvements" },
    { kindUid: 193671, name: "getEffects" },
    { kindUid: 193671, name: "addInvolvement" },
    { kindUid: 730044, name: "getOccurrencesFor" },
    { kindUid: 730044, name: "getStates" },
    { kindUid: 730044, name: "enterState" },
    { kindUid: 790123, name: "getCauses" },
    { kindUid: 790123, name: "getStateOccupant" },
    { kindUid: 790123, name: "getTransitionPredecessors" },
    { kindUid: 790123, name: "getTransitionSuccessors" },
    { kindUid: 790123, name: "relateCause" },
    { kindUid: 790123, name: "setOccurrencePeriod" },
    { kindUid: 790123, name: "setOccurrencePoint" },
    { kindUid: 790123, name: "transitionState" },
  ];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    // Provision synthetic kinds. FactService maintains their lineage caches.
    ({ uid: poKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestPOKind"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    }));
    ({ uid: stateKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestStateKind"),
      parentUid: STATE_UID,
      parentName: "state",
      collectionUid,
    }));
    ({ uid: occurrenceKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestOccurrenceKind"),
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  // =====================================================================
  // Scenario A: addInvolvement read-pair consistency
  // =====================================================================

  describe("addInvolvement read-pair consistency", () => {
    it("getInvolvements (Occ side) and getOccurrencesFor (PO side) both see the same fact", async () => {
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

      await s.runtime.invoke(
        occUid,
        "addInvolvement",
        { objectUid: poUid, involvementRelUid: PERFORMER_REL },
        [collectionUid],
        collectionUid,
      );

      // Read from Occurrence side
      const occReadRes: any = await s.runtime.invoke(
        occUid,
        "getInvolvements",
        { involvementRelUid: PERFORMER_REL },
        [collectionUid],
        collectionUid,
      );
      const occReadRaw = unwrap(occReadRes);
      expect(occReadRaw.returnMap?.results).toContain(poUid);

      // Read from PO side
      const poReadRes: any = await s.runtime.invoke(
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
      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Motor"),
      );

      const enterRes: any = await s.runtime.invoke(
        poUid,
        "enterState",
        { stateKindUid },
        [collectionUid],
        collectionUid,
      );
      const enterRaw = unwrap(enterRes);
      const stateUid = Number(enterRaw.returnMap?.state);

      // Read from PO side
      const statesRes: any = await s.runtime.invoke(
        poUid,
        "getStates",
        {},
        [collectionUid],
        collectionUid,
      );
      const statesRaw = unwrap(statesRes);
      expect(statesRaw.returnMap?.results).toContain(stateUid);

      // Read from State side — dispatched on the State entity
      const occupantRes: any = await s.runtime.invoke(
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
      const fromRes: any = await s.runtime.invoke(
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

      await s.runtime.invoke(
        fromStateUid,
        "transitionState",
        { toStateUid, viaOccurrenceUid: occUid },
        [collectionUid],
        collectionUid,
      );

      // getTransitionSuccessors from fromState → contains toState
      const succRes: any = await s.runtime.invoke(
        fromStateUid,
        "getTransitionSuccessors",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(succRes).returnMap?.results).toContain(toStateUid);

      // getTransitionPredecessors from toState → contains fromState
      const predRes: any = await s.runtime.invoke(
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
      await s.runtime.invoke(
        effectOccUid,
        "relateCause",
        { causeUid: causeOccUid },
        [collectionUid],
        collectionUid,
      );

      // getCauses on the occurrence effect entity must resolve to the State-registered method.
      const causesRes: any = await s.runtime.invoke(
        effectOccUid,
        "getCauses",
        {},
        [collectionUid],
        collectionUid,
      );
      expect(unwrap(causesRes).returnMap?.results).toContain(causeOccUid);

      // Symmetric: getEffects on the cause should surface the effect.
      const effectsRes: any = await s.runtime.invoke(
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
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("IntervalEvent"),
      );

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      const periodRes: any = await s.runtime.invoke(
        occUid,
        "setOccurrencePeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const periodRaw = unwrap(periodRes);
      const periodUid = Number(periodRaw.returnMap?.period);

      const readRes: any = await s.runtime.invoke(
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
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("NoTimeEvent"),
      );

      const readRes: any = await s.runtime.invoke(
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
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("InstantEvent"),
      );

      const atMs = Date.now();
      const pointRes: any = await s.runtime.invoke(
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

      const readRes: any = await s.runtime.invoke(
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
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("PeriodOnlyEvent"),
      );

      await s.runtime.invoke(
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
      const readRes: any = await s.runtime.invoke(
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
