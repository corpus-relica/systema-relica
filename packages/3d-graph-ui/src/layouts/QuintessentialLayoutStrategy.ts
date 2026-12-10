import {
  ANYTHING,
  ASPECT,
  INFORMATION,
  OCCURRENCE,
  PHYSICAL_OBJECT,
  RELATION,
  ROLE,
  STATE,
  type Uid,
} from "@relica/types";
import type { EdgeData, EntityMetadata, Position } from "../types";
import { CATEGORY_COLORS, entityAppearance } from "./entityAppearance";
import PlaneSolver from "./PlaneSolver";
import {
  COLUMN_ORDER,
  COMPARTMENT_SHAPES,
  TREES,
  categoryOf,
  compartmentCentres,
  compartmentOf,
  type Compartment,
  type CompartmentShape,
  type Trees,
} from "./quintessentialTree";
import {
  INDIVIDUAL_MODES,
  bandOf,
  cylinderHeight,
  heightOf,
  type IndividualMode,
} from "./quintessentialHeight";
import type {
  LayoutBounds,
  LayoutChange,
  LayoutContext,
  LayoutDefinition,
  LayoutGuide,
  LayoutOutputWriter,
  LayoutStrategy,
} from "./types";

type Category = EntityMetadata["category"];
const ROOTS: Readonly<Record<Category, Uid>> = Object.freeze({
  "physical-object": PHYSICAL_OBJECT,
  aspect: ASPECT,
  information: INFORMATION,
  role: ROLE,
  relation: RELATION,
  state: STATE,
  occurrence: OCCURRENCE,
  anything: ANYTHING,
});
const ORDER = Object.freeze(Object.keys(ROOTS) as Category[]);
/**
 * The concepts' compartments, then the individuals' (which have no role and
 * no `anything`).
 */
const COMPARTMENTS: readonly Compartment[] = Object.freeze([
  ...ORDER.map((category) => `concept:${category}` as const),
  ...ORDER.filter(
    (category) => category !== "role" && category !== "anything",
  ).map((category) => `individual:${category}` as Compartment),
]);
export interface QuintessentialOptions {
  radius: number;
  spacing: number;
  gap: number;
  shape: CompartmentShape;
  /** The column's planes, bottom to top; the tree shapes ignore it. */
  order: readonly Category[];
  /** Individuals in their own tree beside the concepts', or one tree (#1400). */
  trees: Trees;
  /** Least distance between the two trees' rims. */
  treeGap: number;
  /**
   * Where individuals stand in their cylinders (#1401). With one tree they
   * share their kinds' cylinders, so they always stand at their kind's height.
   */
  individuals: IndividualMode;
  nodeScale: number;
}
/** The cylinders' walls are faint, so the nodes inside stay readable. */
const WALL_OPACITY = 0.015;
/**
 * Edges between compartments are drawn faint (#1401); the renderer draws one
 * fully while either end is hovered or selected.
 */
