import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
  pickCollection,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";
import { Uid, isUid } from "@relica/types";

describe("addPart compound method — content check (#735)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const OCCURRENCE_UID = "193671";
  const CLASSIFICATION_REL = "1225";
  const IS_PART_OF_REL = "1254";

  let collectionUid: Uid;
  let wholeKindUid: Uid;
  let partKindUid: Uid;

  const uniqueName = (prefix: string) =>
    `${prefix}_addPart_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const createIndividual = async (
    kindUid: Uid,
    kindName: string,
    name: string,
  ): Promise<Uid> => {
    const { uid } = await mintIndividual(s.factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  const REQUIRED_METHODS = [{ kindUid: "193671", name: "addPart" }];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the database checked`,
        );
      }
    }

    collectionUid = await pickCollection(pgPool);

    // "Whole" and "part" occurrence kinds (specializations of 193671).
    // FactService maintains their lineage caches.
    ({ uid: wholeKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestWholeOccKind"),
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
    ({ uid: partKindUid } = await mintKind(s.factService, {
      name: uniqueName("TestPartOccKind"),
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

  it("addPart creates sub-occurrence + wires 1254 to whole", async () => {
    const wholeUid = await createIndividual(
      wholeKindUid,
      "occurrence",
      uniqueName("Case"),
    );

    const result: any = await s.runtime.invoke(
      wholeUid,
      "addPart",
      { partKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    const partUid = raw.returnMap?.part;
    expect(partUid).toBeDefined();
    expect(isUid(partUid)).toBe(true);

    // returnMap includes compositionFact
    expect(raw.returnMap?.compositionFact).toBeDefined();
    expect(isUid(raw.returnMap?.compositionFact)).toBe(true);

    // Verify classification fact: part → 1225 → partKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [partUid, CLASSIFICATION_REL, partKindUid],
    );
    expect(classRows).toHaveLength(1);

    // Verify composition fact: part → 1254 → whole
    const partRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [partUid, IS_PART_OF_REL, wholeUid],
    );
    expect(partRows).toHaveLength(1);
  });

  it("returned UID is the sub-occurrence, classified under the given kind", async () => {
    const wholeUid = await createIndividual(
      wholeKindUid,
      "occurrence",
      uniqueName("Discovery"),
    );

    const result: any = await s.runtime.invoke(
      wholeUid,
      "addPart",
      { partKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const partUid = raw.returnMap?.part;
    expect(partUid).toBeDefined();

    // The returned UID should have a 1225 classification under partKindUid
    const rows = await queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
      partUid,
      CLASSIFICATION_REL,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].rh_object_uid).toBe(partKindUid);
  });
});
