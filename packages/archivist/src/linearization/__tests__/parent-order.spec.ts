import { linearize } from "c3-linearization";
import { orderParents, TaxonomyFactRow } from "../parent-order";
import {
  ASPECT_UID,
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  RELATION_UID,
  ROLE_UID,
  STATE_UID,
} from "../../bootstrapping";
import { Uid } from "@relica/types";

const ROOT = "730000";

let nextFact = 1;
// The counter stays a number; the fact UID a row carries is text.
const fact = (lh: Uid, rh: Uid, factNumber = nextFact++): TaxonomyFactRow => ({
  fact_uid: String(factNumber),
  lh_object_uid: lh,
  rh_object_uid: rh,
});

const lineageOf = (uid: Uid, rows: TaxonomyFactRow[]) =>
  linearize(orderParents(rows))[uid];

/** Every permutation of `items` (small inputs only). */
const permutations = <T>(items: T[]): T[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(
          (rest) => [item, ...rest],
        ),
      );

describe("orderParents (#1059)", () => {
  beforeEach(() => {
    nextFact = 1;
  });

  it("gives the same order whatever order the rows arrive in", () => {
    // child has a deep parent (via mid) and two shallow ones
    const rows = [
      fact("1", ROOT), // shallow A
      fact("2", ROOT), // shallow B
      fact("3", ROOT), // mid
      fact("4", "3"), // deep D
      fact("10", "2"), // equal depth to A, older fact: before A
      fact("10", "4"),
      fact("10", "1"),
    ];
    const expected = orderParents(rows)["10"];
    expect(expected).toEqual(["4", "2", "1"]);

    for (const order of permutations(rows)) {
      expect(orderParents(order)["10"]).toEqual(expected);
      expect(lineageOf("10", order)).toEqual(lineageOf("10", rows));
    }
  });

  it("puts the deeper parent first even when its fact UID is higher", () => {
    const rows = [
      fact("1", ROOT, 100),
      fact("2", "1", 101),
      fact("10", "1", 50), // shallow parent, older fact
      fact("10", "2", 900), // deeper parent, newer fact
    ];
    expect(orderParents(rows)["10"]).toEqual(["2", "1"]);
    expect(lineageOf("10", rows)).toEqual(["10", "2", "1", ROOT]);
  });

  it("breaks equal depth by the defining fact UID", () => {
    const rows = [
      fact("1", ROOT, 10),
      fact("2", ROOT, 11),
      fact("10", "2", 20),
      fact("10", "1", 21),
    ];
    expect(orderParents(rows)["10"]).toEqual(["2", "1"]);
  });

  it("measures the LONGEST route from the root, not the shortest", () => {
    // P reaches the root directly and via a three-step chain: depth 4.
    // Q sits under a two-step chain: depth 3. P is the more specific parent.
    const rows = [
      fact("1", ROOT),
      fact("2", "1"),
      fact("3", "2"),
      fact("50", ROOT), // P's short arm
      fact("50", "3"), // P's long arm
      fact("4", ROOT),
      fact("5", "4"),
      fact("60", "5"), // Q
      fact("10", "60", 1), // Q has the lower fact UID
      fact("10", "50", 2),
    ];
    expect(orderParents(rows)["10"]).toEqual(["50", "60"]);
  });

  describe("category first", () => {
    // the real nesting: role ⊂ aspect, occurrence ⊂ state ⊂ relation
    const roots = () => [
      fact(PHYSICAL_OBJECT_UID, ROOT),
      fact(ASPECT_UID, ROOT),
      fact(ROLE_UID, ASPECT_UID),
      fact(RELATION_UID, ROOT),
      fact(STATE_UID, RELATION_UID),
      fact(OCCURRENCE_UID, STATE_UID),
    ];

    it("puts the higher-ranked category first, even when it is shallower", () => {
      const rows = [
        ...roots(),
        fact("1", ASPECT_UID), // shallow aspect parent
        fact("2", OCCURRENCE_UID),
        fact("3", "2"), // deep occurrence parent
        fact("10", "3", 900),
        fact("10", "1", 901),
      ];
      expect(orderParents(rows)["10"]).toEqual(["1", "3"]);
      // dispatch meets the category's root first
      const lineage = lineageOf("10", rows);
      const firstRoot = lineage.find((u) =>
        [
          PHYSICAL_OBJECT_UID,
          ROLE_UID,
          ASPECT_UID,
          OCCURRENCE_UID,
          STATE_UID,
          RELATION_UID,
        ].includes(u),
      );
      expect(firstRoot).toBe(ASPECT_UID);
    });

    it("ranks a parent by its best category anywhere up its hierarchy", () => {
      // Parent 1 sits under role, so it is under aspect too and ranks as
      // role. Ranking: physical object, then role, then aspect.
      const rows = [
        ...roots(),
        fact("1", ROLE_UID), // role-side parent
        fact("2", ASPECT_UID), // aspect-only parent, deeper
        fact("3", "2"),
        fact("4", "3"),
        fact("5", PHYSICAL_OBJECT_UID), // physical-object parent
        fact("10", "4", 1),
        fact("10", "1", 2),
        fact("10", "5", 3),
      ];
      expect(orderParents(rows)["10"]).toEqual(["5", "1", "4"]);
    });

    it("falls back to depth, then fact UID, within one category", () => {
      const rows = [
        ...roots(),
        fact("1", PHYSICAL_OBJECT_UID),
        fact("2", "1"),
        fact("3", PHYSICAL_OBJECT_UID),
        fact("10", "3", 800), // same category, shallower
        fact("10", "2", 801), // same category, deeper
      ];
      expect(orderParents(rows)["10"]).toEqual(["2", "3"]);
    });

    it("ranks a parent that reaches no category root last", () => {
      const rows = [
        ...roots(),
        fact("1", ROOT),
        fact("2", "1"), // deep, but no category
        fact("3", RELATION_UID), // lowest-ranked category, shallow
        fact("10", "2", 1),
        fact("10", "3", 2),
      ];
      expect(orderParents(rows)["10"]).toEqual(["3", "2"]);
    });
  });

  it("reads fact UID 999 as lower than 1000, though '1000' sorts first as text (#30)", () => {
    const rows = [
      fact("1", ROOT, 10),
      fact("2", ROOT, 11),
      fact("10", "2", 999),
      fact("10", "1", 1000),
    ];
    expect(orderParents(rows)["10"]).toEqual(["2", "1"]);
    // And for a parent defined twice: 999 is its lowest, so it still leads.
    const twice = [
      fact("1", ROOT, 10),
      fact("2", ROOT, 11),
      fact("10", "1", 1000),
      fact("10", "2", 1001),
      fact("10", "2", 999),
    ];
    expect(orderParents(twice)["10"]).toEqual(["2", "1"]);
  });

  it("keeps a parent defined twice once, by its lowest fact UID", () => {
    const rows = [
      fact("1", ROOT, 10),
      fact("2", ROOT, 30),
      fact("10", "1", 40), // 1146
      fact("10", "2", 35),
      fact("10", "1", 20), // 1726 duplicate, lower UID
    ];
    expect(orderParents(rows)["10"]).toEqual(["1", "2"]);
  });

  it("accepts bigint columns as strings", () => {
    const rows: TaxonomyFactRow[] = [
      { fact_uid: "5", lh_object_uid: "10", rh_object_uid: ROOT },
    ];
    expect(orderParents(rows)).toEqual({ "10": [ROOT] });
  });

  it("terminates on a cycle and leaves the error to C3", () => {
    const rows = [fact("1", "2"), fact("2", "1"), fact("10", "1")];
    const graph = orderParents(rows);
    expect(graph["10"]).toEqual(["1"]);
    expect(() => linearize(graph)).toThrow();
  });
});
