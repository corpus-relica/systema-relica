import {
  COLUMN_ORDER,
  COMPARTMENT_TREE,
  compartmentCentres,
} from "./quintessentialTree";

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

it("places each level one spacing below its parent, centred on y = 0", () => {
  const centres = compartmentCentres(geometry);
  expect([...centres.keys()].sort()).toEqual([...categories].sort());
  for (const category of categories)
    expect(centres.get(category)!.y).toBeCloseTo((1.5 - level(category)) * 72);
});

it("puts anything on the axis and its children evenly around it", () => {
  const centres = compartmentCentres(geometry);
  expect(centres.get("anything")).toMatchObject({ x: 0, z: 0 });
  const distances = (["physical-object", "aspect", "relation"] as const).map(
    (c) => Math.hypot(centres.get(c)!.x, centres.get(c)!.z),
  );
  for (const d of distances) expect(d).toBeCloseTo(distances[0]);
  expect(distances[0]).toBeGreaterThan(0);
});

it("puts a lone child straight below its parent", () => {
  const centres = compartmentCentres(geometry);
  for (const [child, parent] of [
    ["state", "relation"],
    ["occurrence", "state"],
  ] as const) {
    expect(centres.get(child)!.x).toBeCloseTo(centres.get(parent)!.x);
    expect(centres.get(child)!.z).toBeCloseTo(centres.get(parent)!.z);
  }
});

it("puts several children further out than their parent", () => {
  const centres = compartmentCentres(geometry);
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
  const centres = compartmentCentres(g);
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
    const centres = compartmentCentres({ ...geometry, shape: "column" });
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
    const centres = compartmentCentres({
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
  const centres = compartmentCentres({ ...geometry, shape: "flat" });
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
