import { PerspectiveCamera, Vector3 } from "three";
import {
  COLUMN_ORDER,
  COMPARTMENT_TREE,
  FLAT_AXIS,
  INDIVIDUAL_TREE,
  categoryOf,
  compartmentCentres,
  compartmentOf,
  treeCentres,
  type Compartment,
} from "./quintessentialTree";
import type { EntityMetadata, Position } from "../types";

const geometry = {
  radius: 42,
  spacing: 72,
  gap: 12,
  shape: "cone",
} as const;
const categories = Object.keys(COMPARTMENT_TREE) as Array<
  keyof typeof COMPARTMENT_TREE
>;
const level = (category: keyof typeof COMPARTMENT_TREE): number => {
  const parent = COMPARTMENT_TREE[category];
  return parent ? level(parent) + 1 : 0;
};

it("follows the quintessential taxonomy, not category precedence", () => {
  expect(COMPARTMENT_TREE).toEqual({
    anything: null,
    "physical-object": "anything",
    aspect: "anything",
    relation: "anything",
    role: "aspect",
    information: "aspect",
    state: "relation",
    occurrence: "state",
  });
});

describe("two trees (#1400)", () => {
  const natures = ["kind", "individual", "qualification", "anything"] as const;
  const individualLevel = (category: keyof typeof INDIVIDUAL_TREE): number => {
    const parent = INDIVIDUAL_TREE[category];
    return parent ? individualLevel(parent) + 1 : 0;
  };

  it("gives individuals the concepts' tree without role", () => {
    expect(INDIVIDUAL_TREE).toEqual({
      anything: null,
      "physical-object": "anything",
      aspect: "anything",
      relation: "anything",
      information: "aspect",
      state: "relation",
      occurrence: "state",
    });
    // Each individual compartment sits at its twin's level.
    for (const category of Object.keys(INDIVIDUAL_TREE) as Array<
      keyof typeof INDIVIDUAL_TREE
    >) {
      expect(INDIVIDUAL_TREE[category]).toBe(COMPARTMENT_TREE[category]);
      expect(individualLevel(category)).toBe(level(category));
    }
  });

  it.each(
    natures.flatMap((nature) =>
      categories.map((category) => ({ nature, category })),
    ),
  )("puts a $nature of category $category in its nature's tree", (m) => {
    const metadata = { uid: 1, ...m } as EntityMetadata;
    const expected =
      m.nature !== "individual"
        ? `concept:${m.category}`
        : m.category === "role"
          ? "individual:anything"
          : `individual:${m.category}`;
    expect(compartmentOf(metadata)).toBe(expected);
    expect(compartmentOf(metadata, "two")).toBe(expected);
    expect(categoryOf(compartmentOf(metadata)!)).toBe(
      m.nature === "individual" && m.category === "role"
        ? "anything"
        : m.category,
    );
    // One tree: everything in the concepts' tree, role included.
    expect(compartmentOf(metadata, "one")).toBe(`concept:${m.category}`);
  });

  it("puts a role individual in the individuals' anything", () => {
    expect(
      compartmentOf({ uid: 1, nature: "individual", category: "role" }),
    ).toBe("individual:anything");
  });

  it("puts pending metadata in no compartment", () => {
    expect(compartmentOf(undefined)).toBeUndefined();
    expect(compartmentOf(undefined, "one")).toBeUndefined();
  });
});

it("places each level one spacing below its parent, centred on y = 0", () => {
  const centres = treeCentres(geometry);
  expect([...centres.keys()].sort()).toEqual([...categories].sort());
  for (const category of categories)
    expect(centres.get(category)!.y).toBeCloseTo((1.5 - level(category)) * 72);
});

it("puts anything on the axis and its children evenly around it", () => {
  const centres = treeCentres(geometry);
  expect(centres.get("anything")).toMatchObject({ x: 0, z: 0 });
  const distances = (["physical-object", "aspect", "relation"] as const).map(
    (c) => Math.hypot(centres.get(c)!.x, centres.get(c)!.z),
  );
  for (const d of distances) expect(d).toBeCloseTo(distances[0]);
  expect(distances[0]).toBeGreaterThan(0);
});

it("puts a lone child straight below its parent", () => {
  const centres = treeCentres(geometry);
  for (const [child, parent] of [
    ["state", "relation"],
    ["occurrence", "state"],
  ] as const) {
    expect(centres.get(child)!.x).toBeCloseTo(centres.get(parent)!.x);
    expect(centres.get(child)!.z).toBeCloseTo(centres.get(parent)!.z);
  }
});

