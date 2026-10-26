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

describe("endState compound method — content check (#739)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const CLASSIFICATION_REL = 1225;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const OCCURRED_DURING_REL = 4872;
  const TERMINATES_AT_REL = 1281;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_endState_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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
    { kindUid: 790123, name: "endState" },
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

    // Synthetic state kind (⊂ 790123) and occurrence kind (⊂ 193671).
    // FactService maintains their lineage caches.
    ({ uid: stateKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestStateKind"),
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

  it("endState without atMs creates via-occurrence + wires 4672", async () => {
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("ActiveState"),
    );

    const result: any = await s.runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // Return should include state and viaOccurrence
    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe("number");

    // Find the via-occurrence: look for 4672 fact with stateUid on RH
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);
    const viaOccUid = Number(causalRows[0].lh_object_uid);

    // returnMap.viaOccurrence matches the DB-queried via-occurrence
    expect(raw.returnMap?.viaOccurrence).toBe(viaOccUid);

    // Verify via-occurrence is classified under the given kind
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(classRows).toHaveLength(1);
  });

  it("endState with atMs + pre-established open period closes the period", async () => {
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("TimedState"),
    );

    // Pre-establish an open period via setOccurrenceBegin
    await s.runtime.invoke(
      stateUid,
      "setOccurrenceBegin",
      { atMs: 1000000000000 },
      [collectionUid],
      collectionUid,
    );

    // Now end the state with atMs
    const result: any = await s.runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000060000 },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // Verify 4672 fact exists
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);

    // Verify the period was closed: find 4872 period, check it has 1281
    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows.length).toBeGreaterThanOrEqual(1);
    const periodUid = Number(periodRows[0].rh_object_uid);

    const endRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [periodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);
  });

  it("endState with atMs but no pre-established period gives the state a period that only ends (#1349)", async () => {
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("NoPeriodState"),
    );

    const result: any = await s.runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000120000 },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    // The via-occurrence's facts + 4672, and setOccurrenceEnd's period
    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(5);

    // 4672 fact should still exist
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);

    // setOccurrenceEnd made a period (4872) that ends at atMs and has no begin
    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows).toHaveLength(1);
    const periodUid = Number(periodRows[0].rh_object_uid);
    const beginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1384",
      [periodUid],
    );
    expect(beginRows).toHaveLength(0);
    const endValues = await queryFacts(
      `rel_type_uid = 5025 AND lh_object_uid IN
         (SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2)`,
      [periodUid, TERMINATES_AT_REL],
    );
    expect(endValues.map((r) => r.rh_object_name)).toEqual(["1000000120000"]);
  });

  it("returned UID is the state, not the via-occurrence", async () => {
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("ReturnCheck"),
    );

    const result: any = await s.runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);

    // The via-occurrence is a different UID
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    expect(viaOccUid).not.toBe(stateUid);
  });
});
