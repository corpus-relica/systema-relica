import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: a piece of information stored as a value (`x > 1726 > kind`,
 * #1121) dispatches like an individual of its information kind (#1186); a
 * value of any other kind (a colour, a unit) takes no methods.
 *
 * Fixture: fx_memo ⊂ information, carrying `fx_alias` (instance, writes a
 * synonym of the thing it is called on and returns it); fx_hue ⊂ aspect.
 */
describe("methods on information values — platform E2E (#1186)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let memoKind: number;
  let hueKind: number;

  const INFORMATION = 970002;
  const ASPECT = 790229;
  const METHOD = "fx_alias";

  const ALIAS_DSL = [
    "let $self = $entityUid.$entityName",
    "$self > 1981 > $self [lhName=$alias]",
    "return $self",
  ].join("\n");

  /** A new value of each kind, in that order (lowest fact UID first). */
  const valueOf = async (name: string, ...kinds: number[]) => {
    const rows = await insertFacts(
      s.factService,
      kinds.map((kind) => ({
        lh_object_uid: 1,
        lh_object_name: name,
        rel_type_uid: 1726,
        rel_type_name: "is a qualification of",
        rh_object_uid: kind,
        rh_object_name: "",
        collection_uid: collectionUid,
      })),
    );
    return Number(rows[0].lh_object_uid);
  };

  const invoke = (uid: number, alias: string) =>
    s.runtime.invoke(
      uid,
      METHOD,
      { alias },
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const synonymsOf = async (uid: number): Promise<string[]> =>
    (
      await pgPool.query(
        `SELECT lh_object_name FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1981 AND rh_object_uid = $1`,
        [uid],
      )
    ).rows.map((r) => r.lh_object_name);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    memoKind = await mintFixtureKind(s.factService, {
      name: "fx_memo",
      parentUid: INFORMATION,
      collectionUid,
    });
    hueKind = await mintFixtureKind(s.factService, {
      name: "fx_hue",
      parentUid: ASPECT,
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid: memoKind,
      params: [{ name: "alias", type: "string", required: true }],
      dsl: ALIAS_DSL,
      returns: [{ key: "self" }],
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("a value of an information kind runs its kind's individual methods", async () => {
    const memo = await valueOf("fx memo one", memoKind);

    const resolved: any = await invoke(memo, "fx first memo");

    expect(Number(resolved.raw.returnMap.self)).toBe(memo);
    expect(await synonymsOf(memo)).toEqual(["fx first memo"]);
    const menu = await s.runtime.listMethods(memo, [collectionUid]);
    expect(menu).toContainEqual(
      expect.objectContaining({ name: METHOD, definedOn: memoKind }),
    );
  }, 20000);

  it("a dry run on it writes nothing and shows what it would", async () => {
    const memo = await valueOf("fx memo two", memoKind);

    const dry = await s.runtime.dryRunInvoke(
      memo,
      METHOD,
      { alias: "fx second memo" },
      [collectionUid],
      collectionUid,
      collectionUid,
    );

    expect(dry.wouldCreate).toEqual([
      expect.objectContaining({
        lh_object_uid: memo,
        rel_type_uid: 1981,
        lh_object_name: "fx second memo",
      }),
    ]);
    expect(dry.validation.valid).toBe(true);
    expect(await synonymsOf(memo)).toEqual([]);
  }, 20000);

  it("a value of another kind as well dispatches by its information kind", async () => {
    const memo = await valueOf("fx tinted memo", hueKind, memoKind);

    await invoke(memo, "fx tinted");

    expect(await synonymsOf(memo)).toEqual(["fx tinted"]);
  }, 20000);

  it("a value of any other kind takes no methods, and is told what it is a value of", async () => {
    const teal = await valueOf("fx teal", hueKind);
    const refusal = `Entity "fx teal" (${teal}) is a value of "fx_hue" (${hueKind}), so it takes no methods: of the values, only pieces of information do`;

    await expect(invoke(teal, "fx sea green")).rejects.toThrow(refusal);
    await expect(s.runtime.listMethods(teal, [collectionUid])).rejects.toThrow(
      refusal,
    );
    await expect(
      s.runtime.dryRunInvoke(
        teal,
        METHOD,
        { alias: "fx sea green" },
        [collectionUid],
        collectionUid,
        collectionUid,
      ),
    ).rejects.toThrow(refusal);
    expect(await synonymsOf(teal)).toEqual([]);
  }, 20000);
});
