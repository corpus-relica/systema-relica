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
 * removeAspect lifecycles — content check.
 *
 * Create an aspect with addQualifiedAspect / addQuantitativeAspect, then
 * remove it with removeAspect(aspectUid) on its owner (#1315): the aspect
 * and its facts go; a quality is shared vocabulary and stays; a number
 * nothing else uses goes with it.
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content. A number two
 * aspects share, and an aspect of something else, are checked in
 * remove-exact-relation.content.spec.ts.
 */
describe("removeAspect — content check", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let ownerUid: number;

  const PHYSICAL_OBJECT_UID = 730044;

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT_UID, name: "addQualifiedAspect" },
    { kindUid: PHYSICAL_OBJECT_UID, name: "addQuantitativeAspect" },
    { kindUid: PHYSICAL_OBJECT_UID, name: "removeAspect" },
  ];

  // An aspect kind and one of its qualities, from an aspect dev already has.
  let aspectKindUid: number;
  let qualificationUid: number;

  // A number no other aspect on the clone has, so it is new. A number is one
  // entity per written value: its UID is "#" and the text (#28, MDR-003).
  const uniqueNumber = () =>
    `${Math.floor(Math.random() * 1e6)}.${Math.floor(Math.random() * 90) + 10}`;

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> =>
    (await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params)).rows;

  const queryFactsByEntity = (entityUid: number | string): Promise<any[]> =>
    queryFacts("lh_object_uid = $1 OR rh_object_uid = $1", [entityUid]);

  const invoke = async (
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      ownerUid,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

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

    const aspectRows = await pgPool.query(
      `SELECT f2.rh_object_uid AS aspect_kind_uid, f3.rh_object_uid AS qualification_uid
         FROM facts f1
         JOIN facts f2 ON f2.lh_object_uid = f1.rh_object_uid AND f2.rel_type_uid = 1225
         JOIN facts f3 ON f3.lh_object_uid = f1.rh_object_uid AND f3.rel_type_uid = 5020
        WHERE f1.rel_type_uid = 1727
        ORDER BY f1.fact_uid
        LIMIT 1`,
    );
    if (aspectRows.rows.length === 0) {
      throw new Error(
        "Content check: no qualified aspect in the dev snapshot to take an aspect kind and quality from",
      );
    }
    aspectKindUid = Number(aspectRows.rows[0].aspect_kind_uid);
    qualificationUid = Number(aspectRows.rows[0].qualification_uid);

    const { uid: gadget } = await mintKind(s.factService, {
      name: uniqueName("Gadget"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    ({ uid: ownerUid } = await mintIndividual(s.factService, {
      name: uniqueName("gadget"),
      kindUid: gadget,
      collectionUid,
    }));
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("qualified aspect lifecycle", () => {
    it("should create and then fully remove a qualified aspect", async () => {
      // Step 1: Create the qualified aspect via addQualifiedAspect
      const addResult = await invoke("addQualifiedAspect", {
        aspectKindUid,
        qualificationUid,
      });

      // classification + qualification + relation
      expect(addResult.createdFacts).toHaveLength(3);
      const addedFactUids = addResult.createdFacts;

      // The aspect is the LH of the classification fact (rel 1225)
      const classificationFact = await queryFacts("fact_uid = $1", [
        addedFactUids[0],
      ]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);

      // The 1727 relation fact is the last one created
      const relationFactUid = addedFactUids[2];

      expect(
        (await queryFactsByEntity(aspectUid)).length,
      ).toBeGreaterThanOrEqual(3);

      // Step 2: Remove the aspect via removeAspect, on its owner
      const removeResult = await invoke("removeAspect", { aspectUid });

      expect(removeResult.deletedFacts).toContain(relationFactUid);

      // Step 3: Every fact involving the aspect entity is gone
      expect(await queryFactsByEntity(aspectUid)).toHaveLength(0);

      // The quality is shared vocabulary: it stays
      expect(await queryFactsByEntity(qualificationUid)).not.toHaveLength(0);
    }, 20000);
  });

  describe("quantitative aspect lifecycle", () => {
    it("should create and then fully remove a quantitative aspect including value entity", async () => {
      // Step 1: Create the quantitative aspect via addQuantitativeAspect
      const addResult = await invoke("addQuantitativeAspect", {
        aspectKindUid,
        valueStr: uniqueNumber(),
      });

      // classification + value-classification + scale-value + relation
      expect(addResult.createdFacts).toHaveLength(4);
      const addedFactUids = addResult.createdFacts;

      // The aspect is the LH of the first fact, the value of the second
      const classificationFact = await queryFacts("fact_uid = $1", [
        addedFactUids[0],
      ]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);
      const valueClassFact = await queryFacts("fact_uid = $1", [
        addedFactUids[1],
      ]);
      // Never Number() a number's UID: it is "#…", so NaN.
      const valueUid = String(valueClassFact[0].lh_object_uid);
      expect(valueUid).toMatch(/^#/);

      // The 1727 relation fact is the last one created
      const relationFactUid = addedFactUids[3];

      expect(
        (await queryFactsByEntity(aspectUid)).length,
      ).toBeGreaterThanOrEqual(3);
      expect(
        (await queryFactsByEntity(valueUid)).length,
      ).toBeGreaterThanOrEqual(1);

      // Step 2: Remove the aspect via removeAspect, on its owner
      const removeResult = await invoke("removeAspect", { aspectUid });

      expect(removeResult.deletedFacts).toContain(relationFactUid);

      // Step 3: Every fact involving the aspect entity is gone
      expect(await queryFactsByEntity(aspectUid)).toHaveLength(0);

      // Step 4: Nothing else used the number, so it is gone too
      expect(await queryFactsByEntity(valueUid)).toHaveLength(0);
    }, 20000);
  });
});
