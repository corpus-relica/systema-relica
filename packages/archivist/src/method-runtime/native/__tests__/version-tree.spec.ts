import { NATIVE_READERS } from "../native-registry";
import { MAX_VERSIONS, versionTreeOf } from "../version-tree";
import type { MethodContext } from "../../method-runtime.types";

/**
 * #1186: a piece of information's versions form a tree (`next > 1393 >
 * previous`), and its current versions are the branch ends. The 1393 facts
 * are answered from the table each test gives.
 */

const MINE = 1000;
const HIDDEN = 2000;
const NEXT = "is a next version of";
const PREVIOUS = "is a previous version of";

interface Row {
  fact_uid: number;
  lh_object_uid: number;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
  collection_uid: number | null;
}

let factUid = 0;
/** `newer` is a next version of `older`, stored role 1 first. */
const next = (
  newer: number,
  older: number,
  collection: number | null = MINE,
): Row => ({
  fact_uid: ++factUid,
  lh_object_uid: newer,
  rel_type_uid: 1393,
  rel_type_name: NEXT,
  rh_object_uid: older,
  collection_uid: collection,
});

function makeCtx(rows: Row[], visibleCollections: number[] = [MINE]) {
  const execQuery = jest.fn(async (_sql: string, params: unknown[]) => {
    const [, frontier, visible] = params as [number, number[], number[]];
    return rows.filter(
      (r) =>
        (frontier.includes(r.lh_object_uid) ||
          frontier.includes(r.rh_object_uid)) &&
        (r.collection_uid === null || visible.includes(r.collection_uid)),
    );
  });
  const readingsOf = jest.fn(
    async () =>
      new Map([
        [
          1393,
          {
            relation: 1393,
            name: "version association between objects",
            role1First: [NEXT],
            role2First: [PREVIOUS],
            stored: 1 as const,
          },
        ],
      ]),
  );
  const ctx = {
    graphService: { execQuery },
    factService: { readingsOf },
    visibleCollections,
    params: {},
  } as unknown as MethodContext;
  return { ctx, execQuery };
}

describe("versionTreeOf (#1186)", () => {
  it("a chain: every version oldest first, the newest current, from any version", async () => {
    const { ctx } = makeCtx([next(12, 11), next(13, 12)]);

    for (const from of [11, 12, 13]) {
      expect(await versionTreeOf(ctx, from)).toEqual({
        versions: [11, 12, 13],
        current: [13],
      });
    }
  });

  it("a branch: two newer versions of one, both current", async () => {
    const { ctx } = makeCtx([next(12, 11), next(13, 11), next(14, 12)]);

    expect(await versionTreeOf(ctx, 13)).toEqual({
      versions: [11, 12, 13, 14],
      current: [13, 14],
    });
  });

  it("a thing with no versions is a tree of one, its own current version", async () => {
    const { ctx } = makeCtx([]);

    expect(await versionTreeOf(ctx, 21)).toEqual({
      versions: [21],
      current: [21],
    });
  });

  it("reads a fact stored with the backward phrase by role", async () => {
    const { ctx } = makeCtx([
      next(12, 11),
      // "11 is a previous version of 13": 13 is the next version of 11
      { ...next(11, 13), rel_type_name: PREVIOUS },
    ]);

    expect(await versionTreeOf(ctx, 11)).toEqual({
      versions: [11, 12, 13],
      current: [12, 13],
    });
  });

  it("walks a loop once: its versions come last, and none is current", async () => {
    const { ctx } = makeCtx([next(32, 31), next(31, 32)]);

    expect(await versionTreeOf(ctx, 31)).toEqual({
      versions: [31, 32],
      current: [],
    });
  });

  it("reads only the caller's collections and global facts", async () => {
    const { ctx } = makeCtx([
      next(42, 41),
      next(43, 42, HIDDEN),
      next(44, 41, null),
    ]);

    expect(await versionTreeOf(ctx, 41)).toEqual({
      versions: [41, 42, 44],
      current: [42, 44],
    });
  });

  it("an empty scope sees no versions and runs no query", async () => {
    const { ctx, execQuery } = makeCtx([next(52, 51)], []);

    expect(await versionTreeOf(ctx, 51)).toEqual({ versions: [], current: [] });
    expect(execQuery).not.toHaveBeenCalled();
  });

  it(`stops at ${MAX_VERSIONS} versions, and a version with a newer one past the cap isn't current`, async () => {
    const chain = Array.from({ length: MAX_VERSIONS + 20 }, (_, i) =>
      next(10_001 + i, 10_000 + i),
    );
    const { ctx } = makeCtx(chain);

    const tree = await versionTreeOf(ctx, 10_000);

    expect(tree.versions).toHaveLength(MAX_VERSIONS);
    expect(tree.versions[0]).toBe(10_000);
    expect(tree.current).toEqual([]);
  });
});

describe("the native version readers (#1186)", () => {
  it("getVersions answers the tree and getCurrentVersions its ends", async () => {
    const { ctx } = makeCtx([next(62, 61), next(63, 61)]);
    const on = { ...ctx, entityUid: 62 } as MethodContext;

    expect(await NATIVE_READERS.getVersions(on)).toEqual({
      versions: [61, 62, 63],
    });
    expect(await NATIVE_READERS.getCurrentVersions(on)).toEqual({
      current: [62, 63],
    });
  });
});
