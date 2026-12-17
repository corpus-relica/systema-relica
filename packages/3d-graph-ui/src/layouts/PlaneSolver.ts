import type { Uid } from "@relica/types";
import createGraph, { Graph, Link } from "ngraph.graph";
import createLayout, { Layout } from "ngraph.forcelayout";
import type { EdgeData, Position } from "../types";
import { uidSeed } from "../uidSeed";

/** How much of the way to its height a node glides each step. */
const HEIGHT_EASE = 0.2;
/**
 * A free node is held toward mid-height harder than toward the axis, since
 * its band is shorter than the disc is wide: at the horizontal 0.006, free
 * nodes pile on the cylinder's top and bottom (#1401).
 */
const VERTICAL_CENTRING = 0.03;

/**
 * Private 2D physics around a compartment centre. Bodies live in local
 * coordinates (the root, if any, pinned at the origin); positions in and out
 * are world. Each node also stands at a height the strategy sets, above or
 * below the centre (#1401); physics never moves it. Given a vertical band,
 * the physics is 3D instead and nodes find their own heights inside it
 * (ngraph's third axis is the height). The parent strategy/controller owns
 * updates and stepping.
 */
export default class PlaneSolver {
  private graph: Graph = createGraph();
  private layout: Layout<Graph>;
  private links = new Map<Uid, Link>();
  private additions = new Map<Uid, { x: number; z: number; y: number }>();
  private horizontalForces = new Map<Uid, { x: number; z: number }>();
  private heights = new Map<Uid, { target: number; current: number }>();
  private previous = new Map<Uid, { x: number; y: number; z: number }>();
  awake = false;
  private stableTicks = 0;
  private dirty = false;
  private disposed = false;

