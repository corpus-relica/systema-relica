import Redis from "ioredis";
import { Pool } from "pg";
import type { MethodScriptStep } from "@relica/websocket-contracts";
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
 * #1265: both method dry runs answer Submit's verdict on the facts they would
 * write, checked inside the rolled-back scope with the real ValidationService.
 * New things have real UIDs and classifications there, so roles are really
 * checked, including for a kind the same run made.
 *
 * Fixture (#1056): fx_relR requires fx_role1 / fx_role2; fx_KindA can play
 * both, fx_KindB neither; both are under fx_Thing, which carries the
 * fixture methods.
 */
describe("method dry runs: Submit's verdict — platform E2E (#1265)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const REQ_ROLE1 = 4731;
  const REQ_ROLE2 = 4733;
  const CAN_PLAY = 4714;

  let thing: number;
  let kindA: number;
  let kindB: number;
  let relR: number;

  const names = new Map<number, string>([
    [REQ_ROLE1, "requires role-1 as a"],
    [REQ_ROLE2, "requires role-2 as a"],
    [CAN_PLAY, "can play role"],
    [PHYSICAL_OBJECT_UID, "physical object"],
    [ROLE_ROOT_UID, "role"],
    [RELATION_ROOT_UID, "relation"],
  ]);
  const nameOf = (uid: number) => names.get(uid) ?? "";
  const token = `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const named = (label: string) => `fx_${token}_${label}`;

  const kind = async (name: string, parentUid: number) => {
    const uid = await mintFixtureKind(s.factService, {
      name,
      parentUid,
      parentName: nameOf(parentUid),
      collectionUid,
    });
    names.set(uid, name);
    return uid;
  };

  const fact = (lh: number, rel: number, rh: number) =>
    insertFacts(s.factService, [
      {
        lh_object_uid: lh,
        lh_object_name: nameOf(lh),
        rel_type_uid: rel,
        rel_type_name: nameOf(rel),
        rh_object_uid: rh,
        rh_object_name: nameOf(rh),
        collection_uid: collectionUid,
      },
    ]);

  const dryRunScript = (steps: MethodScriptStep[]) =>
    s.runtime.dryRunScript(
      steps,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const make = (
    letName: string,
    target: number | string,
  ): MethodScriptStep => ({
    let: letName,
    target,
    method: "fx_make",
    args: { name: named(letName) },
  });

  const relate = (from: string, to: string): MethodScriptStep => ({
    let: `${from}_${to}`,
    target: `$${from}`,
    method: "fx_relate",
    args: { otherUid: `$${to}` },
  });

  /** The fx_relR facts the run would write, by fact UID. */
  const relRFacts = (rows: Record<string, unknown>[]) =>
    rows
      .filter((row) => Number(row.rel_type_uid) === relR)
      .map((row) => Number(row.fact_uid));

  const tokenFacts = async () =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE lh_object_name LIKE $1 OR rh_object_name LIKE $1`,
          [`fx_${token}_%`],
        )
      ).rows[0].count,
    );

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

    thing = await kind("fx_Thing", PHYSICAL_OBJECT_UID);
    kindA = await kind("fx_KindA", thing);
    kindB = await kind("fx_KindB", thing);
    const role1 = await kind("fx_role1", ROLE_ROOT_UID);
    const role2 = await kind("fx_role2", ROLE_ROOT_UID);
    relR = await kind("fx_relR", RELATION_ROOT_UID);
    await fact(relR, REQ_ROLE1, role1);
    await fact(relR, REQ_ROLE2, role2);
    await fact(kindA, CAN_PLAY, role1);
    await fact(kindA, CAN_PLAY, role2);

    // Called on a kind: an individual of it.
    await defineFixtureMethod(s.author, {
      name: "fx_make",
      kindUid: thing,
      params: [{ name: "name", type: "string", required: true }],
      dsl: [
        "let $kindRef = $entityUid.$entityName",
        "let $x = new($name)",
        "$x > 1225 > $kindRef",
        "return $x",
      ].join("\n"),
      isStatic: true,
    });
    // Called on a kind: a new kind under it.
    await defineFixtureMethod(s.author, {
      name: "fx_subkind",
      kindUid: thing,
      params: [{ name: "name", type: "string", required: true }],
      dsl: [
        "let $parent = $entityUid.$entityName",
        "let $k = new($name)",
        "$k > 1146 > $parent",
        "return $k",
      ].join("\n"),
      isStatic: true,
    });
    // Called on an individual: relates it to another with fx_relR.
    await defineFixtureMethod(s.author, {
      name: "fx_relate",
      kindUid: thing,
      params: [{ name: "otherUid", type: "uid", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $other = $otherUid.$otherName",
        `let $f = $self > ${relR} > $other`,
        "return $f",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("the single dry run answers a passing verdict for facts Submit would take", async () => {
    const result = await s.runtime.dryRunInvoke(
      kindA,
      "fx_make",
      { name: named("single") },
      [collectionUid],
      collectionUid,
      collectionUid,
    );

    expect(result.wouldCreate).toHaveLength(1);
    expect(result.validation).toEqual({
      valid: true,
      validationErrors: [],
      checked: 1,
    });
    expect(await tokenFacts()).toBe(0);
  }, 30000);

  it("names the facts whose players can't play the relation's roles, and refuses nothing", async () => {
    const result = await dryRunScript([
      make("a", kindA),
      make("b", kindB),
      relate("a", "b"),
      relate("b", "a"),
    ]);

    expect(result.ok).toBe(true);
    expect(result.validation?.checked).toBe(4);
    expect(result.validation?.valid).toBe(false);
    const aToB = result.steps[2].values!.f as number;
    const bToA = result.steps[3].values!.f as number;
    expect(
      result.validation?.validationErrors.map((e) => [e.fact_uid, e.field]),
    ).toEqual([
      [aToB, "role2"],
      [bToA, "role1"],
    ]);
    // Each error points at its row in wouldCreate.
    for (const error of result.validation!.validationErrors) {
      expect(Number(result.wouldCreate[error.index].fact_uid)).toBe(
        error.fact_uid,
      );
    }
    expect(await tokenFacts()).toBe(0);
  }, 30000);

  it("checks an individual of a kind the same run made against that kind's lineage", async () => {
    const result = await dryRunScript([
      { ...make("kA", kindA), method: "fx_subkind" },
      { ...make("kB", kindB), method: "fx_subkind" },
      make("i", "$kA"),
      make("j", "$kB"),
      make("other", kindA),
      relate("i", "other"),
      relate("j", "other"),
    ]);

    expect(result.ok).toBe(true);
    expect(result.validation?.checked).toBe(7);
    // The new kind under fx_KindA plays role 1; the one under fx_KindB doesn't.
    const jToOther = result.steps[6].values!.f as number;
    expect(
      result.validation?.validationErrors.map((e) => [e.fact_uid, e.field]),
    ).toEqual([[jToOther, "role1"]]);
    expect(relRFacts(result.wouldCreate)).toHaveLength(2);
    expect(await tokenFacts()).toBe(0);
  }, 30000);

  it("checks a 50-fact script well inside the 120 s dry-run timeout", async () => {
    const n = 25;
    const steps: MethodScriptStep[] = [
      ...Array.from({ length: n }, (_, i) => make(`m${i}`, kindA)),
      ...Array.from({ length: n }, (_, i) =>
        relate(`m${i}`, `m${(i + 1) % n}`),
      ),
    ];

    const started = Date.now();
    const result = await dryRunScript(steps);
    const elapsed = Date.now() - started;
    console.log(
      `#1265: 50-fact script dry run with verdict took ${elapsed} ms`,
    );

    expect(result.ok).toBe(true);
    expect(result.validation).toMatchObject({ valid: true, checked: 2 * n });
    expect(elapsed).toBeLessThan(120_000);
    expect(await tokenFacts()).toBe(0);
  }, 150000);
});
