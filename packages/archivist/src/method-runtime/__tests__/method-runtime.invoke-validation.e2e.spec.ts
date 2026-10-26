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
import { METHOD_WRITES_REFUSED, MethodWritesRefused } from "../invoke-refusal";

/**
 * #1266: a real invoke writes only what Submit would accept. Its created
 * facts are checked before the COMMIT with the real ValidationService; a
 * refused fact anywhere (a nested step's included) rolls everything back.
 * An invoke inside a dry run or a script commit isn't checked on its own:
 * the dry run reports, the script commit checks its totals.
 *
 * Fixture (#1056): fx_relR requires fx_role1 / fx_role2; fx_KindA can play
 * both, fx_KindB neither; both are under fx_Thing, which carries the
 * fixture methods.
 */
describe("a real invoke passes Submit's check — platform E2E (#1266)", () => {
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
  const token = `iv${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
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

  const caller = (): [number[], number, number] => [
    [collectionUid],
    collectionUid,
    collectionUid,
  ];

  const invoke = (
    target: number,
    method: string,
    label: string,
    params: Record<string, unknown> = {},
  ) =>
    s.runtime.invoke(
      target,
      method,
      { xName: named(`${label}_x`), yName: named(`${label}_y`), ...params },
      ...caller(),
    );

  /** Facts that name anything this run of the spec made with `label`. */
  const factsOf = async (label: string) =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE lh_object_name LIKE $1 OR rh_object_name LIKE $1`,
          [`fx_${token}_${label}_%`],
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

    const nameParams = [
      { name: "xName", type: "string", required: true },
      { name: "yName", type: "string", required: true },
    ];
    // Called on a kind: two individuals of it, x related to y with fx_relR.
    await defineFixtureMethod(s.author, {
      name: "fx_pair",
      kindUid: thing,
      params: nameParams,
      dsl: [
        "let $kindRef = $entityUid.$entityName",
        "let $x = new($xName)",
        "let $y = new($yName)",
        "$x > 1225 > $kindRef",
        "$y > 1225 > $kindRef",
        `let $f = $x > ${relR} > $y`,
        "return $f",
      ].join("\n"),
      isStatic: true,
    });
    // Called on a kind: a new kind under it, then a related pair of that kind.
    await defineFixtureMethod(s.author, {
      name: "fx_subkind_pair",
      kindUid: thing,
      params: nameParams,
      dsl: [
        "let $parent = $entityUid.$entityName",
        "let $k = new($xName)",
        "let $x = new($yName)",
        "$k > 1146 > $parent",
        "$x > 1225 > $k",
        `let $f = $x > ${relR} > $x`,
        "return $f",
      ].join("\n"),
      isStatic: true,
    });
    // Called on a kind: one fact Submit takes, then fx_pair on another kind.
    await defineFixtureMethod(s.author, {
      name: "fx_outer",
      kindUid: thing,
      params: [
        ...nameParams,
        { name: "otherUid", type: "uid", required: true },
      ],
      dsl: [
        "let $kindRef = $entityUid.$entityName",
        "let $other = $otherUid.$otherName",
        "let $x = new($xName)",
        "$x > 1225 > $kindRef",
        "invoke: fx_pair($other, xName=$yName, yName=$yName)",
        "return $x",
      ].join("\n"),
      isStatic: true,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("commits what Submit's check accepts", async () => {
    const resolved: any = await invoke(kindA, "fx_pair", "ok");

    expect(resolved.raw.createdFacts).toHaveLength(3);
    expect(await factsOf("ok")).toBe(3);
  }, 30000);

  it("refuses with the reasons and writes nothing when a fact fails", async () => {
    const refusal = await invoke(kindB, "fx_pair", "bad").catch((e) => e);

    expect(refusal).toBeInstanceOf(MethodWritesRefused);
    const lines = refusal.message.split("\n");
    expect(lines[0]).toBe(METHOD_WRITES_REFUSED);
    expect(lines.slice(1).join("\n")).toMatch(/can't play role1 \(fx_role1\)/);
    expect(refusal.validation).toMatchObject({ valid: false, checked: 3 });
    // One error per refused fact: the first role its players fail.
    expect(
      refusal.validation.validationErrors.map((e: any) => e.field),
    ).toEqual(["role1"]);
    // Neither the individuals' classifications nor the fx_relR fact stay.
    expect(await factsOf("bad")).toBe(0);
  }, 30000);

  it("leaves the taxonomy as it was when a refused invoke made a kind", async () => {
    const before = await s.cacheService.allDescendantsOf(kindB);

    await expect(invoke(kindB, "fx_subkind_pair", "kind")).rejects.toThrow(
      MethodWritesRefused,
    );

    expect(await factsOf("kind")).toBe(0);
    expect(await s.cacheService.allDescendantsOf(kindB)).toEqual(before);
  }, 30000);

  it("refuses the whole invoke when a nested step's fact fails", async () => {
    await expect(
      invoke(kindA, "fx_outer", "nested", { otherUid: kindB }),
    ).rejects.toThrow(MethodWritesRefused);

    // The outer step's own fact, which Submit takes, is gone too.
    expect(await factsOf("nested")).toBe(0);
  }, 30000);

  it("only reports in a dry run", async () => {
    const result = await s.runtime.dryRunInvoke(
      kindB,
      "fx_pair",
      { xName: named("dry_x"), yName: named("dry_y") },
      ...caller(),
    );

    expect(result.wouldCreate).toHaveLength(3);
    expect(result.validation).toMatchObject({ valid: false, checked: 3 });
    expect(await factsOf("dry")).toBe(0);
  }, 30000);

  it("leaves a script commit to check its totals, refusing them as invalid", async () => {
    const steps: MethodScriptStep[] = [
      {
        target: kindA,
        method: "fx_pair",
        args: { xName: named("script_a"), yName: named("script_b") },
      },
      {
        target: kindB,
        method: "fx_pair",
        args: { xName: named("script_c"), yName: named("script_d") },
      },
    ];
    const dryRun = await s.runtime.dryRunScript(steps, ...caller());
    expect(dryRun.ok).toBe(true);
    expect(dryRun.validation?.valid).toBe(false);

    const result = await s.runtime.commitScript(
      steps,
      dryRun.key!,
      ...caller(),
    );

    expect(result).toMatchObject({ outcome: "refused", reason: "invalid" });
    expect(await factsOf("script")).toBe(0);
  }, 60000);
});
