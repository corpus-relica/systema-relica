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

describe("Compound method composability — content check (#770)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;
  const CLASSIFICATION_REL = 1225;
  const IS_PART_OF_REL = 1254;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_compose_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const createKind = async (
    parentKindUid: number,
    parentKindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintKind(s.factService, {
      name,
      parentUid: parentKindUid,
      parentName: parentKindName,
      collectionUid,
    });
    return uid;
  };

  const REQUIRED_METHODS = [
    { kindUid: 730044, name: "enterState" },
    { kindUid: 730044, name: "transitionTo" },
    { kindUid: 193671, name: "addPart" },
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

    // Create kind hierarchy (FactService maintains the lineage caches)
    poKindUid = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("TestPOKind"),
    );
    stateKindUid = await createKind(
      STATE_UID,
      "state",
      uniqueName("TestStateKind"),
    );
    occKindUid = await createKind(
      OCCURRENCE_UID,
      "occurrence",
      uniqueName("TestOccKind"),
    );
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("addPart with existing partUid skips creation — wires the provided UID", async () => {
    const wholeUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("Whole"),
    );
    const existingPartUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("ExistingPart"),
    );

    const result: any = await s.runtime.invoke(
      wholeUid,
      "addPart",
      { partKindUid: occKindUid, partUid: existingPartUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.returnMap?.part).toBe(existingPartUid);

    const partFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingPartUid, IS_PART_OF_REL, wholeUid],
    );
    expect(partFacts).toHaveLength(1);

    // Only 1 fact created: the 1190 composition fact (no 1225 classification)
    expect(raw.createdFacts).toHaveLength(1);
  });

  it("transitionTo with viaOccurrenceUid uses existing occurrence for causal wiring", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Machine"),
    );
    const existingOccUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("ExistingOcc"),
    );

    // Put PO in initial state via enterState
    const enterResult: any = await s.runtime.invoke(
      poUid,
      "enterState",
      { stateKindUid },
      [collectionUid],
      collectionUid,
    );
    const enterRaw = unwrap(enterResult);
    const initialStateUid = enterRaw.returnMap?.state;
    expect(initialStateUid).toBeDefined();

    // Now transition, reusing the existing occurrence
    const transResult: any = await s.runtime.invoke(
      poUid,
      "transitionTo",
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: existingOccUid,
      },
      [collectionUid],
      collectionUid,
    );
    const transRaw = unwrap(transResult);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // transitionTo returns viaOccurrence and fromState via destructured capture
    expect(transRaw.returnMap?.viaOccurrence).toBe(existingOccUid);
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // The existing occurrence should be in the causal facts — no new occurrence created
    const causeEndFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingOccUid, IS_CAUSE_OF_END_OF_REL, initialStateUid],
    );
    expect(causeEndFacts).toHaveLength(1);

    const causeBeginFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginFacts).toHaveLength(1);

    // Verify no second occurrence was classified (only the pre-existing one)
    const occClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [existingOccUid, CLASSIFICATION_REL],
    );
    expect(occClassFacts).toHaveLength(1); // only the seed classification
  });

  it("compose: addPart → extract UID → transitionTo with viaOccurrenceUid", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Robot"),
    );
    const wholeOccUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("Assembly"),
    );

    // Put PO in a state
    const enterResult: any = await s.runtime.invoke(
      poUid,
      "enterState",
      { stateKindUid },
      [collectionUid],
      collectionUid,
    );
    const enterRaw = unwrap(enterResult);
    const initialStateUid = enterRaw.returnMap?.state;

    // Step 1: addPart — creates a sub-occurrence
    const addPartResult: any = await s.runtime.invoke(
      wholeOccUid,
      "addPart",
      { partKindUid: occKindUid },
      [collectionUid],
      collectionUid,
    );
    const addPartRaw = unwrap(addPartResult);
    const partUid = addPartRaw.returnMap?.part;
    expect(partUid).toBeDefined();
    expect(typeof partUid).toBe("number");

    // addPart also returns compositionFact
    expect(addPartRaw.returnMap?.compositionFact).toBeDefined();
    expect(typeof addPartRaw.returnMap?.compositionFact).toBe("number");

    // Step 2: transitionTo — reuse the part occurrence as viaOccurrenceUid
    const transResult: any = await s.runtime.invoke(
      poUid,
      "transitionTo",
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: partUid,
      },
      [collectionUid],
      collectionUid,
    );
    const transRaw = unwrap(transResult);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // transitionTo returns viaOccurrence (same as the partUid we passed)
    expect(transRaw.returnMap?.viaOccurrence).toBe(partUid);
    // transitionTo returns fromState (the initial state)
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // Verify the SAME occurrence UID from addPart is in the causal wiring
    const causeEndFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [partUid, IS_CAUSE_OF_END_OF_REL],
    );
    expect(causeEndFacts).toHaveLength(1);
    expect(Number(causeEndFacts[0].rh_object_uid)).toBe(initialStateUid);

    const causeBeginFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [partUid, IS_CAUSE_OF_BEGIN_OF_REL],
    );
    expect(causeBeginFacts).toHaveLength(1);
    expect(Number(causeBeginFacts[0].rh_object_uid)).toBe(newStateUid);

    // Verify part is also wired as part-of-whole
    const partFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [partUid, IS_PART_OF_REL, wholeOccUid],
    );
    expect(partFacts).toHaveLength(1);
  });
});
