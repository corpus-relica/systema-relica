import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * createKind and create — content check.
 *
 * createKind writes `new > 1146 > supertype`, with the definition split as
 * the library does (#1267); create writes `new > 1225 > kind` for a physical
 * object kind (#1338). Both are the kind's methods (1727 on 730044), so they
 * are called on physical object, the way a caller does.
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content. Until #1081
 * this ran the interpreter directly with a validator that approved every
 * role; it now goes through the runtime, so the writes pass Submit's check.
 */
describe("Entity creation methods — content check", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT_UID, name: "createKind" },
    { kindUid: PHYSICAL_OBJECT_UID, name: "create" },
  ];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> =>
    (await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params)).rows;

  const invoke = async (
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      PHYSICAL_OBJECT_UID,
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
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("createKind", () => {
    it("should create a specialization fact (1146) in PostgreSQL", async () => {
      const kindName = uniqueName("TestKind");

      const result = await invoke("createKind", {
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
      });

      expect(result.createdFacts).toHaveLength(1);
      const facts = await queryFacts("fact_uid = $1", [result.createdFacts[0]]);
      expect(facts).toHaveLength(1);

      const fact = facts[0];
      expect(Number(fact.rel_type_uid)).toBe(1146);
      expect(fact.lh_object_name).toBe(kindName);
      expect(Number(fact.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);
    }, 20000);

    it("should persist the definition split as the library does (#1267)", async () => {
      const description = "that is used for E2E definition metadata testing";

      const result = await invoke("createKind", {
        name: uniqueName("DescribedKind"),
        supertypeUid: PHYSICAL_OBJECT_UID,
        description,
      });

      const facts = await queryFacts("fact_uid = $1", [result.createdFacts[0]]);
      expect(facts).toHaveLength(1);
      expect(facts[0].partial_definition).toBe(description);
      expect(facts[0].full_definition).toBe(
        `is a physical object ${description}`,
      );
    }, 20000);

    it("should update the descendants cache for the supertype", async () => {
      const result = await invoke("createKind", {
        name: uniqueName("CacheTestKind"),
        supertypeUid: PHYSICAL_OBJECT_UID,
      });
      const newKindUid = Number(result.returnMap.newKind);

      const descendants =
        await s.cacheService.allDescendantsOf(PHYSICAL_OBJECT_UID);
      expect(descendants.map(Number)).toContain(newKindUid);
    }, 20000);
  });

  describe("create", () => {
    it("should create a classification fact (1225) in PostgreSQL", async () => {
      const entityName = uniqueName("TestIndividual");

      const result = await invoke("create", {
        name: entityName,
        kindUid: PHYSICAL_OBJECT_UID,
      });

      expect(result.createdFacts).toHaveLength(1);
      const facts = await queryFacts("fact_uid = $1", [result.createdFacts[0]]);
      expect(facts).toHaveLength(1);

      const fact = facts[0];
      expect(Number(fact.rel_type_uid)).toBe(1225);
      expect(fact.lh_object_name).toBe(entityName);
      expect(Number(fact.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);

      // #1008 omission contract: no description → both definition columns
      // carry no content (the insert path stores '' for unset text columns)
      expect(fact.partial_definition || null).toBeNull();
      expect(fact.full_definition || null).toBeNull();
    }, 20000);

    it("should persist partial_definition and full_definition when description is provided", async () => {
      const description = "An individual for E2E definition metadata testing";

      const result = await invoke("create", {
        name: uniqueName("DescribedIndividual"),
        kindUid: PHYSICAL_OBJECT_UID,
        description,
      });

      const facts = await queryFacts("fact_uid = $1", [result.createdFacts[0]]);
      expect(facts).toHaveLength(1);
      expect(Number(facts[0].rel_type_uid)).toBe(1225);
      expect(facts[0].partial_definition).toBe(description);
      expect(facts[0].full_definition).toBe(description);
    }, 20000);
  });
});
