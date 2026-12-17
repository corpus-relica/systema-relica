import {
  ANYTHING,
  assertNoneCutOff,
  assertStaysDefined,
  belowQuery,
  CutOffError,
  cutOffBy,
  definingRelations,
  groundingQuery,
  GROUNDING_RELATIONS,
  LastDefinitionError,
} from "../grounding";
import { Uid } from "@relica/types";

/**
 * #810: a thing can't lose its last defining fact (1146/1225/1726 or a
 * subtype) while other facts still mention it; it may go entirely. The SQL
 * is pinned by delete-grounding.e2e.
 */
describe("assertStaysDefined", () => {
  it("passes while another defining fact remains", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: true, mentioned: true }),
    ).not.toThrow();
  });

  it("passes when nothing else mentions the thing: it goes entirely", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: false, mentioned: false }),
    ).not.toThrow();
  });

  it("refuses leaving a mentioned thing undefined, naming only the thing", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: false, mentioned: true }),
    ).toThrow(
      new LastDefinitionError(
        '"gizmo" would be left without a supertype or classification. Add its new one first, or delete the whole thing.',
      ),
    );
  });
});

describe("definingRelations", () => {
  it("is the three relations with every subtype, once each", async () => {
    const cones: Record<Uid, Uid[]> = {
      "1146": ["1726", "5396", "5683"],
      "1225": ["5020"],
      "1726": ["5396"],
    };
    const cache = { allDescendantsOf: jest.fn(async (uid) => cones[uid]) };
    await expect(definingRelations(cache)).resolves.toEqual([
      "1146",
      "1726",
      "5396",
      "5683",
      "1225",
      "5020",
    ]);
  });
});

/**
 * #1073: a change may not cut a grounded thing off from 730000. The SQL is
 * pinned by grounding-rule.e2e; here a small in-memory graph answers it, to
 * pin which things are checked, what is named and what is denied.
 */
type Edge = { uid: Uid; lh: Uid; rel: Uid; rh: Uid; coll: Uid | null };

function fakeGraph(edges: Edge[]) {
  const run = jest.fn(async (sql: string, params: unknown[]) => {
    const [uids, removing, addLh, addRel, addRh] = params as Uid[][];
    const live = edges
      .filter((e) => !(removing ?? []).includes(e.uid))
      .concat(
        (addLh ?? []).map((lh: Uid, i: number) => ({
          uid: `added${i}`,
          lh,
          rel: addRel[i],
          rh: addRh[i],
          coll: null,
        })),
      );
    const chainReaches = (start: Uid) => {
      const seen = new Set<Uid>();
      const todo = [start];
      while (todo.length) {
        const u = todo.pop()!;
        if (u === ANYTHING) return true;
        if (seen.has(u)) continue;
        seen.add(u);
        live
          .filter((e) => e.lh === u && ["1146", "1726"].includes(e.rel))
          .forEach((e) => todo.push(e.rh));
      }
      return false;
    };
    if (sql === groundingQuery) {
      return uids.map((u: Uid) => ({
        uid: u,
        exists: live.some((e) => e.lh === u || e.rh === u),
        lineage: chainReaches(u),
        grounded:
          chainReaches(u) ||
          live.some(
            (e) => e.lh === u && e.rel === "1225" && chainReaches(e.rh),
          ),
      }));
    }
    if (sql === belowQuery) {
      const down = new Set<Uid>(uids);
      let grew = true;
      while (grew) {
        grew = false;
        for (const e of live) {
          if (
            ["1146", "1726"].includes(e.rel) &&
            down.has(e.rh) &&
            !down.has(e.lh)
          ) {
            down.add(e.lh);
            grew = true;
          }
        }
      }
      const classified = live
        .filter((e) => e.rel === "1225" && down.has(e.rh))
        .map((e) => e.lh);
      return [...new Set([...down, ...classified])].map((uid) => ({ uid }));
    }
    // visibleNamesQuery: $2 null = every collection; the name is "n<uid>".
    const [cut, visible] = params as [Uid[], Uid[] | null];
    return cut
      .filter((u: Uid) =>
        edges.some(
          (e) =>
            e.lh === u &&
            GROUNDING_RELATIONS.includes(e.rel) &&
            (visible === null || visible.includes(e.coll)),
        ),
      )
      .map((u: Uid) => ({ uid: u, name: `n${u}` }));
  });
  return run;
}

