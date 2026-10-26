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
 * Platform: the kind-category asserts (#1268) through fixture methods.
 *
 * `fx_mint` asserts `kindMayBeInstantiated($kindRef)` and then classifies a
 * new individual under the kind; `fx_mintOccurrence` asserts
 * `kindInCategoryOf($kindRef, $occurrence)` first. Whether the real
 * `create`, `createOccurrence`… refuse is a content check
 * (`content-checks/kind-category-refusal.content.spec.ts`).
 */
describe("kind-category asserts — platform E2E (#1268)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;

  let host: number;
  let poKind: number;
  let roleKind: number;
  let relationKind: number;
  let occurrenceKind: number;
  let stateKind: number;

  const KIND_PARAM = { name: "kindUid", type: "uid", required: true };
  const NAME_PARAM = { name: "name", type: "string", required: true };

  const mintDsl = (assertLine: string) =>
    [
      "let $kindRef = $kindUid.$kindName",
      "let $occurrence = 193671",
      assertLine,
      "let $new = new($name)",
      "$new > 1225 > $kindRef",
      "return $new",
    ].join("\n");

  const kind = (name: string, parentUid: number) =>
    mintFixtureKind(s.factService, { name, parentUid, collectionUid });

  const invoke = (method: string, params: Record<string, unknown>) =>
    s.runtime.invoke(
      host,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const classified = async (name: string): Promise<number> =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE lh_object_name = $1 AND rel_type_uid = 1225`,
          [name],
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

    host = await kind("fx_Host", PHYSICAL_OBJECT_UID);
    poKind = await kind("fx_Gadget", PHYSICAL_OBJECT_UID);
    roleKind = await kind("fx_Manufacturer", ROLE_ROOT_UID);
    relationKind = await kind("fx_Positioning", RELATION_ROOT_UID);
    occurrenceKind = await kind("fx_Driving", OCCURRENCE_UID);
    stateKind = await kind("fx_BeingCold", STATE_UID);

    for (const [name, assertLine] of [
      ["fx_mint", "assert: kindMayBeInstantiated($kindRef)"],
      ["fx_mintOccurrence", "assert: kindInCategoryOf($kindRef, $occurrence)"],
    ]) {
      await defineFixtureMethod(s.author, {
        name,
        kindUid: host,
        isStatic: true,
        params: [KIND_PARAM, NAME_PARAM],
        returns: [{ key: "new" }],
        dsl: mintDsl(assertLine),
      });
    }

    // Makes a kind, so a script can refuse a kind made earlier in the run.
    await defineFixtureMethod(s.author, {
      name: "fx_makeKind",
      kindUid: host,
      isStatic: true,
      params: [NAME_PARAM, { name: "parentUid", type: "uid", required: true }],
      returns: [{ key: "newKind" }],
      dsl: [
        "let $parentRef = $parentUid.$parentName",
        "let $newKind = new($name)",
        "$newKind > 1146 > $parentRef",
        "return $newKind",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("kindMayBeInstantiated", () => {
    it("lets a physical object, an occurrence and a state kind through", async () => {
      for (const [kindUid, name] of [
        [poKind, "fx_gadget-1"],
        [occurrenceKind, "fx_drive-1"],
        [stateKind, "fx_cold-1"],
      ] as const) {
        await invoke("fx_mint", { kindUid, name });
        expect(await classified(name)).toBe(1);
      }
    }, 30000);

    it("refuses a role kind, naming it, and writes nothing", async () => {
      await expect(
        invoke("fx_mint", { kindUid: roleKind, name: "fx_vw" }),
      ).rejects.toThrow(
        `"fx_Manufacturer" (${roleKind}) is a role, and nothing can be classified as a role`,
      );
      expect(await classified("fx_vw")).toBe(0);
    }, 20000);

    it("refuses a relation kind", async () => {
      await expect(
        invoke("fx_mint", { kindUid: relationKind, name: "fx_pos" }),
      ).rejects.toThrow(/is a relation, and nothing can be classified/);
      expect(await classified("fx_pos")).toBe(0);
    }, 20000);
  });

  describe("kindInCategoryOf", () => {
    it("lets a kind of the root's category through", async () => {
      await invoke("fx_mintOccurrence", {
        kindUid: occurrenceKind,
        name: "fx_drive-2",
      });
      expect(await classified("fx_drive-2")).toBe(1);
    }, 20000);

    it("refuses another category, a state included", async () => {
      await expect(
        invoke("fx_mintOccurrence", { kindUid: poKind, name: "fx_car" }),
      ).rejects.toThrow(
        `"fx_Gadget" (${poKind}) is a physical object, not a kind of occurrence`,
      );
      await expect(
        invoke("fx_mintOccurrence", { kindUid: stateKind, name: "fx_cold" }),
      ).rejects.toThrow(/is a state, not a kind of occurrence/);
      expect(await classified("fx_car")).toBe(0);
      expect(await classified("fx_cold")).toBe(0);
    }, 20000);
  });

  describe("in dry runs", () => {
    it("a single dry run fails with the same message", async () => {
      await expect(
        s.runtime.dryRunInvoke(
          host,
          "fx_mint",
          { kindUid: roleKind, name: "fx_dry" },
          [collectionUid],
          collectionUid,
          collectionUid,
        ),
      ).rejects.toThrow(/is a role, and nothing can be classified/);
    }, 20000);

    it("a script refuses a role kind made earlier in the same run", async () => {
      const result = await s.runtime.dryRunScript(
        [
          {
            let: "k",
            target: host,
            method: "fx_makeKind",
            args: { name: "fx_NewRole", parentUid: ROLE_ROOT_UID },
          },
          {
            target: host,
            method: "fx_mint",
            args: { kindUid: "$k", name: "fx_scripted" },
          },
        ],
        [collectionUid],
        collectionUid,
        collectionUid,
      );

      expect(result.ok).toBe(false);
      expect(result.failedStep).toMatchObject({
        index: 1,
        method: "fx_mint",
        message: expect.stringMatching(
          /"fx_NewRole" \(\d+\) is a role, and nothing can be classified/,
        ),
      });
      expect(await classified("fx_scripted")).toBe(0);
    }, 30000);

    it("a script accepts a physical-object kind made earlier in the run", async () => {
      const result = await s.runtime.dryRunScript(
        [
          {
            let: "k",
            target: host,
            method: "fx_makeKind",
            args: { name: "fx_NewGadget", parentUid: PHYSICAL_OBJECT_UID },
          },
          {
            target: host,
            method: "fx_mint",
            args: { kindUid: "$k", name: "fx_scripted-ok" },
          },
        ],
        [collectionUid],
        collectionUid,
        collectionUid,
      );

      expect(result.ok).toBe(true);
      expect(await classified("fx_scripted-ok")).toBe(0); // rolled back
    }, 30000);
  });
});
