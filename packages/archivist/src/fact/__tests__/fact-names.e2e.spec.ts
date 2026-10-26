import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform (#1109): every fact Archivist writes carries its names, and its
 * relation is named by the forms' reading phrase, not its formal name:
 * method fact steps, method definitions and plain submits alike.
 */
describe("fact names at write time — platform E2E (#1109)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let kindUid: number;
  let methodUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const CLASSIFICATION = 1225;
  const KIND_NAME = "fx_named_kind";
  const METHOD = "fx_makeOne";

  // A new individual of the kind the method is on.
  const DSL = [
    "let $self = $entityUid.$entityName",
    "let $thing = new($thingName)",
    `$thing > ${CLASSIFICATION} > $self`,
  ].join("\n");

  /** The relation's first forward phrase and its formal name, from the clone. */
  const wordingOf = async (relation: number) => {
    const [phrase] = (
      await pgPool.query(
        `SELECT lh_object_name, collection_uid FROM facts
          WHERE rel_type_uid = 1981 AND lh_object_uid = $1 AND rh_object_uid = $1
          ORDER BY fact_uid LIMIT 1`,
        [relation],
      )
    ).rows;
    const [formal] = (
      await pgPool.query(
        `SELECT lh_object_name FROM facts
          WHERE rel_type_uid = 1146 AND lh_object_uid = $1
          ORDER BY fact_uid LIMIT 1`,
        [relation],
      )
    ).rows;
    return {
      phrase: phrase?.lh_object_name,
      phraseCollection: Number(phrase?.collection_uid),
      formal: formal?.lh_object_name,
    };
  };

  const factRow = async (factUid: number) =>
    (await pgPool.query(`SELECT * FROM facts WHERE fact_uid = $1`, [factUid]))
      .rows[0];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    kindUid = await mintFixtureKind(s.factService, {
      name: KIND_NAME,
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    methodUid = await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid,
      params: [{ name: "thingName", type: "string", required: true }],
      dsl: DSL,
      isStatic: true,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("names a method step's relation by its phrase, and both things", async () => {
    const { phrase, phraseCollection, formal } =
      await wordingOf(CLASSIFICATION);
    expect(phrase).toBeTruthy();
    expect(phrase).not.toBe(formal);

    const resolved: any = await s.runtime.invoke(
      kindUid,
      METHOD,
      { thingName: "fx teapot" },
      // The invoker sees the library, where the phrase is.
      [collectionUid, phraseCollection],
      collectionUid,
      collectionUid,
    );
    const [created] = (resolved.raw ?? resolved).createdFacts;
    expect(await factRow(Number(created))).toMatchObject({
      lh_object_name: "fx teapot",
      rel_type_name: phrase,
      rh_object_name: KIND_NAME,
    });
  }, 20000);

  it("names a method definition's classification and wiring", async () => {
    const rows = (
      await pgPool.query(
        `SELECT * FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
        [methodUid],
      )
    ).rows;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.lh_object_name).not.toBe("");
      expect(row.rel_type_name).not.toBe("");
      expect(row.rh_object_name).not.toBe("");
    }
    const wiring = rows.find((r) => Number(r.rh_object_uid) === methodUid);
    expect(wiring.lh_object_name).toBe(KIND_NAME);
    expect(wiring.rel_type_name).not.toBe((await wordingOf(1727)).formal);
  });

  it("turns a sent formal name into the phrase, and keeps a sent phrase", async () => {
    const { phrase, formal } = await wordingOf(CLASSIFICATION);
    const [inverse] = (
      await pgPool.query(
        `SELECT lh_object_name FROM facts
          WHERE rel_type_uid = 1986 AND lh_object_uid = $1 AND rh_object_uid = $1
          ORDER BY fact_uid LIMIT 1`,
        [CLASSIFICATION],
      )
    ).rows;
    const draft = (relName: string, name: string, temp: number) => ({
      lh_object_uid: temp,
      lh_object_name: name,
      rel_type_uid: CLASSIFICATION,
      rel_type_name: relName,
      rh_object_uid: kindUid,
      rh_object_name: "",
      collection_uid: collectionUid,
    });
    const sent = [draft(formal, "fx cup", 1), draft("", "fx mug", 2)];
    if (inverse) sent.push(draft(inverse.lh_object_name, "fx jug", 3));

    const { facts } = await s.factService.submitBinaryFacts(sent, null);

    expect(facts.map((f: any) => f.rel_type_name)).toEqual([
      phrase,
      phrase,
      ...(inverse ? [inverse.lh_object_name] : []),
    ]);
    for (const f of facts) expect(f.rh_object_name).toBe(KIND_NAME);
  }, 20000);
});
