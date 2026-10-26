import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis, insertFacts, mintKind } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Document versions — recordInformation, newVersion and the version readers
 * (#863, #1186)
 *
 * A piece of information is a value of an information kind (`x > 1726 >
 * document`, #1121), and a method runs on it as on an individual of that
 * kind (#1186). Versions follow Gellish Part 4 §7.1.3: each version is its
 * own piece of information, `next > 1393 "is a next version of" > previous`,
 * with no "work" holding them; versions may branch.
 *
 *   recordInformation(name, text?)  1727 on 970002, called on the kind: a new
 *     value every time, the text as its definition (library split)
 *   newVersion(name, text?)         2069 on 970002: a new value of self's
 *     kind, new > 1393 > self
 *   getVersions()                   the tree, oldest first (native)
 *   getCurrentVersions()            its branch ends (native)
 *
 * Each version carries its own status aspect (addQualifiedAspect, reached
 * through the 730067 mount: information ⊂ aspect ⊂ individual object).
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const INFORMATION_UID = 970002;
const INDIVIDUAL_OBJECT_UID = 730067; // the aspect methods' mount information reaches
const ASPECT_ROOT_UID = 790229;
const DOCUMENT_UID = 490211;

const SUCCESSION_REL = 1393; // newer > 1393 > older
const CLASSIFICATION_REL = 1225;
const QUALIFICATION_REL = 5020; // is qualified as
const QUALIFICATION_OF_REL = 1726; // is a qualification of

const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> = [
  { kindUid: INFORMATION_UID, name: "recordInformation" },
  { kindUid: INFORMATION_UID, name: "newVersion" },
  { kindUid: INFORMATION_UID, name: "getVersions" },
  { kindUid: INFORMATION_UID, name: "getCurrentVersions" },
  { kindUid: INDIVIDUAL_OBJECT_UID, name: "addQualifiedAspect" },
  { kindUid: ASPECT_ROOT_UID, name: "getQualification" },
];

describe("Document versions — content check (#863, #1186)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  // Fixture: a review-status aspect kind and two of its values.
  let reviewStatusKindUid: number;
  let inProgressUid: number;
  let underReviewUid: number;

  // The versions (shared across the ordered tests): v2 and v3 are both next
  // versions of v1; v4 is a next version of v2.
  let v1: number;
  let v2: number;
  let v3: number;
  let v4: number;
  let v1Status: number;
  let v2Status: number;

  const suffix = `env1186_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const named = (prefix: string) => `${prefix}_${suffix}`;

  const factsWhere = async (where: string, params: any[]): Promise<any[]> =>
    (await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params)).rows;

  const invokeOn = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: any = await s.runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return result?.raw ?? result;
  };

  const uidsOf = (values: unknown): number[] =>
    (Array.isArray(values) ? values : [values]).map(Number);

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

    const kind = async (name: string, parentUid: number) =>
      (
        await mintKind(s.factService, {
          name: named(name),
          parentUid,
          collectionUid,
        })
      ).uid;
    reviewStatusKindUid = await kind("review status", ASPECT_ROOT_UID);
    const valueOfReviewStatus = async (name: string) => {
      const [row] = await insertFacts(s.factService, [
        {
          lh_object_uid: 1,
          lh_object_name: named(name),
          rel_type_uid: QUALIFICATION_OF_REL,
          rel_type_name: "is a qualification of",
          rh_object_uid: reviewStatusKindUid,
          rh_object_name: named("review status"),
          collection_uid: collectionUid,
        },
      ]);
      return Number(row.lh_object_uid);
    };
    inProgressUid = await valueOfReviewStatus("in progress");
    underReviewUid = await valueOfReviewStatus("under review");
  }, 60000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("recordInformation makes a value of the kind it is called on, the text its definition", async () => {
    const raw = await invokeOn(DOCUMENT_UID, "recordInformation", {
      name: named("The proposal"),
      text: "that proposes a plan",
    });
    v1 = Number(raw.returnMap?.information);
    expect(v1).toBeGreaterThan(0);

    const defining = await factsWhere(
      "lh_object_uid = $1 AND rel_type_uid IN (1225, 1726)",
      [v1],
    );
    expect(defining).toEqual([
      expect.objectContaining({
        rel_type_uid: String(QUALIFICATION_OF_REL),
        rh_object_uid: String(DOCUMENT_UID),
        partial_definition: "that proposes a plan",
        full_definition: "is a document that proposes a plan",
      }),
    ]);
  }, 30000);

  it("recordInformation never reuses a piece of information by its name", async () => {
    const again = await invokeOn(DOCUMENT_UID, "recordInformation", {
      name: named("The proposal"),
    });
    const other = Number(again.returnMap?.information);
    expect(other).toBeGreaterThan(0);
    expect(other).not.toBe(v1);
  }, 30000);

  it("addQualifiedAspect gives a piece of information stored as a value its status", async () => {
    const raw = await invokeOn(v1, "addQualifiedAspect", {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: inProgressUid,
    });
    v1Status = Number(raw.returnMap?.aspect);
    expect(v1Status).toBeGreaterThan(0);
    expect(
      await factsWhere(
        "lh_object_uid = $1 AND rel_type_uid = 1727 AND rh_object_uid = $2",
        [v1, v1Status],
      ),
    ).toHaveLength(1);
  }, 30000);

  it("newVersion makes a next version of the same kind: v2 > 1393 > v1", async () => {
    const raw = await invokeOn(v1, "newVersion", {
      name: named("The proposal v2"),
      text: "that proposes a better plan",
    });
    v2 = Number(raw.returnMap?.version);
    expect(v2).toBeGreaterThan(0);
    // version is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe("version");

    expect(
      await factsWhere("lh_object_uid = $1 AND rel_type_uid = $2", [
        v2,
        CLASSIFICATION_REL,
      ]),
    ).toHaveLength(0);
    const [qualification] = await factsWhere(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [v2, QUALIFICATION_OF_REL],
    );
    expect(Number(qualification.rh_object_uid)).toBe(DOCUMENT_UID);
    expect(qualification.full_definition).toBe(
      "is a document that proposes a better plan",
    );

    const succession = await factsWhere(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [v2, SUCCESSION_REL, v1],
    );
    expect(succession).toHaveLength(1);
    expect(Number(raw.returnMap.succession)).toBe(
      Number(succession[0].fact_uid),
    );
  }, 30000);

  it("newVersion on a version that already has one starts a branch", async () => {
    const raw = await invokeOn(v1, "newVersion", {
      name: named("The proposal v2-alt"),
    });
    v3 = Number(raw.returnMap?.version);
    expect(v3).toBeGreaterThan(0);
    expect(
      await factsWhere(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [v3, SUCCESSION_REL, v1],
      ),
    ).toHaveLength(1);
  }, 30000);

  it("getVersions answers the whole tree from any version, oldest first", async () => {
    for (const from of [v1, v2, v3]) {
      const raw = await invokeOn(from, "getVersions");
      expect(uidsOf(raw.returnMap?.versions)).toEqual([v1, v2, v3]);
    }
  }, 30000);

  it("getCurrentVersions answers every branch end", async () => {
    const raw = await invokeOn(v1, "getCurrentVersions");
    expect(uidsOf(raw.returnMap?.current)).toEqual([v2, v3]);

    const next = await invokeOn(v2, "newVersion", {
      name: named("The proposal v3"),
    });
    v4 = Number(next.returnMap?.version);
    const after = await invokeOn(v3, "getCurrentVersions");
    expect(uidsOf(after.returnMap?.current)).toEqual([v3, v4]);
  }, 30000);

  it("each version keeps its own status", async () => {
    const raw = await invokeOn(v2, "addQualifiedAspect", {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: underReviewUid,
    });
    v2Status = Number(raw.returnMap?.aspect);

    const s1 = await invokeOn(v1Status, "getQualification");
    expect(Number(s1.returnMap?.qualification)).toBe(inProgressUid);
    const s2 = await invokeOn(v2Status, "getQualification");
    expect(Number(s2.returnMap?.qualification)).toBe(underReviewUid);
    expect(
      await factsWhere("rel_type_uid = $1 AND rh_object_uid = $2", [
        QUALIFICATION_REL,
        underReviewUid,
      ]),
    ).toHaveLength(1);
  }, 30000);
});
