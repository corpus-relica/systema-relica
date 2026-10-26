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
 * End-to-end tests for subjectTo compound method (#732).
 *
 * Verifies:
 *   1. Default involvement relation: creates occurrence + wires 5644 involvement
 *   2. Explicit involvementRelUid: uses provided relation instead of default
 *   3. Returned UID is the new occurrence, classified under the given kind
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("subjectTo compound method — content check (#732)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const OCCURRENCE_UID = 193671;
  const PHYSICAL_OBJECT_UID = 730044;
  const DEFAULT_INVOLVEMENT_REL_UID = 5644;
  const CLASSIFICATION_REL = 1225;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let poKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_subjectTo_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const REQUIRED_METHODS = [{ kindUid: 730044, name: "subjectTo" }];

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
    // specializations. FactService maintains their lineage caches so
    // dispatch walks reach the right registrations.
    ({ uid: occurrenceKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestOccKind"),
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

  it("subjectTo with default involvement relation creates occurrence + 5644 involvement", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Car"),
    );

    const result: any = await s.runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // The return should include occurrence and involvementFact
    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();
    expect(typeof occUid).toBe("number");

    expect(raw.returnMap?.involvementFact).toBeDefined();
    expect(typeof raw.returnMap?.involvementFact).toBe("number");

    // Verify classification fact: occurrence → 1225 → occurrenceKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(classRows).toHaveLength(1);

    // Verify involvement fact: occurrence → 5644 → poUid
    const invRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, DEFAULT_INVOLVEMENT_REL_UID, poUid],
    );
    expect(invRows).toHaveLength(1);
  });

  it("subjectTo with explicit involvementRelUid uses provided relation", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Person"),
    );
    const customInvolvementRelUid = 4785; // involvement as input — any real involvement subtype

    const result: any = await s.runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid, involvementRelUid: customInvolvementRelUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();

    // Verify involvement uses the custom relation, NOT the default 5644
    const customRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, customInvolvementRelUid, poUid],
    );
    expect(customRows).toHaveLength(1);

    // Verify no default-involvement fact was created
    const defaultRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, DEFAULT_INVOLVEMENT_REL_UID, poUid],
    );
    expect(defaultRows).toHaveLength(0);
  });

  it("returned UID is the occurrence, classified under the given kind", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Truck"),
    );

    const result: any = await s.runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();

    // The returned UID should have a 1225 classification under occurrenceKindUid
    const rows = await queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
      occUid,
      CLASSIFICATION_REL,
    ]);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].rh_object_uid)).toBe(occurrenceKindUid);
  });
});