// Root (10) ← Collected (11) ← Leaf (12); Fido (20) is a Leaf; Tag (13) is
// a value of Leaf. Collected's link (fact 2) is in collection 5, the rest in 1.
const OWN = "1";
const OTHER = "5";
const TREE: Edge[] = [
  { uid: "1", lh: "10", rel: "1146", rh: ANYTHING, coll: OWN },
  { uid: "2", lh: "11", rel: "1146", rh: "10", coll: OTHER },
  { uid: "3", lh: "12", rel: "1146", rh: "11", coll: OWN },
  { uid: "4", lh: "20", rel: "1225", rh: "12", coll: OWN },
  { uid: "5", lh: "13", rel: "1726", rh: "12", coll: OWN },
];
const deny = () => new Error("denied");
const touchedBy = (uid: Uid) => {
  const e = TREE.find((f) => f.uid === uid)!;
  return [{ lh_object_uid: e.lh, rel_type_uid: e.rel }];
};

describe("cutOffBy (#1073)", () => {
  it("is empty for a fact outside 1146/1726/1225, without asking", async () => {
    const run = fakeGraph(TREE);
    await expect(
      cutOffBy(run, [{ lh_object_uid: "12", rel_type_uid: "1190" }], {
        removing: ["9"],
        adding: [],
      }),
    ).resolves.toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("names the left side when its own chain is cut", async () => {
    const run = fakeGraph(TREE);
    await expect(
      cutOffBy(run, touchedBy("2"), { removing: ["2"], adding: [] }),
    ).resolves.toEqual(["11"]);
  });

  it("finds what is below a thing that stays grounded by classification", async () => {
    // Collected is also classified as Root's kind, so it stays grounded,
    // but its chain no longer reaches the root: Leaf, Tag and Fido do.
    const edges = [
      ...TREE,
      { uid: "6", lh: "11", rel: "1225", rh: "10", coll: OWN },
    ];
    await expect(
      cutOffBy(fakeGraph(edges), touchedBy("2"), {
        removing: ["2"],
        adding: [],
      }),
    ).resolves.toEqual(expect.arrayContaining(["12", "13", "20"]));
  });

  it("passes a re-parent: the new link is added in the same change", async () => {
    await expect(
      cutOffBy(fakeGraph(TREE), touchedBy("3"), {
        removing: ["3"],
        adding: [
          { lh_object_uid: "12", rel_type_uid: "1146", rh_object_uid: "10" },
        ],
      }),
    ).resolves.toEqual([]);
  });

  it("passes a thing the change removes entirely", async () => {
    await expect(
      cutOffBy(fakeGraph(TREE), touchedBy("4"), {
        removing: ["4"],
        adding: [],
      }),
    ).resolves.toEqual([]);
  });

  it("passes things that were already cut off", async () => {
    const orphaned = TREE.filter((e) => e.uid !== "1");
    await expect(
      cutOffBy(fakeGraph(orphaned), touchedBy("3"), {
        removing: ["3"],
        adding: [],
      }),
    ).resolves.toEqual([]);
  });
});

describe("assertNoneCutOff (#1073)", () => {
  it("names a thing the caller can see", async () => {
    await expect(
      assertNoneCutOff(
        fakeGraph(TREE),
        touchedBy("3"),
        { removing: ["3", "4"], adding: [] },
        { visibleCollections: [OWN] },
        deny,
      ),
    ).rejects.toThrow(
      new CutOffError(
        'This would cut "n12" off from "anything" (730000): none of its supertypes or classifications would lead there any more. Give it a new one first.',
      ),
    );
  });

  it("denies opaquely when a cut-off thing is hidden from the caller", async () => {
    await expect(
      assertNoneCutOff(
        fakeGraph(TREE),
        touchedBy("2"),
        { removing: ["2"], adding: [] },
        { visibleCollections: [OWN] },
        deny,
      ),
    ).rejects.toThrow("denied");
  });

  it("names everything for an internal caller, three at most", async () => {
    const edges = [
      ...TREE,
      { uid: "6", lh: "11", rel: "1225", rh: "10", coll: OWN },
      { uid: "7", lh: "21", rel: "1225", rh: "12", coll: OTHER },
    ];
    await expect(
      assertNoneCutOff(
        fakeGraph(edges),
        touchedBy("2"),
        { removing: ["2"], adding: [] },
        null,
        deny,
      ),
    ).rejects.toThrow(
      /^This would cut "n\d+", "n\d+", "n\d+" and 1 more off from "anything" \(730000\): none of their supertypes or classifications would lead there any more\. Give them new ones first\.$/,
    );
  });

  it("passes when nothing is cut off", async () => {
    await expect(
      assertNoneCutOff(
        fakeGraph(TREE),
        touchedBy("4"),
        { removing: ["4"], adding: [] },
        { visibleCollections: [OWN] },
        deny,
      ),
    ).resolves.toBeUndefined();
  });
});