  constructor(
    readonly center: Position,
    /** Null for a compartment with no root of its own (the individuals'). */
    private rootUid: Uid | null,
    private radius: number,
    private scale: number,
    /** How far above or below the centre a free node may stand, or null. */
    private band: number | null = null,
  ) {
    this.layout = createLayout(this.graph, {
      dimensions: band === null ? 2 : 3,
      timeStep: 1,
      gravity: -50 * scale * scale * scale,
      theta: 0.8,
      springLength: 14 * scale,
      springCoefficient: 0.15,
      dragCoefficient: 0.9,
    });
    this.layout.simulator.addForce("center", () => {
      this.graph.forEachNode((node) => {
        const body = this.layout.getBody(node.id)!;
        body.force.x -= 0.006 * body.pos.x;
        body.force.y -= 0.006 * body.pos.y;
        if (this.band !== null)
          body.force.z = body.force.z! - VERTICAL_CENTRING * body.pos.z!;
        const pull = this.horizontalForces.get(node.id as Uid);
        if (pull) {
          body.force.x += pull.x;
          body.force.y += pull.z;
        }
      });
    });
  }
  beginUpdate() {
    this.graph.beginUpdate();
  }
  endUpdate() {
    this.graph.endUpdate();
    // Bodies exist only after ngraph's batched graph event has been delivered.
    for (const [uid, seed] of this.additions) {
      this.layout.setNodePosition(uid, seed.x, seed.z, seed.y);
      if (uid === this.rootUid) {
        this.layout.pinNode(this.graph.getNode(uid)!, true);
        this.layout.setNodePosition(uid, 0, 0, 0);
      }
      this.constrain(uid);
    }
    this.additions.clear();
    if (!this.graph.getNodesCount()) this.awake = false;
  }
  wake() {
    this.awake = true;
    this.stableTicks = 0;
    this.dirty = true;
  }
  add(uid: Uid, seed?: Position, anchor?: Uid) {
    if (this.graph.getNode(uid)) return;
    // Stable UID jitter makes independent fixtures repeatable and avoids stacking
    // new nodes at precisely the same position. Crossing anchors are not passed in.
    const angle = (uidSeed(uid) * 2.399963229728653) % (Math.PI * 2);
    const near = anchor === undefined ? undefined : this.local(anchor);
    const distance = Math.min(this.radius * 0.25, 5 * this.scale);
    const band = this.band ?? 0;
    const start = seed
      ? {
          x: seed.x - this.center.x,
          z: seed.z - this.center.z,
          y: Math.max(-band, Math.min(band, seed.y - this.center.y)),
        }
      : {
          x: (near?.x ?? 0) + Math.cos(angle) * distance,
          z: (near?.z ?? 0) + Math.sin(angle) * distance,
          y: Math.cos(angle * 3) * Math.min(band, distance),
        };
    this.graph.addNode(uid);
    this.additions.set(uid, start);
    this.wake();
  }
  remove(uid: Uid) {
    if (!this.graph.getNode(uid)) return;
    // Drop our fact index as well as ngraph's automatically removed links.
    for (const link of Array.from(this.graph.getLinks(uid) ?? []))
      this.removeEdge((link.data as EdgeData).id);
    this.graph.removeNode(uid);
    this.additions.delete(uid);
    this.previous.delete(uid);
    this.horizontalForces.delete(uid);
    this.heights.delete(uid);
    this.wake();
  }
  /**
   * Stand a node `height` above the centre (below, if negative). A node
   * added in this update stands there at once; one already standing glides.
   */
  setHeight(uid: Uid, height: number) {
    // A free node finds its own height.
    if (this.band !== null || !this.graph.getNode(uid)) return;
    if (this.additions.has(uid)) {
      this.heights.set(uid, { target: height, current: height });
      return;
    }
    const entry = this.heights.get(uid);
    if ((entry?.target ?? 0) === height) return;
    this.heights.set(uid, { target: height, current: entry?.current ?? 0 });
    this.wake();
  }
  removeEdge(uid: Uid) {
    const link = this.links.get(uid);
    if (!link) return false;
    this.graph.removeLink(link);
    this.links.delete(uid);
    this.wake();
    return true;
  }
  upsertEdge(edge: Readonly<EdgeData>) {
    const old = this.links.get(edge.id);
    if (
      old &&
      old.fromId === edge.source &&
      old.toId === edge.target &&
      (old.data as EdgeData).type === edge.type
    )
      return false;
    this.removeEdge(edge.id);
    this.links.set(
      edge.id,
      this.graph.addLink(edge.source, edge.target, { ...edge }),
    );
    this.wake();
    return true;
  }
  /** Offset from the centre, in the horizontal plane. */
  local(uid: Uid): { x: number; z: number } | undefined {
    const seed = this.additions.get(uid);
    if (seed) return { x: seed.x, z: seed.z };
    if (!this.graph.getNode(uid)) return undefined;
    const p = this.layout.getNodePosition(uid);
    return { x: p.x, z: p.y };
  }
  private height(uid: Uid) {
    if (this.band === null) return this.heights.get(uid)?.current ?? 0;
    return this.additions.get(uid)?.y ?? this.layout.getNodePosition(uid).z!;
  }
  position(uid: Uid): Position | undefined {
    const p = this.local(uid);
    return (
      p && {
        x: this.center.x + p.x,
        y: this.center.y + this.height(uid),
        z: this.center.z + p.z,
      }
    );
  }
  private constrain(uid: Uid) {
    const body = this.layout.getBody(uid)!;
    if (body.isPinned) {
      body.velocity.x = body.velocity.y = 0;
      if (this.band !== null) body.velocity.z = 0;
      return;
    }
    const p = body.pos;
    const distance = Math.hypot(p.x, p.y);
    // Reserve physical extent inside the disk. Remove outward velocity instead
    // of bouncing or allowing repeated projections to accumulate rim pressure.
    if (distance >= this.radius && distance > 0) {
      const nx = p.x / distance,
        ny = p.y / distance;
      // ngraph sets an axis it isn't given to 0: keep a free node's height.
      this.layout.setNodePosition(uid, nx * this.radius, ny * this.radius, p.z);
      const outward = body.velocity.x * nx + body.velocity.y * ny;
      if (outward > 0) {
        body.velocity.x -= outward * nx;
        body.velocity.y -= outward * ny;
      }
    }
    // A free node stays inside its band the same way.
    if (this.band !== null && Math.abs(p.z!) > this.band) {
      const side = Math.sign(p.z!);
      this.layout.setNodePosition(uid, p.x, p.y, side * this.band);
      if (body.velocity.z! * side > 0) body.velocity.z = 0;
    }
  }
  clearHorizontalForces() {
    for (const force of this.horizontalForces.values()) force.x = force.z = 0;
  }
  addHorizontalForce(uid: Uid, x: number, z: number) {
    let force = this.horizontalForces.get(uid);
    if (!force) this.horizontalForces.set(uid, (force = { x: 0, z: 0 }));
    force.x += x;
    force.z += z;
  }
  step(coupled = false) {
    if ((!this.awake && !coupled) || this.disposed) return false;
    this.graph.forEachNode((node) => {
      const uid = node.id as Uid,
        p = this.layout.getNodePosition(uid);
      let old = this.previous.get(uid);
      if (!old) this.previous.set(uid, (old = { x: 0, y: 0, z: 0 }));
      old.x = p.x;
      old.y = p.y;
      old.z = p.z ?? 0;
    });
    this.layout.step();
    let maxMotion = 0;
    for (const height of this.heights.values()) {
      const rest = height.target - height.current;
      if (!rest) continue;
      const move =
        Math.abs(rest) < 0.01 * this.scale ? rest : rest * HEIGHT_EASE;
      height.current += move;
      maxMotion = Math.max(maxMotion, Math.abs(move));
    }
    this.graph.forEachNode((node) => {
      const uid = node.id as Uid;
      this.constrain(uid);
      const body = this.layout.getBody(uid)!,
        old = this.previous.get(uid)!;
      maxMotion = Math.max(
        maxMotion,
        Math.hypot(
          body.pos.x - old.x,
          body.pos.y - old.y,
          (body.pos.z ?? 0) - old.z,
        ),
        Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z ?? 0),
      );
    });
    this.stableTicks = maxMotion < 0.01 * this.scale ? this.stableTicks + 1 : 0;
    this.awake = this.stableTicks < 30;
    this.dirty = true;
    return true;
  }
  writePositions(write: (uid: Uid, position: Position) => void) {
    if (!this.dirty) return;
    this.graph.forEachNode((node) =>
      write(node.id as Uid, this.position(node.id as Uid)!),
    );
    this.dirty = false;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    // Clear while the layout still listens, releasing its bodies and springs.
    this.graph.clear();
    this.layout.simulator.removeForce("center");
    this.layout.dispose();
    this.links.clear();
    this.additions.clear();
    this.previous.clear();
    this.horizontalForces.clear();
    this.heights.clear();
    this.awake = false;
  }
}
