import type { Uid } from "@relica/types";
import { makeAutoObservable, observable } from "mobx";
import PositionStore from "../stores/PositionStore";
import type {
  EdgeAppearance,
  LayoutBounds,
  LayoutGraph,
  LayoutGuide,
  LayoutOutputWriter,
  NodeAppearance,
} from "./types";

export default class LayoutOutput implements LayoutOutputWriter {
  nodes = observable.map<Uid, NodeAppearance>([], { deep: false });
  edges = observable.map<Uid, EdgeAppearance>([], { deep: false });
  bounds: LayoutBounds = { center: { x: 0, y: 0, z: 0 }, radius: 0 };
  guides: readonly LayoutGuide[] = [];
  revision = 0;
  constructor(
    readonly positions: PositionStore,
    private graph: LayoutGraph,
  ) {
    makeAutoObservable<this, "graph">(this, {
      graph: false,
      positions: false,
      position: false,
      nodes: false,
      edges: false,
    });
  }
  position = (uid: Uid, p: { x: number; y: number; z: number }) =>
    this.positions.write(uid, p);
  node(uid: Uid, value: NodeAppearance) {
    if (!this.graph.nodes.has(uid)) return;
    if (
      !Number.isFinite(value.scale) ||
      value.scale <= 0 ||
      !Number.isFinite(value.extent) ||
      value.extent < 0
    )
      throw new RangeError("Invalid node size");
    if (JSON.stringify(this.nodes.get(uid)) === JSON.stringify(value)) return;
    this.nodes.set(uid, { ...value });
    this.revision++;
  }
  edge(uid: Uid, value: EdgeAppearance) {
    if (!this.graph.edges.has(uid)) return;
    if (
      !Number.isFinite(value.width) ||
      value.width <= 0 ||
      !Number.isFinite(value.opacity) ||
      value.opacity < 0 ||
      value.opacity > 1
    )
      throw new RangeError("Invalid edge appearance");
    if (JSON.stringify(this.edges.get(uid)) === JSON.stringify(value)) return;
    this.edges.set(uid, { ...value });
    this.revision++;
  }
  scene(bounds: LayoutBounds, guides: readonly LayoutGuide[]) {
    if (
      ![bounds.center.x, bounds.center.y, bounds.center.z, bounds.radius].every(
        Number.isFinite,
      ) ||
      bounds.radius < 0
    )
      throw new RangeError("Invalid layout bounds");
    const fraction = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
    for (const guide of guides) {
      const tube = guide.tube;
      if (
        !fraction(guide.opacity) ||
        guide.points.some((p) => ![p.x, p.y, p.z].every(Number.isFinite)) ||
        (tube &&
          !(
            [tube.center.x, tube.center.y, tube.center.z].every(
              Number.isFinite,
            ) &&
            Number.isFinite(tube.radius) &&
            tube.radius > 0 &&
            Number.isFinite(tube.height) &&
            tube.height >= 0 &&
            fraction(tube.wallOpacity)
          ))
      )
        throw new RangeError("Invalid layout guide");
    }
    this.bounds = bounds;
    this.guides = guides;
    this.revision++;
  }
  prune() {
    for (const uid of this.nodes.keys())
      if (!this.graph.nodes.has(uid)) this.nodes.delete(uid);
    for (const uid of this.edges.keys())
      if (!this.graph.edges.has(uid)) this.edges.delete(uid);
    this.revision++;
  }
}
