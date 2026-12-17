import { MAX_TREE_MEMBERS, relationTreeOf } from "../relation-tree";
import { Uid } from "@relica/types";

/**
 * #1358 (from #1186's version tree): the tree a thing belongs to along one
 * relation, read by role. The tests use 1393 "is a next version of" (role 1
 * the next version); the facts are answered from the table each test gives.
 */

const MINE = "1000";
const HIDDEN = "2000";
const NEXT_VERSION_OF = "1393";
const NEXT = "is a next version of";
const PREVIOUS = "is a previous version of";

interface Row {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  collection_uid: Uid | null;
}

// The counter stays a number; a row's fact UID is text.
let factNumber = 0;
/** `newer` is a next version of `older`, stored role 1 first. */
const next = (newer: Uid, older: Uid, collection: Uid | null = MINE): Row => ({
  fact_uid: String(++factNumber),
  lh_object_uid: newer,
  lh_object_name: `v${newer}`,
  rel_type_uid: NEXT_VERSION_OF,
  rel_type_name: NEXT,
  rh_object_uid: older,
  rh_object_name: `v${older}`,
  collection_uid: collection,
});

function makeTree(rows: Row[], visibleCollections: Uid[] = [MINE]) {
  const query = jest.fn(async (_sql: string, params: unknown[]) => {
    const [relation, frontier, visible] = params as [Uid, Uid[], Uid[]];
    return rows.filter(
      (r) =>
        r.rel_type_uid === relation &&
        (frontier.includes(r.lh_object_uid) ||
          frontier.includes(r.rh_object_uid)) &&
        (r.collection_uid === null || visible.includes(r.collection_uid)),
    );
  });
  const readingsOf = jest.fn(
    async () =>
      new Map([
        [
          NEXT_VERSION_OF,
          {
            relation: NEXT_VERSION_OF,
            name: "version association between objects",
            role1First: [NEXT],
            role2First: [PREVIOUS],
            stored: 1 as const,
            preferred: NEXT,
          },
        ],
      ]),
  );
  const treeOf = (uid: Uid) =>
    relationTreeOf(query, readingsOf, uid, NEXT_VERSION_OF, visibleCollections);
  return { treeOf, query };
}

const shape = (tree: Awaited<ReturnType<typeof relationTreeOf>>) => ({
  members: tree.members,
  ends: tree.ends,
});

describe("relationTreeOf (#1358)", () => {
  it("a chain: every member from the first, the last an end, from any member", async () => {
    const { treeOf } = makeTree([next("12", "11"), next("13", "12")]);

    for (const from of ["11", "12", "13"]) {
      expect(shape(await treeOf(from))).toEqual({
        members: ["11", "12", "13"],
        ends: ["13"],
      });
    }
  });

  it("a branch: two links from one member, both ends", async () => {
    const { treeOf } = makeTree([
      next("12", "11"),
      next("13", "11"),
      next("14", "12"),
    ]);

    expect(shape(await treeOf("13"))).toEqual({
      members: ["11", "12", "13", "14"],
      ends: ["13", "14"],
    });
  });

  it("answers each link once, by role, with its stored names", async () => {
    const { treeOf } = makeTree([next("12", "11"), next("13", "12")]);

    const tree = await treeOf("12");

    expect(tree.links).toEqual([
      {
        factUid: expect.any(String),
        role1: { uid: "12", name: "v12" },
        role2: { uid: "11", name: "v11" },
      },
      {
        factUid: expect.any(String),
        role1: { uid: "13", name: "v13" },
        role2: { uid: "12", name: "v12" },
      },
    ]);
    expect(tree.truncated).toBe(false);
  });

  it("a thing in no fact of the relation is a tree of one, itself an end", async () => {
    const { treeOf } = makeTree([]);

    expect(await treeOf("21")).toEqual({
      members: ["21"],
      links: [],
      ends: ["21"],
      truncated: false,
    });
  });

  it("reads a fact stored with the backward phrase by role", async () => {
    const { treeOf } = makeTree([
      next("12", "11"),
      // "11 is a previous version of 13": 13 is the next version of 11
      { ...next("11", "13"), rel_type_name: PREVIOUS },
    ]);

    const tree = await treeOf("11");

    expect(shape(tree)).toEqual({
      members: ["11", "12", "13"],
      ends: ["12", "13"],
    });
    expect(tree.links[1]).toEqual(
      expect.objectContaining({
        role1: { uid: "13", name: "v13" },
        role2: { uid: "11", name: "v11" },
      }),
    );
  });

  it("walks a loop once: its members come last, and none is an end", async () => {
    const { treeOf } = makeTree([next("32", "31"), next("31", "32")]);

    expect(shape(await treeOf("31"))).toEqual({
      members: ["31", "32"],
      ends: [],
    });
  });

  it("reads only the caller's collections and global facts", async () => {
    const { treeOf } = makeTree([
      next("42", "41"),
      next("43", "42", HIDDEN),
      next("44", "41", null),
    ]);

    expect(shape(await treeOf("41"))).toEqual({
      members: ["41", "42", "44"],
      ends: ["42", "44"],
    });
  });

  it("an empty scope sees nothing and runs no query", async () => {
    const { treeOf, query } = makeTree([next("52", "51")], []);

    expect(await treeOf("51")).toEqual({
      members: [],
      links: [],
      ends: [],
      truncated: false,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it(`stops at ${MAX_TREE_MEMBERS} members, and a member with a link past the cap isn't an end`, async () => {
    const chain = Array.from({ length: MAX_TREE_MEMBERS + 20 }, (_, i) =>
      next(String(10_001 + i), String(10_000 + i)),
    );
    const { treeOf } = makeTree(chain);

    const tree = await treeOf("10000");

    expect(tree.members).toHaveLength(MAX_TREE_MEMBERS);
    expect(tree.members[0]).toBe("10000");
    expect(tree.links).toHaveLength(MAX_TREE_MEMBERS - 1);
    expect(tree.ends).toEqual([]);
    expect(tree.truncated).toBe(true);
  });
});