const CROSSING_OPACITY = 0.2;
/** A sphere around every compartment's cylinder, with room for node extent. */
function treeBounds(
  centres: ReadonlyMap<Compartment, Position>,
  radius: number,
  height: number,
  extent: number,
): LayoutBounds {
  const all = [...centres.values()];
  const mid = (pick: (p: Position) => number, pad: number) =>
    (Math.min(...all.map(pick)) - pad + Math.max(...all.map(pick)) + pad) / 2;
  const center = {
    x: mid((p) => p.x, radius),
    y: mid((p) => p.y, 0),
    z: mid((p) => p.z, radius),
  };
  return {
    center,
    radius:
      Math.max(
        ...all.map((p) =>
          Math.hypot(
            Math.hypot(p.x - center.x, p.z - center.z) + radius,
            Math.abs(p.y - center.y) + height / 2,
          ),
        ),
      ) + extent,
  };
}
export const quintessentialDefinition: LayoutDefinition<QuintessentialOptions> =
  {
    name: "quintessential",
    parseOptions(input) {
      const value = input ?? {};
      if (
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.getPrototypeOf(value) !== Object.prototype
      )
        throw new TypeError("Expected quintessential options");
      const options = value as Record<string, unknown>;
      if (
        Object.keys(options).some(
          (key) =>
            ![
              "radius",
              "spacing",
              "gap",
              "shape",
              "order",
              "trees",
              "treeGap",
              "individuals",
              "nodeScale",
            ].includes(key),
        )
      )
        throw new TypeError("Unknown quintessential option");
      const shape = options.shape ?? "cone";
      if (!COMPARTMENT_SHAPES.includes(shape as CompartmentShape))
        throw new TypeError("Invalid quintessential shape");
      const radius = options.radius ?? 42,
        // Eight planes stack closer than four levels.
        spacing = options.spacing ?? (shape === "column" ? 24 : 72),
        gap = options.gap ?? 12,
        order = options.order ?? COLUMN_ORDER,
        trees = options.trees ?? "two",
        individuals = options.individuals ?? "kind",
        nodeScale = options.nodeScale ?? 1;
      if (!TREES.includes(trees as Trees))
        throw new TypeError("Invalid quintessential trees");
      if (!INDIVIDUAL_MODES.includes(individuals as IndividualMode))
        throw new TypeError("Invalid quintessential individuals");
      if (
        !Array.isArray(order) ||
        order.length !== 8 ||
        new Set(order).size !== 8 ||
        order.some((category) => !ORDER.includes(category))
      )
        throw new TypeError(
          "Plane order must contain each category exactly once",
        );
      if (
        ![radius, spacing, nodeScale].every(
          (n) =>
            typeof n === "number" &&
            Number.isFinite(n) &&
            Math.fround(n) > 0 &&
            Number.isFinite(Math.fround(n)),
        )
      )
        throw new RangeError("Invalid quintessential size");
      // The trees stand a disc radius apart unless told otherwise.
      const treeGap = options.treeGap ?? radius;
      const distance = (n: unknown): n is number =>
        typeof n === "number" &&
        Number.isFinite(n) &&
        n >= 0 &&
        Number.isFinite(Math.fround(n));
      if (!distance(gap)) throw new RangeError("Invalid quintessential gap");
      if (!distance(treeGap))
        throw new RangeError("Invalid quintessential tree gap");
      const r = radius as number,
        s = spacing as number,
        scale = nodeScale as number;
      const extent = 1.618 * scale;
      if (
        Math.fround(r) <= Math.fround(extent) ||
        !Number.isFinite(
          Math.fround(
            treeBounds(
              compartmentCentres({
                radius: r,
                spacing: s,
                gap,
                shape: shape as CompartmentShape,
                order: order as Category[],
                trees: trees as Trees,
                treeGap,
              }),
              r,
              cylinderHeight(s),
              extent,
            ).radius,
          ),
        )
      )
        throw new RangeError("Invalid quintessential bounds");
      return {
        radius: r,
        spacing: s,
        gap,
        shape: shape as CompartmentShape,
        order: [...(order as Category[])],
        trees: trees as Trees,
        treeGap,
        individuals: trees === "one" ? "kind" : (individuals as IndividualMode),
        nodeScale: scale,
      };
    },
    create: (options) => new QuintessentialLayoutStrategy(options),
  };

export default class QuintessentialLayoutStrategy implements LayoutStrategy {
  private context!: LayoutContext;
  private planes = new Map<Compartment, PlaneSolver>();
  // Undefined is pending metadata, not the valid compartment `anything`.
  private membership = new Map<Uid, Compartment | undefined>();
  private pending = new Map<Uid, Position>();
  private seeds = new Map<Uid, Position>();
  private edges = new Map<Uid, Readonly<EdgeData>>();
  private incident = new Map<Uid, Set<Uid>>();
  private crossingEdges = new Map<Uid, Readonly<EdgeData>>();
  private crossingDegree = new Map<Uid, number>();
  private coupledPlanes = new Set<PlaneSolver>();
  private edgePlanes = new Map<Uid, Compartment>();
  /** Each placed node's height above its compartment's centre (#1401). */
  private heights = new Map<Uid, number>();
  private readonly band: number;
  private dirty = true;
  private pendingDirty = true;
  private sceneDirty = true;
  private readonly bounds: LayoutBounds;
  private readonly guides: readonly LayoutGuide[];

