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
 * Platform: inside a method call the library is read-only, admins included
 * (#1340). The library is every collection setup loads from Gellish (UIDs
 * below 1,000,000,000) and global facts; a method may not rename a library
 * thing, delete or change a library fact, or write into the library, and the
 * refusal names the collection. Everything else works as before.
 *
 * Fixtures, all kind-side (1727) on 730000 so they dispatch on any kind:
 * `fx_lib_rename` (native renameEntity), `fx_lib_drop` (deprecate a fact),
 * `fx_lib_alias` (write a synonym of the kind into the run's collection).
 */
describe("the library is read-only in a method call — platform E2E (#1340)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let mine: number;
  let library: number[];
  let definingFact: { fact_uid: number; collection_uid: number };

  const ANYTHING = 730000;
  const PHYSICAL_OBJECT = 730044;
  const LIBRARY_MESSAGE =
    /is in the library collection .*methods can't change the library/;

  /** Every name any fact gives `uid`, with how often. */
  const namesOf = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT name, count(*)::int AS n FROM (
           SELECT lh_object_name AS name FROM facts WHERE lh_object_uid = $1
           UNION ALL
           SELECT rh_object_name FROM facts WHERE rh_object_uid = $1) n
         GROUP BY name ORDER BY name`,
        [uid],
      )
    ).rows;

  const factsIn = async (collectionUid: number) =>
    Number(
      (
        await pgPool.query(
          "SELECT count(*) FROM facts WHERE collection_uid = $1",
          [collectionUid],
        )
      ).rows[0].count,
    );

  /** As a caller whose default is `mine`, who sees `mine` and the library. */
  const invoke = (
    uid: number,
    method: string,
    params: Record<string, unknown>,
    isAdmin: boolean,
    collectionUid = mine,
  ) =>
    s.runtime.invoke(
      uid,
      method,
      params,
      [mine, ...library],
      mine,
      collectionUid,
      isAdmin,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    mine = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    library = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts
          WHERE collection_uid > 0 AND collection_uid < 1000000000`,
      )
    ).rows.map((r) => Number(r.collection_uid));
    const [row] = (
      await pgPool.query(
        `SELECT fact_uid, collection_uid FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1146
          ORDER BY fact_uid LIMIT 1`,
        [PHYSICAL_OBJECT],
      )
    ).rows;
    definingFact = {
      fact_uid: Number(row.fact_uid),
      collection_uid: Number(row.collection_uid),
    };

    await defineFixtureMethod(s.author, {
      name: "fx_lib_rename",
      kindUid: ANYTHING,
      params: [{ name: "name", type: "string", required: true }],
      native: "renameEntity",
      returns: [{ key: "entity" }],
      isStatic: true,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_lib_drop",
      kindUid: ANYTHING,
      params: [{ name: "factUid", type: "number", required: true }],
      dsl: "deprecate: $factUid",
      isStatic: true,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_lib_alias",
      kindUid: ANYTHING,
      params: [{ name: "phrase", type: "string", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "$self > 1981 > $self [lhName=$phrase]",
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

  it("starts from a library definition of physical object", () => {
    expect(definingFact.collection_uid).toBeGreaterThan(0);
    expect(definingFact.collection_uid).toBeLessThan(1_000_000_000);
  });

  it.each([
    ["an ordinary user", false],
    ["an admin", true],
  ])(
    "refuses %s renaming physical object, and writes nothing",
    async (_who, isAdmin) => {
      const before = await namesOf(PHYSICAL_OBJECT);

      await expect(
        invoke(
          PHYSICAL_OBJECT,
          "fx_lib_rename",
          { name: "physical thing" },
          isAdmin,
        ),
      ).rejects.toThrow(LIBRARY_MESSAGE);

      expect(await namesOf(PHYSICAL_OBJECT)).toEqual(before);
    },
    30000,
  );

  it("refuses the same in a dry run", async () => {
    await expect(
      s.runtime.dryRunInvoke(
        PHYSICAL_OBJECT,
        "fx_lib_rename",
        { name: "physical thing" },
        [mine, ...library],
        mine,
        mine,
        undefined,
        true,
      ),
    ).rejects.toThrow(LIBRARY_MESSAGE);
  }, 30000);

  it("refuses an admin's method deleting a library fact", async () => {
    await expect(
      invoke(
        PHYSICAL_OBJECT,
        "fx_lib_drop",
        { factUid: definingFact.fact_uid },
        true,
      ),
    ).rejects.toThrow(LIBRARY_MESSAGE);

    const { rows } = await pgPool.query(
      "SELECT 1 FROM facts WHERE fact_uid = $1",
      [definingFact.fact_uid],
    );
    expect(rows).toHaveLength(1);
  }, 30000);

  it("refuses an admin's method writing into the library", async () => {
    const target = definingFact.collection_uid;
    const before = await factsIn(target);

    await expect(
      invoke(
        PHYSICAL_OBJECT,
        "fx_lib_alias",
        { phrase: "fx bodily thing" },
        true,
        target,
      ),
    ).rejects.toThrow(/library/);

    expect(await factsIn(target)).toBe(before);
  }, 30000);

  it("lets a library edit (libraryEdit) write the library, and only it", async () => {
    const target = definingFact.collection_uid;
    const before = await factsIn(target);

    await s.runtime.invoke(
      PHYSICAL_OBJECT,
      "fx_lib_alias",
      { phrase: "fx bodily thing" },
      [mine, ...library],
      mine,
      target,
      true,
      [],
      { libraryEdit: true },
    );

    expect(await factsIn(target)).toBe(before + 1);
    // An ordinary user's library edit is still refused by the access rules.
    await expect(
      s.runtime.invoke(
        PHYSICAL_OBJECT,
        "fx_lib_alias",
        { phrase: "fx corporeal thing" },
        [mine, ...library],
        mine,
        target,
        false,
        [],
        { libraryEdit: true },
      ),
    ).rejects.toThrow();
    expect(await factsIn(target)).toBe(before + 1);
  }, 30000);

  it("still lets a method change what isn't in the library", async () => {
    const kindUid = await mintFixtureKind(s.factService, {
      name: "fx_lib_free",
      parentUid: PHYSICAL_OBJECT,
      collectionUid: mine,
    });

    await invoke(kindUid, "fx_lib_alias", { phrase: "fx free thing" }, false);
    await invoke(kindUid, "fx_lib_rename", { name: "fx_lib_freed" }, false);

    const names = (await namesOf(kindUid)).map((r) => r.name);
    expect(names).toEqual(
      expect.arrayContaining(["fx free thing", "fx_lib_freed"]),
    );
    expect(names).not.toContain("fx_lib_free");
  }, 30000);
});
