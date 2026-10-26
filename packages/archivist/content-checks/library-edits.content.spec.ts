import { Pool } from "pg";
import Redis from "ioredis";
import {
  ADMIN_REQUIRED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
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
import { LibraryEditService } from "../src/library/library-edit.service";

/**
 * Library edits — content check (#1340)
 *
 * In a method call the library is read-only, admins included; an admin
 * changes it on purpose with the library edits, which run the stored
 * `rename`, `changeSupertype` and `reclassify` (migration 016) as one-step
 * scripts with the library writable, writing in the replaced fact's
 * collection. Fixtures are minted straight into a library collection, as
 * setup's seed would have them.
 *
 * Content check (#1056): checks the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("library edits — content check (#1340)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let library: LibraryEditService;
  let mine: number;
  let libraryCollection: number;
  let admin: DeleteScope;

  const ANYTHING = 730000;
  const PHYSICAL_OBJECT = 730044;
  const REQUIRED_METHODS = [
    { kindUid: ANYTHING, name: "rename" },
    { kindUid: ANYTHING, name: "changeSupertype" },
    { kindUid: ANYTHING, name: "reclassify" },
  ];
  const LIBRARY_MESSAGE = /methods can't change the library/;

  const suffix = `le_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  const libraryKind = async (name: string, parentUid: number) =>
    (
      await mintKind(s.factService, {
        name: named(name),
        parentUid,
        collectionUid: libraryCollection,
      })
    ).uid;

  const definingOf = async (uid: number, rel: number) =>
    (
      await pgPool.query(
        `SELECT rh_object_uid, collection_uid FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = $2 ORDER BY fact_uid`,
        [uid, rel],
      )
    ).rows.map((r) => ({
      to: Number(r.rh_object_uid),
      collection: Number(r.collection_uid),
    }));

  const namesOf = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT DISTINCT lh_object_name AS name FROM facts WHERE lh_object_uid = $1
         UNION SELECT DISTINCT rh_object_name FROM facts WHERE rh_object_uid = $1`,
        [uid],
      )
    ).rows.map((r) => r.name);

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
    library = new LibraryEditService(s.runtime, s.graphService);

    mine = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    libraryCollection = Number(
      (
        await pgPool.query(
          `SELECT collection_uid FROM facts
            WHERE lh_object_uid = $1 AND rel_type_uid = 1146
            ORDER BY fact_uid LIMIT 1`,
          [PHYSICAL_OBJECT],
        )
      ).rows[0].collection_uid,
    );
    const libraryCollections = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts
          WHERE collection_uid > 0 AND collection_uid < 1000000000`,
      )
    ).rows.map((r) => Number(r.collection_uid));
    admin = {
      visibleCollections: [mine, ...libraryCollections],
      writableCollections: [mine],
      defaultCollectionId: mine,
      isAdmin: true,
    };
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("refuses the everyday rename of a library kind, even for an admin", async () => {
    const widget = await libraryKind("lib widget", PHYSICAL_OBJECT);

    await expect(
      s.runtime.invoke(
        widget,
        "rename",
        { name: named("lib gizmo") },
        admin.visibleCollections,
        mine,
        mine,
        true,
      ),
    ).rejects.toThrow(LIBRARY_MESSAGE);
    expect(await namesOf(widget)).toEqual([named("lib widget")]);
  }, 30000);

  it("renames a library kind on purpose: preview, then commit", async () => {
    const widget = await libraryKind("lib sprocket", PHYSICAL_OBJECT);
    const edit = {
      kind: "rename" as const,
      uid: widget,
      name: named("lib cog"),
    };

    const preview = await library.preview(edit, admin);
    expect(preview.reasons).toEqual([]);
    expect(preview.renamed).toMatchObject({
      from: named("lib sprocket"),
      to: named("lib cog"),
    });
    expect(preview.renamed!.facts).toBeGreaterThan(0);
    expect(await namesOf(widget)).toEqual([named("lib sprocket")]);

    const result = await library.commit(edit, preview.key!, admin);
    expect(result.outcome).toBe("written");
    expect(await namesOf(widget)).toEqual([named("lib cog")]);
  }, 30000);

  it("refuses a commit after the thing changed since the preview", async () => {
    const widget = await libraryKind("lib flange", PHYSICAL_OBJECT);
    const edit = {
      kind: "rename" as const,
      uid: widget,
      name: named("lib rim"),
    };
    const { key } = await library.preview(edit, admin);
    await library.commit(
      { ...edit, name: named("lib lip") },
      (await library.preview({ ...edit, name: named("lib lip") }, admin)).key!,
      admin,
    );

    const result = await library.commit(edit, key!, admin);

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
    expect(await namesOf(widget)).toEqual([named("lib lip")]);
  }, 30000);

  it("moves a library kind, the new supertype staying in the library", async () => {
    const from = await libraryKind("lib machine part", PHYSICAL_OBJECT);
    const to = await libraryKind("lib engine part", PHYSICAL_OBJECT);
    const piston = await libraryKind("lib piston", from);
    const edit = {
      kind: "move" as const,
      uid: piston,
      fromUid: from,
      toUid: to,
    };

    const preview = await library.preview(edit, admin);
    expect(preview.reasons).toEqual([]);
    expect(preview.collection?.uid).toBe(libraryCollection);
    expect(preview.wouldCreate).toEqual([
      expect.objectContaining({
        rel_type_uid: 1146,
        rh_object_uid: to,
        collection_uid: libraryCollection,
      }),
    ]);

    expect((await library.commit(edit, preview.key!, admin)).outcome).toBe(
      "written",
    );
    expect(await definingOf(piston, 1146)).toEqual([
      { to, collection: libraryCollection },
    ]);
  }, 30000);

  it("reclassifies a library individual, the classification staying in the library", async () => {
    const from = await libraryKind("lib bolt", PHYSICAL_OBJECT);
    const to = await libraryKind("lib screw", PHYSICAL_OBJECT);
    const { uid: item } = await mintIndividual(s.factService, {
      name: named("lib item 7"),
      kindUid: from,
      collectionUid: libraryCollection,
    });
    const edit = {
      kind: "reclassify" as const,
      uid: item,
      fromKindUid: from,
      newKindUid: to,
    };

    const preview = await library.preview(edit, admin);
    expect(preview.reasons).toEqual([]);

    expect((await library.commit(edit, preview.key!, admin)).outcome).toBe(
      "written",
    );
    expect(await definingOf(item, 1225)).toEqual([
      { to, collection: libraryCollection },
    ]);
  }, 30000);

  it("passes on the method's own refusal", async () => {
    const parent = await libraryKind("lib frame", PHYSICAL_OBJECT);
    const child = await libraryKind("lib subframe", parent);

    const preview = await library.preview(
      { kind: "move", uid: parent, fromUid: PHYSICAL_OBJECT, toUid: child },
      admin,
    );

    expect(preview.reasons).toHaveLength(1);
    expect(preview.key).toBeUndefined();
    expect(await definingOf(parent, 1146)).toEqual([
      { to: PHYSICAL_OBJECT, collection: libraryCollection },
    ]);
  }, 30000);

  it("is for library things only, and for admins only", async () => {
    const { uid: mineKind } = await mintKind(s.factService, {
      name: named("not lib"),
      parentUid: PHYSICAL_OBJECT,
      collectionUid: mine,
    });

    const preview = await library.preview(
      { kind: "rename", uid: mineKind, name: named("still not lib") },
      admin,
    );
    expect(preview.reasons).toEqual([
      `"${named("not lib")}" isn't in the library: change it with the rename method.`,
    ]);

    await expect(
      library.preview(
        { kind: "rename", uid: PHYSICAL_OBJECT, name: "physical thing" },
        { ...admin, isAdmin: false },
      ),
    ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
  }, 30000);
});
