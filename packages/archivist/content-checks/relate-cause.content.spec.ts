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
 * End-to-end tests for causal write methods (#693):
 *   - relateCause (on State; reached from Occurrence via supertype walk)
 *   - unrelateCause (on State; inverse of relateCause)
 *
 * Verifies:
 *   1. `relateCause` creates a single 1922 fact when invoked on a state
 *      entity, stored cause first (`cause > 1922 > effect`: 1922's role 1 is
 *      the cause)
 *   2. `relateCause` dispatch works for occurrence entities (supertype walk —
 *      Occurrence (193671) is a subtype of State (790123))
 *   3. `unrelateCause` deprecates the 1922 fact by UID
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("Causal write methods — content check (#693)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const HAS_AS_CAUSE_REL = 1922;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_cause_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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
    { kindUid: 790123, name: "relateCause" },
    { kindUid: 790123, name: "unrelateCause" },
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

    // Provision synthetic state and occurrence kinds. FactService maintains
    // their lineage caches — for Scenario B (occurrence-as-effect) that is
    // the load-bearing plumbing proving `relateCause` on State is reachable
    // from an occurrence entity (the lineage walk must include State 790123).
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

  describe("relateCause — state as effect", () => {
    it("creates exactly one 1922 fact with $cause lh and $effect rh", async () => {
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Overheating"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("CoolantFailure"),
      );

      const result: any = await s.runtime.invoke(
        stateUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [causeUid, HAS_AS_CAUSE_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("relateCause — occurrence as effect (supertype dispatch)", () => {
    it("dispatch reaches State-registered method from an occurrence entity and creates the 1922 fact", async () => {
      const effectUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("SystemShutdown"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("PowerSurge"),
      );

      const result: any = await s.runtime.invoke(
        effectUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // If dispatch didn't walk up to State, the invoke would throw
      // (method not found for Occurrence) — getting here is itself evidence.
      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [causeUid, HAS_AS_CAUSE_REL, effectUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("unrelateCause — deprecates the fact", () => {
    it("removes the 1922 fact between the state and the given cause", async () => {
      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Degraded"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Overload"),
      );

      const createResult: any = await s.runtime.invoke(
        stateUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const createRaw = unwrap(createResult);
      const factUid = Number(createRaw.createdFacts[0]);

      const beforeRows = await queryFacts("fact_uid = $1", [factUid]);
      expect(beforeRows).toHaveLength(1);

      const unrelateResult: any = await s.runtime.invoke(
        stateUid,
        "unrelateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const unrelateRaw = unwrap(unrelateResult);
      expect(unrelateRaw.deletedFacts.map(Number)).toContain(factUid);

      const afterRows = await queryFacts("fact_uid = $1", [factUid]);
      expect(afterRows).toHaveLength(0);
    }, 15000);
  });
});
