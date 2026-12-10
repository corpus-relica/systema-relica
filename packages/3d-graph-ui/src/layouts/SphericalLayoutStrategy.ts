import createGraph, { Graph, Link } from "ngraph.graph";
import createLayout, { Layout } from "ngraph.forcelayout";
import { ANYTHING, SPECIALIZATION, type Uid } from "@relica/types";
import type { EdgeData, Position } from "../types";
import type {
  LayoutChange,
  LayoutContext,
  LayoutDefinition,
  LayoutOutputWriter,
  LayoutStrategy,
} from "./types";

import { entityAppearance } from "./entityAppearance";

const SETTINGS = {
  timeStep: 1,
  dimensions: 3,
  gravity: -6,
  theta: 0.8,
  springLength: 10,
  springCoefficient: 0.9,
  dragCoefficient: 0.9,
};
export interface SphericalOptions {
  radius: number;
  nodeScale: number;
}
export const sphericalDefinition: LayoutDefinition<SphericalOptions> = {
  name: "spherical",
  parseOptions(input) {
    const options = input ?? {};
    if (typeof options !== "object" || Array.isArray(options))
      throw new TypeError("Expected spherical options");
    const value = options as Record<string, unknown>;
    if (Object.keys(value).some((k) => k !== "radius" && k !== "nodeScale"))
      throw new TypeError("Unknown spherical option");
    const radius = value.radius ?? 61.8,
      nodeScale = value.nodeScale ?? 1;
    if (
      typeof radius !== "number" ||
      !Number.isFinite(radius) ||
      radius < 25 ||
      typeof nodeScale !== "number" ||
      !Number.isFinite(nodeScale) ||
      nodeScale <= 0 ||
      nodeScale * 1.618 > radius
    )
      throw new RangeError("Invalid spherical size");
    return { radius, nodeScale };
  },
  create: (options) => new SphericalLayoutStrategy(options),
};

export default class SphericalLayoutStrategy implements LayoutStrategy {
  private graph: Graph = createGraph();
  private layout: Layout<Graph>;
  private links = new Map<Uid, Link>();
  private context!: LayoutContext;
  private dirty = true;
  private positionsDirty = true;
  constructor(private options: SphericalOptions) {
    this.layout = createLayout(this.graph, {
      ...SETTINGS,
      springLength: SETTINGS.springLength * options.nodeScale,
    });
    this.layout.simulator.addForce("specialization", () => {
      this.graph.forEachLink((link) => {
        if ((link.data as EdgeData).type === SPECIALIZATION) {
          const body = this.layout.getBody(link.fromId);
          if (body) body.force.y -= 0.1;
        }
      });
    });
  }
  initialize(context: LayoutContext) {
    this.context = context;
    this.update({
      graph: true,
      labels: true,
      metadata: [],
      theme: true,
      anchors: new Map(),
    });
  }
  update(change: LayoutChange) {
    this.dirty = true;
    if (!change.graph) return false;
    this.positionsDirty = true;
    this.graph.beginUpdate();
    const added: Uid[] = [];
    try {
      for (const [uid, link] of this.links) {
        const edge = this.context.edges.get(uid);
        if (
          !edge ||
          edge.source === edge.target ||
          edge.source !== link.fromId ||
          edge.target !== link.toId ||
          edge.type !== (link.data as EdgeData).type
        ) {
          this.graph.removeLink(link);
          this.links.delete(uid);
        }
      }
      const removed: Uid[] = [];
      this.graph.forEachNode((node) => {
        if (!this.context.nodes.has(node.id as Uid))
          removed.push(node.id as Uid);
      });
      removed.forEach((uid) => this.graph.removeNode(uid));
      // Layout's bodies are created by graph's endUpdate event. Seed after it.
      for (const uid of this.context.nodes.keys()) {
        if (!this.graph.getNode(uid)) {
          this.graph.addNode(uid);
          added.push(uid);
        }
      }
      for (const edge of this.context.edges.values()) {
        if (edge.source !== edge.target && !this.links.has(edge.id))
          this.links.set(
            edge.id,
            this.graph.addLink(edge.source, edge.target, { ...edge }),
          );
      }
    } finally {
      this.graph.endUpdate();
    }
    for (const uid of added) {
      if (uid === ANYTHING) {
        this.layout.pinNode(this.graph.getNode(uid)!, true);
        this.layout.setNodePosition(uid, 0, 25, 0);
        continue;
      }
      const seed = this.context.seeds.get(uid);
      const anchor = change.anchors.get(uid);
      const near =
        anchor !== undefined && this.graph.getNode(anchor)
          ? this.layout.getNodePosition(anchor)
          : null;
      if (seed) this.layout.setNodePosition(uid, seed.x, seed.y, seed.z);
      else if (near)
        this.layout.setNodePosition(
          uid,
          near.x + (Math.random() - 0.5) * 10,
          near.y + (Math.random() - 0.5) * 10,
          (near.z || 0) + (Math.random() - 0.5) * 10,
        );
    }
    this.constrain();
    return true;
  }
  private constrain() {
    this.graph.forEachNode((node) => {
      const p = this.layout.getNodePosition(node.id);
      // Preserve the original center boundary at scale 1; reserve added extent
      // when an option increases physical size.
      const radius =
        this.options.radius - Math.max(0, this.options.nodeScale - 1) * 1.618;
      const distance = Math.hypot(p.x, p.y, p.z || 0);
      if (distance > radius && node.id !== ANYTHING) {
        const factor = radius / distance;
        this.layout.setNodePosition(
          node.id,
          p.x * factor,
          p.y * factor,
          (p.z || 0) * factor,
        );
      }
    });
  }
  step(_deltaSeconds: number) {
    const stable = this.layout.step();
    this.positionsDirty = true;
    this.constrain();
    return { changed: true, stable };
  }
  writeOutput(target: LayoutOutputWriter) {
    if (this.positionsDirty)
      this.graph.forEachNode((node) => {
        const p = this.layout.getNodePosition(node.id);
        target.position(node.id as Uid, { x: p.x, y: p.y, z: p.z || 0 });
      });
    this.positionsDirty = false;
    if (!this.dirty) return;
    for (const uid of this.context.nodes.keys())
      target.node(
        uid,
        entityAppearance(
          uid,
          this.context.metadata.get(uid),
          this.options.nodeScale,
        ),
      );
    for (const edge of this.context.edges.values())
      target.edge(edge.id, {
        color: this.context.palette().get(edge.type) || "white",
        width: 0.05,
        opacity: 1,
      });
    target.scene(
      { center: { x: 0, y: 0, z: 0 }, radius: this.options.radius },
      [],
    );
    this.dirty = false;
  }
  capture() {
    const positions = new Map<Uid, Position>();
    this.graph.forEachNode((node) => {
      const p = this.layout.getNodePosition(node.id);
      positions.set(node.id as Uid, { x: p.x, y: p.y, z: p.z || 0 });
    });
    return { positions };
  }
  dispose() {
    this.graph.clear();
    this.layout.simulator.removeForce("specialization");
    this.layout.dispose();
    this.links.clear();
  }
}
