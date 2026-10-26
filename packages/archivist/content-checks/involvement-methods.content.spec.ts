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
 * End-to-end tests for the involvement methods (#691):
 *   - addInvolvement, removeInvolvement (called on the occurrence)
 *   - addParticipant / removeParticipant (wrappers rewired at #691)
 *
 * #691 also mounted both on physical object (the "PO side"), but the stored
 * bodies treat `self` as the occurrence (5644's involver), so #1302 removed
 * those mounts and their two tests here.
 *
 * Verifies:
 *   1. An involvement fact written from the occurrence is found from the PO.
 *   2. Multiple involvement subtypes coexist on the same occurrence.
 *   3. Add then remove leaves no fact.
 *   4. Participant wrappers delegate correctly via invoke:.
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("Involvement methods — content check (#691)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const OCCURRENCE_UID = 193671;
  const PHYSICAL_OBJECT_UID = 730044;
  const HAS_PARTICIPANT_REL = 5644; // is performer in
  const HAS_INPUT_REL = 4785; // involvement as input
  const HAS_FOCAL_POINT_REL = 5584; // involvement as focal point

  let collectionUid: number;
  let occurrenceKindUid: number;
  let poKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_inv_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  /**
   * Seed a synthetic individual entity classified under a given kind.
   * Returns the new entity UID.
   */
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
    { kindUid: 193671, name: "addInvolvement" },
    { kindUid: 193671, name: "addParticipant" },
    { kindUid: 193671, name: "removeInvolvement" },
    { kindUid: 193671, name: "removeParticipant" },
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

    // Provision synthetic occurrence and physical-object kind
    // specializations. FactService maintains their lineage caches.
    ({ uid: occurrenceKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestOccurrenceKind"),
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
    ({ uid: poKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestPOKind"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    }));
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("one fact, seen from both ends", () => {
    it("Occurrence-side addInvolvement creates a fact visible from PO side", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Meeting"),
      );
      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Attendee"),
      );

      const result: any = await s.runtime.invoke(
        occUid,
        "addInvolvement",
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      // Verify the fact is: occUid → 5644 → poUid (regardless of which side invoked)
      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [occUid, HAS_PARTICIPANT_REL, poUid],
      );
      expect(rows).toHaveLength(1);

      // PO-side query — "what occurrences is this PO involved in?" — finds the same fact
      const poSideRows = await queryFacts(
        "rh_object_uid = $1 AND rel_type_uid = $2",
        [poUid, HAS_PARTICIPANT_REL],
      );
      expect(poSideRows).toHaveLength(1);
      expect(Number(poSideRows[0].fact_uid)).toBe(Number(rows[0].fact_uid));
    }, 15000);
  });

  describe("multiple involvement subtypes on one occurrence", () => {
    it("coexist — participant (5644), focal point (5584), input (4785) — each reachable by rel UID", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Procedure"),
      );
      const performerUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Performer"),
      );
      const focalPointUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("FocalPoint"),
      );
      const inputUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Input"),
      );

      const rels = [
        { rel: HAS_PARTICIPANT_REL, obj: performerUid },
        { rel: HAS_FOCAL_POINT_REL, obj: focalPointUid },
        { rel: HAS_INPUT_REL, obj: inputUid },
      ];

      for (const { rel, obj } of rels) {
        const result: any = await s.runtime.invoke(
          occUid,
          "addInvolvement",
          { objectUid: obj, involvementRelUid: rel },
          [collectionUid],
          collectionUid,
        );
        const raw = unwrap(result);
        expect(raw.createdFacts).toHaveLength(1);
      }

      // All three facts coexist on the same occurrence
      const allRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])",
        [occUid, [HAS_PARTICIPANT_REL, HAS_FOCAL_POINT_REL, HAS_INPUT_REL]],
      );
      expect(allRows).toHaveLength(3);

      // Each reachable individually
      for (const { rel, obj } of rels) {
        const row = await queryFacts(
          "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
          [occUid, rel, obj],
        );
        expect(row).toHaveLength(1);
      }
    }, 30000);
  });

  describe("add-remove roundtrip", () => {
    it("addInvolvement then removeInvolvement — fact is deprecated (gone from queries)", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Roundtrip"),
      );
      const poUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Target"),
      );

      // Add
      const addResult: any = await s.runtime.invoke(
        occUid,
        "addInvolvement",
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const addRaw = unwrap(addResult);
      expect(addRaw.createdFacts).toHaveLength(1);
      const addedFactUid = Number(addRaw.createdFacts[0]);

      // Fact exists before removal
      const before = await queryFacts("fact_uid = $1", [addedFactUid]);
      expect(before).toHaveLength(1);

      // Remove
      const rmResult: any = await s.runtime.invoke(
        occUid,
        "removeInvolvement",
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const rmRaw = unwrap(rmResult);
      expect(rmRaw.deletedFacts).toBeDefined();
      expect(rmRaw.deletedFacts.map(Number)).toContain(addedFactUid);

      // Fact is gone after removal
      const after = await queryFacts("fact_uid = $1", [addedFactUid]);
      expect(after).toHaveLength(0);
    }, 15000);
  });

  describe("rewired addParticipant / removeParticipant wrappers", () => {
    it("addParticipant(participantUid) dispatches via invoke: to addInvolvement with rel 5644", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Event"),
      );
      const participantUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Actor"),
      );

      const result: any = await s.runtime.invoke(
        occUid,
        "addParticipant",
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // Nested invoke facts should be merged into outer createdFacts
      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts("fact_uid = $1", [raw.createdFacts[0]]);
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].lh_object_uid)).toBe(occUid);
      expect(Number(rows[0].rel_type_uid)).toBe(HAS_PARTICIPANT_REL);
      expect(Number(rows[0].rh_object_uid)).toBe(participantUid);
    }, 15000);

    it("removeParticipant(participantUid) — NEW signature, no factUid — dispatches via invoke: to removeInvolvement", async () => {
      const occUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Event"),
      );
      const participantUid = await createIndividual(
        poKindUid,
        "physical object",
        uniqueName("Actor"),
      );

      // Seed the fact via addParticipant
      const addRes: any = await s.runtime.invoke(
        occUid,
        "addParticipant",
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const addedFactUid = Number(unwrap(addRes).createdFacts[0]);

      // Remove via the new participantUid-param signature
      const rmRes: any = await s.runtime.invoke(
        occUid,
        "removeParticipant",
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const rmRaw = unwrap(rmRes);
      expect(rmRaw.deletedFacts.map(Number)).toContain(addedFactUid);

      const after = await queryFacts("fact_uid = $1", [addedFactUid]);
      expect(after).toHaveLength(0);
    }, 15000);
  });
});