  constructor(private options: QuintessentialOptions) {
    const extent = 1.618 * options.nodeScale;
    const centres = compartmentCentres(options);
    const height = cylinderHeight(options.spacing);
    this.band = bandOf(options.spacing, extent);
    this.bounds = treeBounds(centres, options.radius, height, extent);
    this.guides = COMPARTMENTS.filter((compartment) =>
      centres.has(compartment),
    ).map((compartment) => {
      const centre = centres.get(compartment)!,
        category = categoryOf(compartment);
      this.planes.set(
        compartment,
        new PlaneSolver(
          centre,
          // The roots are kinds (and `anything`): only the concepts' tree has them.
          compartment.startsWith("concept:") ? ROOTS[category] : null,
          options.radius - extent,
          options.nodeScale,
          // Free individuals find their own heights inside the band.
          compartment.startsWith("individual:") &&
          options.individuals === "force"
            ? this.band
            : null,
        ),
      );
      const points = Array.from({ length: 64 }, (_, i) => ({
        x: centre.x + options.radius * Math.cos((i * Math.PI) / 32),
        y: centre.y,
        z: centre.z + options.radius * Math.sin((i * Math.PI) / 32),
      }));
      points.push({ ...points[0] });
      return {
        id: `quintessential:${compartment}`,
        points,
        color: CATEGORY_COLORS[category],
        opacity: 0.25,
        tube: {
          center: centre,
          radius: options.radius,
          height,
          wallOpacity: WALL_OPACITY,
        },
      };
    });
  }
  initialize(context: LayoutContext) {
    this.context = context;
    this.seeds = new Map(context.seeds);
    this.update({
      graph: true,
      labels: true,
      theme: true,
      metadata: [],
      anchors: new Map(),
    });
    this.seeds.clear();
  }
  private position(uid: Uid) {
    const compartment = this.membership.get(uid);
    return compartment
      ? this.planes.get(compartment)!.position(uid)
      : this.pending.get(uid);
  }
  private safeSeed(seed?: Position): Position {
    if (!seed || ![seed.x, seed.y, seed.z].every(Number.isFinite))
      return { ...this.bounds.center };
    const { center, radius } = this.bounds;
    const d = {
      x: seed.x - center.x,
      y: seed.y - center.y,
      z: seed.z - center.z,
    };
    const length = Math.hypot(d.x, d.y, d.z);
    const factor = length > radius ? radius / length : 1;
    return {
      x: center.x + d.x * factor,
      y: center.y + d.y * factor,
      z: center.z + d.z * factor,
    };
  }
  private indexEdge(edge: Readonly<EdgeData>, add: boolean) {
    for (const uid of new Set([edge.source, edge.target])) {
      if (add) {
        let facts = this.incident.get(uid);
        if (!facts) this.incident.set(uid, (facts = new Set()));
        facts.add(edge.id);
      } else {
        const facts = this.incident.get(uid);
        facts?.delete(edge.id);
        if (!facts?.size) this.incident.delete(uid);
      }
    }
  }
  update(change: LayoutChange) {
    this.dirty = true;
    if (!change.graph && !change.metadata.length) return false;
    let physical = false;
    const affectedEdges = new Set<Uid>();
    // Full final-graph scan only at a graph batch boundary; metadata-only updates
    // use incident IDs. Unchanged solvers/bodies/springs are retained.
    if (change.graph) {
      for (const [uid, old] of this.edges) {
        const next = this.context.edges.get(uid);
        if (
          !next ||
          old.source !== next.source ||
          old.target !== next.target ||
          old.type !== next.type
        ) {
          this.indexEdge(old, false);
          this.edges.delete(uid);
          affectedEdges.add(uid);
        }
      }
      for (const [uid, edge] of this.context.edges) {
        if (!this.edges.has(uid)) {
          this.edges.set(uid, { ...edge });
          this.indexEdge(edge, true);
          affectedEdges.add(uid);
        }
      }
    }
    for (const plane of this.planes.values()) plane.beginUpdate();
    try {
      const uids = change.graph
        ? new Set([...this.membership.keys(), ...this.context.nodes.keys()])
        : new Set(change.metadata);
      for (const uid of uids) {
        const exists = this.context.nodes.has(uid);
        if (!exists && !this.membership.has(uid)) continue;
        const compartment = exists
          ? compartmentOf(this.context.metadata.get(uid), this.options.trees)
          : undefined;
        const old = this.membership.get(uid);
        if (exists && this.membership.has(uid) && compartment === old) continue;
        const seed = this.position(uid) ?? this.seeds.get(uid);
        // A move to another category or tree keeps the node's offset from its
        // compartment centre.
        const offset = old ? this.planes.get(old)!.local(uid) : undefined;
        if (old) {
          this.planes.get(old)!.remove(uid);
          this.heights.delete(uid);
          physical = true;
        }
        this.pending.delete(uid);
        this.membership.delete(uid);
        this.pendingDirty = true;
        for (const id of this.incident.get(uid) ?? []) affectedEdges.add(id);
        if (!exists) continue;
        this.membership.set(uid, compartment);
        if (compartment) {
          const anchor = change.anchors.get(uid);
          const plane = this.planes.get(compartment)!;
          plane.add(
            uid,
            offset
              ? {
                  x: plane.center.x + offset.x,
                  y: plane.center.y,
                  z: plane.center.z + offset.z,
                }
              : seed
                ? this.safeSeed(seed)
                : undefined,
            anchor !== undefined && this.membership.get(anchor) === compartment
              ? anchor
              : undefined,
          );
          physical = true;
        } else this.pending.set(uid, this.safeSeed(seed));
      }
      for (const uid of affectedEdges) {
        const edge = this.edges.get(uid);
        const source = edge && this.membership.get(edge.source);
        const target = edge && this.membership.get(edge.target);
        const compartment =
          edge && edge.source !== edge.target && source && source === target
            ? source
            : undefined;
        const crossing = this.crossingEdges.get(uid);
        if (crossing) {
          this.wakeEndpoints(crossing);
          this.crossingEdges.delete(uid);
          physical = true;
        }
        if (edge && source && target && source !== target) {
          this.crossingEdges.set(uid, edge);
          this.wakeEndpoints(edge);
          physical = true;
        }
        const old = this.edgePlanes.get(uid);
        if (old && old !== compartment) {
          physical = this.planes.get(old)!.removeEdge(uid) || physical;
          this.edgePlanes.delete(uid);
        }
        if (compartment && edge) {
          physical = this.planes.get(compartment)!.upsertEdge(edge) || physical;
          this.edgePlanes.set(uid, compartment);
        }
      }
      // Heights follow depths, which may change with no change of
      // compartment, and a new depth may re-space a whole cylinder.
      physical = this.standByDepth() || physical;
    } finally {
      for (const plane of this.planes.values()) plane.endUpdate();
    }
    if (affectedEdges.size) {
      this.crossingDegree.clear();
      this.coupledPlanes.clear();
      for (const edge of this.crossingEdges.values()) {
        for (const uid of [edge.source, edge.target]) {
          this.crossingDegree.set(uid, (this.crossingDegree.get(uid) ?? 0) + 1);
          this.coupledPlanes.add(this.planes.get(this.membership.get(uid)!)!);
        }
      }
    }
    return physical;
  }
  /**
   * Kinds, values and roots stand by their depth below their category root
   * (#1401): the root at the top of its cylinder, the deepest shown at the
   * floor. Individuals stand as their mode says. A thing of unknown depth
   * stands at mid-height.
   */
  private standByDepth() {
    const scales = new Map<Compartment, number>();
    for (const [uid, compartment] of this.membership) {
      const metadata = this.context.metadata.get(uid);
      if (
        !compartment ||
        metadata?.nature === "individual" ||
        metadata?.depth === undefined
      )
        continue;
      scales.set(
        compartment,
        Math.max(scales.get(compartment) ?? 0, metadata.depth),
      );
    }
    let moved = false;
    for (const [uid, compartment] of this.membership) {
      if (!compartment) continue;
      const metadata = this.context.metadata.get(uid);
      const scale =
        metadata?.nature === "individual"
          ? this.kindScale(compartment, scales)
          : scales.get(compartment);
      const height =
        metadata?.depth === undefined || scale === undefined
          ? 0
          : heightOf(metadata.depth, scale, this.band);
      if (this.heights.get(uid) === height) continue;
      this.heights.set(uid, height);
      this.planes.get(compartment)!.setHeight(uid, height);
      moved = true;
    }
    return moved;
  }
  /**
   * The scale an individual stands on at its kind's height: its kinds'
   * cylinder's, whether or not its kind is shown, since its depth is its
   * deepest kind's. None at mid-height (flat), or with no kind shown in that
   * cylinder.
   */
  private kindScale(
    compartment: Compartment,
    scales: ReadonlyMap<Compartment, number>,
  ) {
    if (this.options.individuals !== "kind") return undefined;
    return scales.get(`concept:${categoryOf(compartment)}`);
  }
  private wakeEndpoints(edge: Readonly<EdgeData>) {
    for (const uid of [edge.source, edge.target]) {
      const compartment = this.membership.get(uid);
      if (compartment) this.planes.get(compartment)!.wake();
    }
  }
  step(_deltaSeconds: number) {
    let changed = false,
      stable = true;
    // Sample every endpoint before stepping any plane: plane iteration order
    // must not bias alignment. Only XZ is coupled; heights come from depth
    // and the individuals' mode, never from these pulls (#1025, #1401).
    // Ends align their offsets from their own compartment centres, so a pull
    // never drags a node toward a neighbouring compartment (#1399), and an
    // individual lines up with its kind across the trees (#1400).
    const coupledAwake = [...this.coupledPlanes].some((plane) => plane.awake);
    for (const plane of this.planes.values()) plane.clearHorizontalForces();
    if (coupledAwake) {
      for (const edge of this.crossingEdges.values()) {
        const source = this.planes
            .get(this.membership.get(edge.source)!)!
            .local(edge.source)!,
          target = this.planes
            .get(this.membership.get(edge.target)!)!
            .local(edge.target)!;
        // Bound each node's combined spring strength, including parallel facts.
        // Alignment dominates at ordinary separations; short-range repulsion
        // still separates neighbors. Degree normalization bounds hub forces.
        const strength =
          0.4 /
          Math.max(
            this.crossingDegree.get(edge.source)!,
            this.crossingDegree.get(edge.target)!,
          );
        const x = (target.x - source.x) * strength,
          z = (target.z - source.z) * strength;
        this.planes
          .get(this.membership.get(edge.source)!)!
          .addHorizontalForce(edge.source, x, z);
        this.planes
          .get(this.membership.get(edge.target)!)!
          .addHorizontalForce(edge.target, -x, -z);
      }
    }
    for (const plane of this.planes.values()) {
      changed =
        plane.step(coupledAwake && this.coupledPlanes.has(plane)) || changed;
      stable = !plane.awake && stable;
    }
    return { changed, stable };
  }
  writeOutput(target: LayoutOutputWriter) {
    for (const plane of this.planes.values())
      plane.writePositions((uid, position) => target.position(uid, position));
    if (this.pendingDirty) {
      for (const [uid, p] of this.pending) target.position(uid, p);
      this.pendingDirty = false;
    }
    if (this.dirty) {
      for (const uid of this.context.nodes.keys())
        target.node(
          uid,
          entityAppearance(
            uid,
            this.context.metadata.get(uid),
            this.options.nodeScale,
          ),
        );
      for (const edge of this.context.edges.values()) {
        const source = this.membership.get(edge.source),
          destination = this.membership.get(edge.target);
        target.edge(edge.id, {
          color: this.context.palette().get(edge.type) || "white",
          width: 0.05,
          opacity:
            source && destination && source !== destination
              ? CROSSING_OPACITY
              : 1,
        });
      }
      this.dirty = false;
    }
    if (this.sceneDirty) {
      target.scene(this.bounds, this.guides);
      this.sceneDirty = false;
    }
  }
  capture() {
    return {
      positions: new Map(
        [...this.membership.keys()].map((uid) => [
          uid,
          { ...this.position(uid)! },
        ]),
      ),
    };
  }
  dispose() {
    for (const plane of this.planes.values()) plane.dispose();
    this.membership.clear();
    this.pending.clear();
    this.seeds.clear();
    this.edges.clear();
    this.incident.clear();
    this.edgePlanes.clear();
    this.crossingEdges.clear();
    this.crossingDegree.clear();
    this.coupledPlanes.clear();
    this.heights.clear();
  }
}