it("puts several children further out than their parent", () => {
  const centres = treeCentres(geometry);
  const out = (c: keyof typeof COMPARTMENT_TREE) =>
    Math.hypot(centres.get(c)!.x, centres.get(c)!.z);
  expect(out("role")).toBeGreaterThan(out("aspect"));
  expect(out("information")).toBeGreaterThan(out("aspect"));
  expect(out("role")).toBeCloseTo(out("information"));
});

it.each(
  (["cone", "flat"] as const).flatMap((shape) =>
    [
      { radius: 42, spacing: 72, gap: 12 },
      { radius: 25, spacing: 12, gap: 0 },
      { radius: 100, spacing: 50, gap: 40 },
    ].map((g) => ({ ...g, shape })),
  ),
)("keeps the gap between discs on the same level (%o)", (g) => {
  const centres = treeCentres(g);
  for (const a of categories)
    for (const b of categories) {
      if (a >= b || level(a) !== level(b)) continue;
      const p = centres.get(a)!,
        q = centres.get(b)!;
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(
        2 * g.radius + g.gap - 1e-9,
      );
    }
});

describe("column", () => {
  it("stacks the default order on the axis, physical object at the bottom", () => {
    const centres = treeCentres({ ...geometry, shape: "column" });
    COLUMN_ORDER.forEach((category, i) =>
      expect(centres.get(category)).toEqual({
        x: 0,
        y: (i - 3.5) * 72,
        z: 0,
      }),
    );
  });

  it("stacks a given order, its first plane at the bottom", () => {
    const order = [...COLUMN_ORDER].reverse();
    const centres = treeCentres({
      ...geometry,
      spacing: 24,
      shape: "column",
      order,
    });
    expect(centres.get("anything")!.y).toBeCloseTo(-84);
    expect(centres.get("physical-object")!.y).toBeCloseTo(84);
  });
});

describe("flat", () => {
  const centres = treeCentres({ ...geometry, shape: "flat" });
  // Perpendicular to GraphCamera's default fit direction (1, 0.65, 1).
  const across = (c: keyof typeof COMPARTMENT_TREE) =>
    (centres.get(c)!.x - centres.get(c)!.z) / Math.SQRT2;

  it("lies in one vertical plane facing the default camera", () => {
    for (const c of categories)
      expect(centres.get(c)!.x + centres.get(c)!.z).toBeCloseTo(0);
  });

  it("keeps the same levels as the cone", () => {
    for (const c of categories)
      expect(centres.get(c)!.y).toBeCloseTo((1.5 - level(c)) * 72);
  });

  it("centres a parent over its children, a lone child straight below", () => {
    expect(across("aspect")).toBeCloseTo(
      (across("role") + across("information")) / 2,
    );
    expect(across("anything")).toBeCloseTo(
      (across("physical-object") + across("aspect") + across("relation")) / 3,
    );
    expect(across("state")).toBeCloseTo(across("relation"));
    expect(across("occurrence")).toBeCloseTo(across("state"));
  });

  it("orders siblings as listed and centres the tree on the axis", () => {
    expect(across("physical-object")).toBeLessThan(across("aspect"));
    expect(across("aspect")).toBeLessThan(across("relation"));
    expect(across("role")).toBeLessThan(across("information"));
    const all = categories.map(across);
    expect(Math.min(...all) + Math.max(...all)).toBeCloseTo(0);
  });
});

