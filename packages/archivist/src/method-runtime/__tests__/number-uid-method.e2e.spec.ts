import Redis from "ioredis";
import { Pool } from "pg";
import { Uid } from "@relica/types";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
  mintIndividual,
  pickCollection,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #30: a method carries a number by its `#` UID from its text to a stored
 * fact. The whole path is text: the binding functions compute the UID and
 * the kind (`numberOf`, `numberKindOf`), a GEL query looks the number up by
 * that UID (`#987654E-1 > =1726 > *`), the fact step writes it, and a real
 * invoke passes Submit's check before it commits.
 *
 * Fixture (#1056): fx_noteNumber on a fixture kind under physical object.
 * It writes the number's own 1726 only when the caller sees none, and
 * answers the number.
 */
describe("a method writes a number by its # UID — platform E2E (#30)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: Uid;
  let target: Uid;

  const PHYSICAL_OBJECT_UID = "730044";
  // #22: numbers no library holds (Gellish 2020 has 3.4, 3.40 and -7.5), so
  // each test writes its own.
  const ONE_DECIMAL = "928233";
  const TWO_DECIMALS = "928234";
  const token = `nu${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  const note = (valueStr: unknown) =>
    s.runtime
      .invoke(
        target,
        "fx_noteNumber",
        { valueStr },
        [collectionUid],
        collectionUid,
        collectionUid,
      )
      .then((result: any) => result.raw ?? result);

  const kindFactsOf = async (number: Uid) =>
    (
      await pgPool.query(
        `SELECT lh_object_uid, lh_object_name, rh_object_uid, collection_uid
           FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1726'`,
        [number],
      )
    ).rows;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = await pickCollection(pgPool);

    const kind = await mintFixtureKind(s.factService, {
      name: `fx_${token}_Thing`,
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    target = (
      await mintIndividual(s.factService, {
        name: `fx_${token}_thing`,
        kindUid: kind,
        kindName: `fx_${token}_Thing`,
        collectionUid,
      })
    ).uid;

    await defineFixtureMethod(s.author, {
      name: "fx_noteNumber",
      kindUid: kind,
      params: [{ name: "valueStr", type: "string", required: true }],
      dsl: [
        "let $number = numberOf($valueStr)",
        "let $numberKind = numberKindOf($valueStr)",
        "let $known = query: $number > =1726 > *",
        "if: $known not_exists",
        "  $number > 1726 > $numberKind",
        "return $number",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("writes 98765.4 as #987654E-1, a value of the one-decimal kind, past Submit's check", async () => {
    const result = await note("98765.4");

    expect(result.returnMap).toEqual({ number: "#987654E-1" });
    expect(result.createdFacts).toHaveLength(1);
    expect(await kindFactsOf("#987654E-1")).toEqual([
      {
        lh_object_uid: "#987654E-1",
        lh_object_name: "98765.4",
        rh_object_uid: ONE_DECIMAL,
        collection_uid: collectionUid,
      },
    ]);
    // The caches took it as written.
    expect((await s.cacheService.lineageOf("#987654E-1")).slice(0, 2)).toEqual([
      "#987654E-1",
      ONE_DECIMAL,
    ]);
  }, 30000);

  it("finds the number by its # UID in a GEL query: a second call writes nothing", async () => {
    const result = await note("98765.4");

    expect(result.returnMap).toEqual({ number: "#987654E-1" });
    expect(result.createdFacts).toEqual([]);
    expect(await kindFactsOf("#987654E-1")).toHaveLength(1);
  }, 30000);

  it("98765.40 is another number: #9876540E-2, of the two-decimal kind", async () => {
    const result = await note("98765.40");

    expect(result.returnMap).toEqual({ number: "#9876540E-2" });
    expect(
      (await kindFactsOf("#9876540E-2")).map((f) => f.rh_object_uid),
    ).toEqual([TWO_DECIMALS]);
    expect(await kindFactsOf("#987654E-1")).toHaveLength(1);
  }, 30000);

  it("a dry run reports the number it would write and Submit's verdict on it", async () => {
    const dry: any = await s.runtime.dryRunInvoke(
      target,
      "fx_noteNumber",
      { valueStr: "-98765.5" },
      [collectionUid],
      collectionUid,
      collectionUid,
    );

    expect(
      dry.wouldCreate.map((f: any) => [
        f.lh_object_uid,
        f.lh_object_name,
        f.rel_type_uid,
        f.rh_object_uid,
      ]),
    ).toEqual([["#-987655E-1", "-98765.5", "1726", ONE_DECIMAL]]);
    expect(dry.validation).toMatchObject({ valid: true, checked: 1 });
    expect(await kindFactsOf("#-987655E-1")).toEqual([]);
  }, 30000);

  it.each([["3,4"], ["007"], [".5"], ["1e6"]])(
    "refuses %p, which isn't a number as written, and writes nothing",
    async (valueStr) => {
      const before = (await pgPool.query(`SELECT count(*)::int n FROM facts`))
        .rows[0].n;
      await expect(note(valueStr)).rejects.toThrow();
      expect(
        (await pgPool.query(`SELECT count(*)::int n FROM facts`)).rows[0].n,
      ).toBe(before);
    },
    30000,
  );
});
