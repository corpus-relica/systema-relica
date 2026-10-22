import type { EntityMetadata, Position } from "../types";

type Category = EntityMetadata["category"];

/**
 * The quintessential taxonomy reduced to the view's eight compartments: role
 * and information are aspects, occurrence is a state, state is a relation
 * (via higher order relation between individual things). Siblings are listed
 * in display order. This is display structure only; it is not the backend's
 * category precedence and must not be derived from it (#1025).
 */
export const COMPARTMENT_TREE: Readonly<Record<Category, Category | null>> =
  Object.freeze({
    anything: null,
    "physical-object": "anything",
    aspect: "anything",
    relation: "anything",
    role: "aspect",
    information: "aspect",
    state: "relation",
    occurrence: "state",
  });

export const COMPARTMENT_SHAPES = ["cone", "flat", "column"] as const;
export type CompartmentShape = (typeof COMPARTMENT_SHAPES)[number];

/** The column's default plane order, bottom to top (the pre-#1399 stack). */
export const COLUMN_ORDER: readonly Category[] = Object.freeze([
  "physical-object",
  "aspect",
  "information",
  "role",
  "relation",
  "state",
  "occurrence",
  "anything",
]);

export interface CompartmentGeometry {
  /** Disc radius. */
  radius: number;
  /** Vertical distance between levels (the column: between planes). */
  spacing: number;
  /** Least distance between the rims of two discs on the same level. */
  gap: number;
  /**
   * A cone around the vertical axis, a flat tree facing the camera, or one
   * column of planes on the axis, stacked in `order`.
   */
  shape: CompartmentShape;
  /** The column's planes, bottom to top. Only the column reads it. */
  order?: readonly Category[];
}

/**
 * The horizontal axis a flat tree spreads along: perpendicular to the
 * camera's default fit direction (1, 0.65, 1) in `GraphCamera`, so the fitted
 * view sees the tree face on. Change both together.
 */
const FLAT_AXIS = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };

const childrenOf = (parent: Category) =>
  (Object.keys(COMPARTMENT_TREE) as Category[]).filter(
    (category) => COMPARTMENT_TREE[category] === parent,
  );

type Placed = Map<Category, { level: number; x: number; z: number }>;

/**
 * `anything` on the axis at the apex. Its children sit one level down, spread
 * evenly around the axis just far enough apart to keep `gap` between rims. A
 * lone child sits straight below its parent; several children sit further out
 * along their parent's direction, spread sideways by the same clearance.
 */
function cone(radius: number, gap: number): Placed {
  const clearance = 2 * radius + gap;
  const placed = new Map<
    Category,
    { level: number; x: number; z: number; angle: number }
  >([["anything", { level: 0, x: 0, z: 0, angle: 0 }]]);
  const place = (category: Category) => {
    const self = placed.get(category)!;
    const children = childrenOf(category);
    children.forEach((child, i) => {
      const level = self.level + 1;
      if (!COMPARTMENT_TREE[category]) {
        // Around the axis: n points on a circle with neighbours `clearance` apart.
        const angle = (2 * Math.PI * i) / children.length - Math.PI / 2;
        const distance =
          children.length < 2
            ? 0
            : clearance / (2 * Math.sin(Math.PI / children.length));
        placed.set(child, {
          level,
          x: distance * Math.cos(angle),
          z: distance * Math.sin(angle),
          angle,
        });
      } else if (children.length === 1) {
        placed.set(child, { ...self, level });
      } else {
        // Outward along the parent's direction, then sideways.
        const out = radius + gap / 2,
          side = (i - (children.length - 1) / 2) * clearance;
        const ux = Math.cos(self.angle),
          uz = Math.sin(self.angle);
        placed.set(child, {
          level,
          x: self.x + ux * out - uz * side,
          z: self.z + uz * out + ux * side,
          angle: self.angle,
        });
      }
      place(child);
    });
  };
  place("anything");
  return placed;
}

/**
 * A tidy tree in one vertical plane: leaves take slots `2·radius + gap` apart
 * in display order, and a parent sits centred over its children (a lone child
 * straight below its parent). The tree is centred on the axis.
 */
function flat(radius: number, gap: number): Placed {
  const clearance = 2 * radius + gap;
  const along = new Map<Category, { level: number; s: number }>();
  let slot = 0;
  const place = (category: Category, level: number): number => {
    const children = childrenOf(category);
    const s = children.length
      ? children.reduce((sum, child) => sum + place(child, level + 1), 0) /
        children.length
      : slot++ * clearance;
    along.set(category, { level, s });
    return s;
  };
  place("anything", 0);
  const values = [...along.values()].map((p) => p.s);
  const middle = (Math.min(...values) + Math.max(...values)) / 2;
  return new Map(
    [...along].map(([category, { level, s }]) => [
      category,
      {
        level,
        x: (s - middle) * FLAT_AXIS.x,
        z: (s - middle) * FLAT_AXIS.z,
      },
    ]),
  );
}

/** One plane per level on the axis, the first of `order` at the bottom. */
function column(order: readonly Category[]): Placed {
  return new Map(
    order.map((category, i) => [
      category,
      { level: order.length - 1 - i, x: 0, z: 0 },
    ]),
  );
}

/** Each compartment's centre (#1399). Levels are centred on y = 0. */
export function compartmentCentres({
  radius,
  spacing,
  gap,
  shape,
  order = COLUMN_ORDER,
}: CompartmentGeometry): Map<Category, Position> {
  const placed =
    shape === "column"
      ? column(order)
      : shape === "flat"
        ? flat(radius, gap)
        : cone(radius, gap);
  const top = Math.max(...[...placed.values()].map((p) => p.level)) / 2;
  return new Map(
    [...placed].map(([category, p]) => [
      category,
      { x: p.x, y: (top - p.level) * spacing, z: p.z },
    ]),
  );
}
