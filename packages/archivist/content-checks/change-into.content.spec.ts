import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

describe("changeInto compound method — content check (#733)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const CLASSIFICATION_REL = 1225;
  const IS_IN_STATE_REL = 5448;
  const IS_CHANGED_INTO_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const OCCURRED_DURING_REL = 4872;
  const TERMINATES_AT_REL = 1281;
  const BEGINS_AT_REL = 1384;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let toStateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_changeInto_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const createPOWithState = async (): Promise<{
    poUid: number;
    stateUid: number;
  }> => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("PO"),
    );
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("FromState"),
    );

    await insertFacts(s.factService, [
      {
        lh_object_uid: poUid,
        lh_object_name: "PO",
        rel_type_uid: IS_IN_STATE_REL,
        rel_type_name: "is in state",
        rh_object_uid: stateUid,
        rh_object_name: "FromState",
        collection_uid: collectionUid,
      },
    ]);
    return { poUid, stateUid };
  };

  const REQUIRED_METHODS = [
    { kindUid: 790123, name: "changeInto" },
    { kindUid: 790123, name: "setOccurrenceBegin" },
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

    // PO kind (⊂ 730044), source and target state kinds (⊂ 790123) and
    // occurrence kind (⊂ 193671). FactService maintains their lineage caches.
    ({ uid: poKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestPOKind"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    }));
    ({ uid: stateKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestFromStateKind"),
      parentUid: STATE_UID,
      parentName: "state",
      collectionUid,
    }));
    ({ uid: toStateKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestToStateKind"),
      parentUid: STATE_UID,
      parentName: "state",
      collectionUid,
    }));
    ({ uid: occurrenceKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestOccKind"),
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

  it("changeInto without atMs creates new state + via-occurrence + wires 1199/4672/4671", async () => {
    const { poUid, stateUid: fromStateUid } = await createPOWithState();

    const result: any = await s.runtime.invoke(
      fromStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    expect(newStateUid).not.toBe(fromStateUid);

    // returnMap includes fromState and viaOccurrence
    expect(raw.returnMap?.fromState).toBe(fromStateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe("number");

    // New state is classified under toStateKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [newStateUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);

    // PO has 5448 fact pointing to newState
    const isInStateRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [poUid, IS_IN_STATE_REL, newStateUid],
    );
    expect(isInStateRows).toHaveLength(1);

    // 1199: fromState -> changed into -> newState
    const changedIntoRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [fromStateUid, IS_CHANGED_INTO_REL, newStateUid],
    );
    expect(changedIntoRows).toHaveLength(1);

    // Find the via-occurrence via 4672 fact
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);

    // 4671: viaOcc -> cause of begin of -> newState
    const causeBeginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginRows).toHaveLength(1);

    // Via-occurrence classified under the given kind
    const viaOccClassRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(viaOccClassRows).toHaveLength(1);
  });

  it("changeInto with atMs + pre-established period closes fromState and opens newState", async () => {
    const { stateUid: fromStateUid } = await createPOWithState();

    // Pre-establish an open period on fromState
    await s.runtime.invoke(
      fromStateUid,
      "setOccurrenceBegin",
      { atMs: 1000000000000 },
      [collectionUid],
      collectionUid,
    );

    // Invoke changeInto with atMs
    const result: any = await s.runtime.invoke(
      fromStateUid,
      "changeInto",
      {
        toStateKindUid,
        viaOccurrenceKindUid: occurrenceKindUid,
        atMs: 1000000060000,
      },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // Via-occurrence
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);

    // fromState period should be closed (has 1281)
    const fromPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromStateUid, OCCURRED_DURING_REL],
    );
    expect(fromPeriodRows.length).toBeGreaterThanOrEqual(1);
    const fromPeriodUid = Number(fromPeriodRows[0].rh_object_uid);

    const endRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);

    // newState period should be opened (has 1384)
    const newPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newStateUid, OCCURRED_DURING_REL],
    );
    expect(newPeriodRows.length).toBeGreaterThanOrEqual(1);
    const newPeriodUid = Number(newPeriodRows[0].rh_object_uid);

    const beginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newPeriodUid, BEGINS_AT_REL],
    );
    expect(beginRows).toHaveLength(1);
  });

  it("changeInto with atMs but no pre-established period gives fromState a period that only ends, and opens newState (#1349)", async () => {
    const { stateUid: fromStateUid } = await createPOWithState();

    const result: any = await s.runtime.invoke(
      fromStateUid,
      "changeInto",
      {
        toStateKindUid,
        viaOccurrenceKindUid: occurrenceKindUid,
        atMs: 1000000120000,
      },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // Via-occurrence
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);

    // fromState gets a period that ends at atMs and has no begin (#1349)
    const fromPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromStateUid, OCCURRED_DURING_REL],
    );
    expect(fromPeriodRows).toHaveLength(1);
    const fromPeriodUid = Number(fromPeriodRows[0].rh_object_uid);
    const fromBeginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, BEGINS_AT_REL],
    );
    expect(fromBeginRows).toHaveLength(0);
    const fromEndRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, TERMINATES_AT_REL],
    );
    expect(fromEndRows).toHaveLength(1);

    // newState SHOULD have a period (setOccurrenceBegin ran)
    const newPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newStateUid, OCCURRED_DURING_REL],
    );
    expect(newPeriodRows.length).toBeGreaterThanOrEqual(1);
  });

  it("guard-skips when no PO occupies the state (no 5448 fact)", async () => {
    // Create an orphaned state with no PO wired via 5448
    const orphanStateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("OrphanState"),
    );

    const result: any = await s.runtime.invoke(
      orphanStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toHaveLength(0);
  });

  it("returned UID is the new state, not the via-occurrence or fromState", async () => {
    const { stateUid: fromStateUid } = await createPOWithState();

    const result: any = await s.runtime.invoke(
      fromStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const returnedUid = raw.returnMap?.toState;
    expect(returnedUid).not.toBe(fromStateUid);

    // The via-occurrence is a different UID
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);
    expect(returnedUid).not.toBe(viaOccUid);

    // Returned UID should be classified under toStateKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [returnedUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);
  });
});