describe("side by side (#1400)", () => {
  // Distance along FLAT_AXIS: to the fitted view's right.
  const across = (p: Position) => p.x * FLAT_AXIS.x + p.z * FLAT_AXIS.z;
  const individualCategories = Object.keys(INDIVIDUAL_TREE) as Array<
    keyof typeof INDIVIDUAL_TREE
  >;
  const cases = (["cone", "flat", "column"] as const).flatMap((shape) =>
    [
      { radius: 42, spacing: 72, gap: 12, treeGap: 42 },
      { radius: 25, spacing: 12, gap: 0, treeGap: 0 },
      { radius: 100, spacing: 50, gap: 40, treeGap: 7 },
    ].map((g) => ({ ...g, shape, trees: "two" as const })),
  );

  it("points FLAT_AXIS to the right of GraphCamera's default fit view", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(1, 0.65, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    expect(right.x).toBeCloseTo(FLAT_AXIS.x);
    expect(right.y).toBeCloseTo(0);
    expect(right.z).toBeCloseTo(FLAT_AXIS.z);
  });

  it.each(cases)(
    "puts the individuals left of the concepts, treeGap apart ($shape, radius $radius, treeGap $treeGap)",
    (g) => {
      const centres = compartmentCentres(g);
      expect([...centres.keys()].sort()).toEqual(
        [
          ...categories.map((c) => `concept:${c}`),
          ...individualCategories.map((c) => `individual:${c}`),
        ].sort(),
      );
      expect(centres.has("individual:role" as Compartment)).toBe(false);
      const side = (prefix: string) =>
        [...centres]
          .filter(([key]) => key.startsWith(prefix))
          .map(([, p]) => across(p));
      const individualsRight = Math.max(...side("individual:")) + g.radius,
        conceptsLeft = Math.min(...side("concept:")) - g.radius;
      expect(conceptsLeft - individualsRight).toBeCloseTo(g.treeGap);
      // The pair is centred on the axis.
      expect(
        Math.min(...side("individual:")) -
          g.radius +
          Math.max(...side("concept:")) +
          g.radius,
      ).toBeCloseTo(0);
    },
  );

  it.each(cases)(
    "keeps every twin at its concept's height ($shape, radius $radius, treeGap $treeGap)",
    (g) => {
      const centres = compartmentCentres(g);
      for (const c of individualCategories)
        expect(centres.get(`individual:${c}`)!.y).toBeCloseTo(
          centres.get(`concept:${c}`)!.y,
        );
    },
  );

  it.each(cases)(
    "moves each tree only across the view ($shape, radius $radius, treeGap $treeGap)",
    (g) => {
      const centres = compartmentCentres(g);
      for (const [prefix, tree] of [
        ["concept", treeCentres(g)],
        ["individual", treeCentres(g, INDIVIDUAL_TREE)],
      ] as const) {
        const shifts = [...tree].map(([category, p]) => {
          const q = centres.get(`${prefix}:${category}` as Compartment)!;
          expect(q.y).toBe(p.y);
          const d = { x: q.x - p.x, z: q.z - p.z };
          // No movement toward or away from the camera.
          expect(d.x * FLAT_AXIS.z - d.z * FLAT_AXIS.x).toBeCloseTo(0);
          return d.x * FLAT_AXIS.x + d.z * FLAT_AXIS.z;
        });
        for (const shift of shifts) expect(shift).toBeCloseTo(shifts[0]);
      }
    },
  );

  it("lays the individuals' tree out without role, a lone child below its parent", () => {
    const cone = treeCentres(geometry, INDIVIDUAL_TREE);
    expect(cone.has("role")).toBe(false);
    expect(cone.get("information")!.x).toBeCloseTo(cone.get("aspect")!.x);
    expect(cone.get("information")!.z).toBeCloseTo(cone.get("aspect")!.z);
    const flat = treeCentres({ ...geometry, shape: "flat" }, INDIVIDUAL_TREE);
    expect(across(flat.get("information")!)).toBeCloseTo(
      across(flat.get("aspect")!),
    );
    // Three leaves, not four: the tree is narrower than the concepts'.
    const width = (centres: Map<string, Position>) => {
      const all = [...centres.values()].map(across);
      return Math.max(...all) - Math.min(...all);
    };
    expect(width(flat)).toBeCloseTo((2 * 42 + 12) * 2);
    expect(width(treeCentres({ ...geometry, shape: "flat" }))).toBeCloseTo(
      (2 * 42 + 12) * 3,
    );
  });

  it("leaves role's plane empty in the individuals' column", () => {
    const column = { ...geometry, spacing: 24, shape: "column" } as const;
    const individuals = treeCentres(column, INDIVIDUAL_TREE);
    expect(individuals.has("role")).toBe(false);
    const concepts = treeCentres(column);
    for (const [category, p] of individuals)
      expect(p).toEqual(concepts.get(category));
  });

  it("puts the one tree where #1399 put it", () => {
    for (const shape of ["cone", "flat", "column"] as const) {
      const g = { ...geometry, shape, treeGap: 42, trees: "one" as const };
      expect(compartmentCentres(g)).toEqual(
        new Map(
          [...treeCentres(g)].map(([category, p]) => [
            `concept:${category}`,
            p,
          ]),
        ),
      );
    }
  });
});
