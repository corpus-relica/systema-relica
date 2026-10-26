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

describe("Directional causal write methods — content check (#736)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const IS_CAUSE_OF_END_OF_REL = 4672;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_causalDir_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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
    { kindUid: 193671, name: "causeBeginOf" },
    { kindUid: 193671, name: "causeEndOf" },
    { kindUid: 790123, name: "causedByBegin" },
    { kindUid: 790123, name: "causedByEnd" },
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

    // State kind (⊂ 790123) and occurrence kind (⊂ 193671).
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

  describe("causeBeginOf — occurrence vantage", () => {
    it("creates a 4671 fact with occurrence on LH, state on RH", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Treatment"),
      );
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Recovery"),
      );

      const result: any = await s.runtime.invoke(
        occUid,
        "causeBeginOf",
        { stateUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [occUid, IS_CAUSE_OF_BEGIN_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("causeEndOf — occurrence vantage", () => {
    it("creates a 4672 fact with occurrence on LH, state on RH", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Collision"),
      );
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("PreCollision"),
      );

      const result: any = await s.runtime.invoke(
        occUid,
        "causeEndOf",
        { stateUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [occUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("causedByBegin — state vantage (inverse)", () => {
    it("creates a 4671 fact with occurrence param on LH, state self on RH", async () => {
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("PostTreatment"),
      );
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Surgery"),
      );

      const result: any = await s.runtime.invoke(
        stateUid,
        "causedByBegin",
        { occurrenceUid: occUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      // Fact direction: occurrence on LH, state on RH (same as causeBeginOf)
      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [occUid, IS_CAUSE_OF_BEGIN_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("causedByEnd — state vantage (inverse)", () => {
    it("creates a 4672 fact with occurrence param on LH, state self on RH", async () => {
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Terminated"),
      );
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Shutdown"),
      );

      const result: any = await s.runtime.invoke(
        stateUid,
        "causedByEnd",
        { occurrenceUid: occUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      // Fact direction: occurrence on LH, state on RH (same as causeEndOf)
      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [occUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });
});
