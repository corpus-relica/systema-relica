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

type IndividualCategory = Exclude<Category, "role" | "anything">;

/**
 * The individuals' tree (#1400): the concepts' tree without role, since roles
 * are never instantiated, and without a compartment for `anything` (#1401),
 * since every individual is of a kind in one of the seven categories. Its
 * top level stays, empty, so every compartment is level with its twin.
 */
export const INDIVIDUAL_TREE: Readonly<Record<IndividualCategory, Category>> =
  Object.freeze({
    "physical-object": "anything",
    aspect: "anything",
    relation: "anything",
    information: "aspect",
    state: "relation",
    occurrence: "state",
  });

/**
 * Individuals in their own tree beside the concepts' tree, or every entity in
 * the one concepts' tree (the pre-#1400 view).
 */
export const TREES = ["two", "one"] as const;
export type Trees = (typeof TREES)[number];

/** A compartment of the concepts' tree or of the individuals' tree. */
export type Compartment =
  | `concept:${Category}`
  | `individual:${IndividualCategory}`;

/**
 * Which compartment an entity sits in (#1400): individuals in the
 * individuals' tree; kinds, values (nature `qualification`) and the root in
 * the concepts' tree. Pending metadata belongs to no compartment, and neither
 * does an individual that quintessential modelling has no place for (#1401):
 * a role individual, or one whose kinds reach none of the seven roots.
 */
export function compartmentOf(
  metadata: EntityMetadata | undefined,
  trees: Trees = "two",
): Compartment | undefined {
  if (!metadata) return undefined;
  if (trees === "one" || metadata.nature !== "individual")
    return `concept:${metadata.category}`;
  if (metadata.category === "role" || metadata.category === "anything")
    return undefined;
  return `individual:${metadata.category}`;
}

/** The category a compartment holds. */
export const categoryOf = (compartment: Compartment) =>
  compartment.slice(compartment.indexOf(":") + 1) as Category;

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

export interface TreesGeometry extends CompartmentGeometry {
  /** Least distance between the two trees' rims, across the view. */
  treeGap: number;
  trees: Trees;
}

/**
 * The horizontal axis a flat tree spreads along, and the two trees stand
 * along: perpendicular to the camera's default fit direction (1, 0.65, 1) in
 * `GraphCamera`, pointing to the fitted view's right, so the fitted view sees
 * the tree face on. Change both together.
 */
export const FLAT_AXIS = Object.freeze({ x: Math.SQRT1_2, z: -Math.SQRT1_2 });

/** A tree of compartments, each mapped to its parent. */
type Tree = Readonly<Partial<Record<Category, Category | null>>>;

const childrenOf = (tree: Tree, parent: Category) =>
  (Object.keys(tree) as Category[]).filter(
    (category) => tree[category] === parent,
  );

type Placed = Map<Category, { level: number; x: number; z: number }>;

/**
 * `anything` on the axis at the apex. Its children sit one level down, spread
 * evenly around the axis just far enough apart to keep `gap` between rims. A
 * lone child sits straight below its parent; several children sit further out
 * along their parent's direction, spread sideways by the same clearance.
 */
function cone(tree: Tree, radius: number, gap: number): Placed {
  const clearance = 2 * radius + gap;
  const placed = new Map<
    Category,
    { level: number; x: number; z: number; angle: number }
  >([["anything", { level: 0, x: 0, z: 0, angle: 0 }]]);
  const place = (category: Category) => {
    const self = placed.get(category)!;
    const children = childrenOf(tree, category);
    children.forEach((child, i) => {
      const level = self.level + 1;
      if (!tree[category]) {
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
function flat(tree: Tree, radius: number, gap: number): Placed {
  const clearance = 2 * radius + gap;
  const along = new Map<Category, { level: number; s: number }>();
  let slot = 0;
  const place = (category: Category, level: number): number => {
    const children = childrenOf(tree, category);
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

/**
 * Each compartment's centre in one tree, the concepts' by default (#1399).
 * Levels are centred on y = 0. A tree without role (the individuals') is laid
 * out on its own, except in the column, which keeps role's plane empty so
 * every plane stays level with its twin (#1400).
 */
export function treeCentres(
  { radius, spacing, gap, shape, order = COLUMN_ORDER }: CompartmentGeometry,
  tree: Tree = COMPARTMENT_TREE,
): Map<Category, Position> {
  const placed =
    shape === "column"
      ? column(order)
      : shape === "flat"
        ? flat(tree, radius, gap)
        : cone(tree, radius, gap);
  const top = Math.max(...[...placed.values()].map((p) => p.level)) / 2;
  return new Map(
    [...placed]
      .filter(([category]) => category in tree)
      .map(([category, p]) => [
        category,
        { x: p.x, y: (top - p.level) * spacing, z: p.z },
      ]),
  );
}

/**
 * Every compartment's centre (#1400): the individuals' tree on the fitted
 * view's left, the concepts' tree on its right, `treeGap` between their rims
 * and the pair centred on the axis. With one tree, the concepts' tree alone
 * where #1399 put it. Both trees share levels, so twins sit at one height.
 */
export function compartmentCentres(
  geometry: TreesGeometry,
): Map<Compartment, Position> {
  const concepts = treeCentres(geometry);
  if (geometry.trees === "one")
    return new Map(
      [...concepts].map(([category, p]) => [`concept:${category}`, p]),
    );
  const individuals = treeCentres(geometry, INDIVIDUAL_TREE);
  const across = (centres: Map<Category, Position>) =>
    [...centres.values()].map((p) => p.x * FLAT_AXIS.x + p.z * FLAT_AXIS.z);
  // Shift the individuals left and the concepts right until the individuals'
  // right rim is `treeGap` from the concepts' left rim, then centre the pair.
  const apart =
    Math.max(...across(individuals)) -
    Math.min(...across(concepts)) +
    2 * geometry.radius +
    geometry.treeGap;
  const middle =
    (Math.min(...across(individuals)) + Math.max(...across(concepts))) / 2;
  const shifted = (
    side: "individual" | "concept",
    centres: Map<Category, Position>,
    by: number,
  ) =>
    [...centres].map(
      ([category, p]) =>
        [
          `${side}:${category}` as Compartment,
          { x: p.x + by * FLAT_AXIS.x, y: p.y, z: p.z + by * FLAT_AXIS.z },
        ] as const,
    );
  return new Map([
    ...shifted("concept", concepts, apart / 2 - middle),
    ...shifted("individual", individuals, -apart / 2 - middle),
  ]);
}
