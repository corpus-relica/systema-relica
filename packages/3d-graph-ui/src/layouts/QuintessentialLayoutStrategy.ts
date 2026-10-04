import type { EdgeData, EntityMetadata, Position } from "../types";
import { CATEGORY_COLORS, entityAppearance } from "./entityAppearance";
import PlaneSolver from "./PlaneSolver";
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
const ROOTS: Readonly<Record<Category, number>> = Object.freeze({
  "physical-object": 730044,
  aspect: 790229,
  information: 970002,
  role: 160170,
  relation: 2850,
  state: 790123,
  occurrence: 193671,
  anything: 730000,
});
const ORDER = Object.freeze(Object.keys(ROOTS) as Category[]);
export interface QuintessentialOptions {
  radius: number;
  spacing: number;
  nodeScale: number;
  order: readonly Category[];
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
          (key) => !["radius", "spacing", "nodeScale", "order"].includes(key),
        )
      )
        throw new TypeError("Unknown quintessential option");
      const radius = options.radius ?? 42,
        spacing = options.spacing ?? 24,
        nodeScale = options.nodeScale ?? 1,
        order = options.order ?? ORDER;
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
      const r = radius as number,
        s = spacing as number,
        scale = nodeScale as number;
      const extent = 1.618 * scale;
      if (
        Math.fround(r) <= Math.fround(extent) ||
        !Number.isFinite(Math.fround(Math.hypot(r, 3.5 * s) + extent))
      )
        throw new RangeError("Invalid quintessential bounds");
      if (
        !Array.isArray(order) ||
        order.length !== 8 ||
        new Set(order).size !== 8 ||
        order.some((category) => !ORDER.includes(category))
      )
        throw new TypeError(
          "Plane order must contain each category exactly once",
        );
      return {
        radius: r,
        spacing: s,
        nodeScale: scale,
        order: [...order],
      };
    },
    create: (options) => new QuintessentialLayoutStrategy(options),
  };

export default class QuintessentialLayoutStrategy implements LayoutStrategy {
  private context!: LayoutContext;
  private planes = new Map<Category, PlaneSolver>();
  // Undefined is pending metadata, not the valid category `anything`.
  private membership = new Map<number, Category | undefined>();
  private pending = new Map<number, Position>();
  private seeds = new Map<number, Position>();
  private edges = new Map<number, Readonly<EdgeData>>();
  private incident = new Map<number, Set<number>>();
  private crossingEdges = new Map<number, Readonly<EdgeData>>();
  private crossingDegree = new Map<number, number>();
  private coupledPlanes = new Set<PlaneSolver>();
  private edgePlanes = new Map<number, Category>();
  private dirty = true;
  private pendingDirty = true;
  private sceneDirty = true;
  private readonly bounds: LayoutBounds;
  private readonly guides: readonly LayoutGuide[];

  constructor(private options: QuintessentialOptions) {
    const extent = 1.618 * options.nodeScale;
    this.bounds = {
      center: { x: 0, y: 0, z: 0 },
      radius: Math.hypot(options.radius, 3.5 * options.spacing) + extent,
    };
    this.guides = options.order.map((category, index) => {
      const y = (index - 3.5) * options.spacing;
      this.planes.set(
        category,
        new PlaneSolver(
          y,
          ROOTS[category],
          options.radius - extent,
          options.nodeScale,
        ),
      );
      const points = Array.from({ length: 64 }, (_, i) => ({
        x: options.radius * Math.cos((i * Math.PI) / 32),
        y,
        z: options.radius * Math.sin((i * Math.PI) / 32),
      }));
      points.push({ ...points[0] });
      return {
        id: `quintessential:${category}`,
        points,
        color: CATEGORY_COLORS[category],
        opacity: 0.25,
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
  private position(uid: number) {
    const category = this.membership.get(uid);
    return category
      ? this.planes.get(category)!.position(uid)
      : this.pending.get(uid);
  }
  private safeSeed(seed?: Position): Position {
    if (!seed || ![seed.x, seed.y, seed.z].every(Number.isFinite))
      return { x: 0, y: 0, z: 0 };
    const length = Math.hypot(seed.x, seed.y, seed.z);
    const factor =
      length > this.bounds.radius ? this.bounds.radius / length : 1;
    return { x: seed.x * factor, y: seed.y * factor, z: seed.z * factor };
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
    const affectedEdges = new Set<number>();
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
        const category = exists
          ? this.context.metadata.get(uid)?.category
          : undefined;
        const old = this.membership.get(uid);
        if (exists && this.membership.has(uid) && category === old) continue;
        const seed = this.position(uid) ?? this.seeds.get(uid);
        if (old) {
          this.planes.get(old)!.remove(uid);
          physical = true;
        }
        this.pending.delete(uid);
        this.membership.delete(uid);
        this.pendingDirty = true;
        for (const id of this.incident.get(uid) ?? []) affectedEdges.add(id);
        if (!exists) continue;
        this.membership.set(uid, category);
        if (category) {
          const anchor = change.anchors.get(uid);
          this.planes
            .get(category)!
            .add(
              uid,
              seed ? this.safeSeed(seed) : undefined,
              anchor !== undefined && this.membership.get(anchor) === category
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
        const category =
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
        if (old && old !== category) {
          physical = this.planes.get(old)!.removeEdge(uid) || physical;
          this.edgePlanes.delete(uid);
        }
        if (category && edge) {
          physical = this.planes.get(category)!.upsertEdge(edge) || physical;
          this.edgePlanes.set(uid, category);
        }
      }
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
  private wakeEndpoints(edge: Readonly<EdgeData>) {
    for (const uid of [edge.source, edge.target]) {
      const category = this.membership.get(uid);
      if (category) this.planes.get(category)!.wake();
    }
  }
  step(_deltaSeconds: number) {
    let changed = false,
      stable = true;
    // Sample every endpoint before stepping any plane: reversing the plane
    // order must not bias alignment. Only XZ is coupled; category Y is immutable.
    const coupledAwake = [...this.coupledPlanes].some((plane) => plane.awake);
    for (const plane of this.planes.values()) plane.clearHorizontalForces();
    if (coupledAwake) {
      for (const edge of this.crossingEdges.values()) {
        const source = this.position(edge.source)!,
          target = this.position(edge.target)!;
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
          opacity: source && destination && source !== destination ? 0.65 : 1,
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
  }
}
