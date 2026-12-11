import { linearize } from "c3-linearization";
import { fallbackLineage, LineageCycleError } from "../fallback-lineage";
import {
  CATEGORY_PRECEDENCE,
  orderParents,
  TaxonomyFactRow,
} from "../parent-order";
import { PHYSICAL_OBJECT_UID, RELATION_UID } from "../../bootstrapping";
import { Uid } from "@relica/types";

const ROOT = "730000";

const fact = (lh: Uid, rh: Uid, factNumber: number): TaxonomyFactRow => ({
  fact_uid: String(factNumber),
  lh_object_uid: lh,
  rh_object_uid: rh,
});

/** Every kind comes before each of its supertypes. */
const respectsSubtypes = (lineage: Uid[], rows: TaxonomyFactRow[]) =>
  rows.every(
    (r) =>
      !lineage.includes(r.lh_object_uid) ||
      lineage.indexOf(r.lh_object_uid) < lineage.indexOf(r.rh_object_uid),
  );

const firstRoot = (lineage: Uid[]) =>
  lineage.find((u) => CATEGORY_PRECEDENCE.includes(u));

/**
 * Two equipment parents at the same depth, ordered by their defining fact
 * UIDs, which two kinds state in opposite orders (Gellish 2020's 100032
 * crystalliser under 520201 separator and 100084 heat transfer equipment).
 */
const EQUIPMENT = [
  fact(PHYSICAL_OBJECT_UID, ROOT, 1),
  fact("10", PHYSICAL_OBJECT_UID, 2), // equipment item
  fact("11", "10", 3), // process equipment item
  fact("12", "10", 4), // mechanical equipment item
  fact("20", "11", 10), // separator: process first (fact 10) …
  fact("20", "12", 20),
  fact("21", "12", 5), // heat transfer equipment: … mechanical first (fact 5)
  fact("21", "11", 15),
  fact("30", "20", 30), // crystalliser, under both
  fact("30", "21", 31),
];

/**
 * A relation lattice (Gellish 2020's 4838 qualitative bounding of an
 * aspect): one parent reaches "binary relation between kinds" by the longer
 * route, the other "conceptual correlation", so their lineages order the two
 * the other way round.
 */
const BOUNDING = [
  fact(RELATION_UID, ROOT, 1),
  fact("40", RELATION_UID, 2), // binary relation between kinds (5937)
  fact("41", RELATION_UID, 3), // conceptual correlation (2066)
  fact("42", "40", 4), // a deeper relation between kinds
  fact("43", "41", 5), // qualitative correlation (2067)
  fact("50", "42", 6), // 5832: via 42, so 40 before 41
  fact("50", "41", 7),
  fact("51", "43", 8), // 6094: via 43, so 41 before 40
  fact("51", "40", 9),
  fact("60", "50", 10), // 4838, under both
  fact("60", "51", 11),
  fact("61", "60", 12), // 4917, below it
];

describe("fallbackLineage (#46)", () => {
  it.each([
    ["equipment", EQUIPMENT, "30"],
    ["bounding", BOUNDING, "60"],
    ["below a conflict", BOUNDING, "61"],
  ])(
    "orders a kind C3 can't (%s): the kind first, subtypes before supertypes",
    (_name, rows, uid) => {
      const graph = orderParents(rows);
      expect(() => linearize(graph)).toThrow(
        "cannot find C3-linearization for input",
      );
      const lineage = fallbackLineage(uid, graph);
      expect(lineage[0]).toBe(uid);
      expect(new Set(lineage).size).toBe(lineage.length);
      expect(lineage[lineage.length - 1]).toBe(ROOT);
      expect(respectsSubtypes(lineage, rows)).toBe(true);
    },
  );

  it("follows Relica's parent order where nothing forces another", () => {
    expect(fallbackLineage("30", orderParents(EQUIPMENT))).toEqual([
      "30",
      "20",
      "21",
      "11",
      "12",
      "10",
      PHYSICAL_OBJECT_UID,
      ROOT,
    ]);
    expect(fallbackLineage("61", orderParents(BOUNDING))).toEqual([
      "61",
      "60",
      "50",
      "42",
      "51",
      "40",
      "43",
      "41",
      RELATION_UID,
      ROOT,
    ]);
  });

  it("puts the kind's category root first among the roots", () => {
    // A kind under a physical object and a relation: physical object ranks first.
    const rows = [
      ...EQUIPMENT,
      ...BOUNDING.filter((r) => r.lh_object_uid !== "61"),
      fact("70", "60", 40),
      fact("70", "30", 41),
    ];
    const graph = orderParents(rows);
    expect(graph["70"][0]).toBe("30");
    expect(firstRoot(fallbackLineage("70", graph))).toBe(PHYSICAL_OBJECT_UID);
  });

  it("gives the same lineage whatever order the rows come in", () => {
    const expected = fallbackLineage("61", orderParents(BOUNDING));
    for (const rows of [
      [...BOUNDING].reverse(),
      [...BOUNDING.slice(5), ...BOUNDING.slice(0, 5)],
      [...BOUNDING].sort((a, b) =>
        a.rh_object_uid.localeCompare(b.rh_object_uid),
      ),
    ]) {
      expect(fallbackLineage("61", orderParents(rows))).toEqual(expected);
    }
  });

  it("agrees with C3 where C3 has an answer", () => {
    const diamond = [
      fact("1", ROOT, 1),
      fact("2", ROOT, 2),
      fact("3", "1", 3),
      fact("3", "2", 4),
      fact("4", "3", 5),
      fact("4", "2", 6),
    ];
    const graph = orderParents(diamond);
    for (const uid of ["3", "4"]) {
      expect(fallbackLineage(uid, graph)).toEqual(linearize(graph)[uid]);
    }
  });

  it("refuses a kind on a cycle, and one below a cycle", () => {
    const rows = [
      fact("1", ROOT, 1),
      fact("2", "3", 2),
      fact("3", "2", 3),
      fact("4", "2", 4),
    ];
    const graph = orderParents(rows);
    expect(() => fallbackLineage("2", graph)).toThrow(LineageCycleError);
    expect(() => fallbackLineage("4", graph)).toThrow(LineageCycleError);
  });

  it("gives a kind with no parents itself alone", () => {
    expect(fallbackLineage(ROOT, orderParents([]))).toEqual([ROOT]);
  });
});
