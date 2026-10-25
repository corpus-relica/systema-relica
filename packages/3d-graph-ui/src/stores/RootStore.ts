import { makeAutoObservable, observable, reaction } from "mobx";
import type { Fact } from "@relica/types";
import {
  NodeData,
  EdgeData,
  NodeAffordance,
  HoveredAffordance,
} from "../types";
import EntityMetadataStore from "./EntityMetadataStore";
import { relationLabel } from "../factLabels";
import LayoutController from "../layouts/LayoutController";
import LayoutRegistry from "../layouts/LayoutRegistry";
import { quintessentialDefinition } from "../layouts/QuintessentialLayoutStrategy";
import { sphericalDefinition } from "../layouts/SphericalLayoutStrategy";
import CameraDepthLens from "../camera/CameraDepthLens";

class RootStore {
  layoutController: LayoutController;
  readonly viewProjection: CameraDepthLens;
  cameraLens = false;
  distanceFadeColor = "#000000";
  setDistanceFadeColor = (color: string) => {
    this.distanceFadeColor = color;
    this.layoutController.requestCamera();
  };
  private stopMetadataReaction: (() => void) | null = null;
  get positions() {
    return this.layoutController.positions;
  }
  get displayPositions() {
    return this.cameraLens ? this.viewProjection.positions : this.positions;
  }
  setCameraLens = (
    lens: boolean | import("../camera/CameraDepthLens").CameraLensMode,
  ) => {
    this.cameraLens = !!lens;
    if (lens) this.viewProjection.setMode(lens === true ? "depth" : lens);
    this.viewProjection.setEnabled(!!lens);
    this.layoutController.requestCamera();
  };
  get output() {
    return this.layoutController.output;
  }
  get isRunning() {
    return this.layoutController.state === "running";
  }

  nodeData: Map<number, NodeData>;
  edgeData: Map<number, EdgeData> = new Map();

  hoveredLink: number | null = null;
  hoveredNode: number | null = null;
  selectedNode: number | null = null;
  selectedEdge: number | null = null;

  // #1013: which label icon the pointer is over (set by the strip's DOM
  // pointer events). Read by App's mouse-up to route the click.
  hoveredAffordance: HoveredAffordance | null = null;

  // #1013: the mounted affordance strip's DOM element (at most one — it only
  // exists for the hovered label). The strip is DOM over the canvas, so the
  // raycast underneath sees empty space (or another label) and would
  // clear/replace hoveredNode — which unmounts the strip under the cursor.
  // The raycast asks this element `matches(":hover")` instead of trusting a
  // boolean we'd have to clear: pointerleave never fires when the strip is
  // torn down under the pointer (e.g. its entity just got unloaded), and a
  // remembered flag would wedge every rollover after that. Non-observable —
  // a DOM ref, not state.
  affordanceStripEl: HTMLElement | null = null;

  // #1013: icon config reaches NodeLabel through the store (it takes no props
  // from GraphRenderer), same route as paletteMap.
  nodeAffordances: NodeAffordance[] = [];

  paletteMap: Map<number, string> = new Map();

  metadataStore = new EntityMetadataStore();

  // #908 Task 4: mounted NodeLabel billboard groups, keyed by uid — React
  // owns which labels exist, the imperative frame loop owns where they are.
  // Per-mount (NOT module-level) so two graph instances can't collide.
  labelGroups: Map<
    number,
    {
      position: { set(x: number, y: number, z: number): void };
      scale?: { setScalar(value: number): void };
    }
  > = new Map();

  // #908 Task 7: same contract for unary/self-loop cluster groups (one per
  // node with self-loops), keyed by the node uid.
  unaryGroups: Map<
    number,
    {
      position: { set(x: number, y: number, z: number): void };
      scale?: { setScalar(value: number): void };
    }
  > = new Map();

  constructor() {
    makeAutoObservable(this, {
      // derived caches / plain counters / callbacks, not state (see above)
      labelGroups: false,
      unaryGroups: false,
      affordanceStripEl: false,
      layoutController: false,
      viewProjection: false,
      // @ts-ignore private lifecycle handle is not observable
      stopMetadataReaction: false,
    });
    this.nodeData = observable.map<number, NodeData>();
    const registry = new LayoutRegistry();
    registry.register(sphericalDefinition);
    registry.register(quintessentialDefinition);
    this.layoutController = new LayoutController(registry, {
      nodes: this.nodeData,
      edges: this.edgeData,
      metadata: this.metadataStore,
      palette: () => this.paletteMap,
    });
    this.viewProjection = new CameraDepthLens(
      this.positions,
      () => this.output.bounds,
    );
  }

  // MobX action as well as strategy batch: metadata observers see the final
  // membership once, rather than scanning all displayed UIDs after each add.
  batchGraphUpdate = (update: () => void) => {
    this.layoutController.beginUpdate();
    try {
      update();
    } finally {
      this.layoutController.endUpdate();
    }
  };

  addNode = (node: NodeData, nearUid?: number) => {
    if (!this.nodeData.has(node.id)) {
      this.nodeData.set(node.id, node);
      this.positions.add(node.id);
      this.layoutController.change({
        graph: true,
        anchors:
          nearUid === undefined ? undefined : new Map([[node.id, nearUid]]),
      });
    }
  };

  removeNode = (id: number) => {
    if (!this.nodeData.delete(id)) return;
    this.positions.remove(id);
    this.layoutController.change({ graph: true });
  };

  addEdge = (fact: Fact) => {
    if (!this.edgeData.has(fact.fact_uid)) {
      const source = fact.lh_object_uid;
      const target = fact.rh_object_uid;
      const edge: EdgeData = {
        id: fact.fact_uid,
        type: fact.rel_type_uid,
        label: relationLabel(fact.rel_type_uid, fact.rel_type_name),
        source,
        target,
        // data: fact,
      };
      this.edgeData.set(fact.fact_uid, edge);
      this.layoutController.change({
        graph: true,
        edgeChanges: [{ uid: edge.id, after: edge }],
      });
    }
  };

  removeEdge = (id: number) => {
    const before = this.edgeData.get(id);
    if (!before) return;
    this.edgeData.delete(id);
    this.layoutController.change({
      graph: true,
      edgeChanges: [{ uid: id, before }],
    });
  };

  // Update an existing node's display name (e.g. after an entity rename) so the
  // label re-renders without removing/re-adding the node and losing its layout.
  updateNodeName = (id: number, name: string) => {
    const node = this.nodeData.get(id);
    if (node && node.name !== name) {
      this.nodeData.set(id, Object.assign({}, node, { name }));
      this.layoutController.change({ labels: true });
    }
  };

  // Update an existing edge's label (e.g. after a relation kind is renamed).
  updateEdgeLabel = (id: number, label: string) => {
    const edge = this.edgeData.get(id);
    if (edge && edge.label !== label) {
      this.edgeData.set(id, Object.assign({}, edge, { label }));
      this.layoutController.change({ labels: true });
    }
  };

  // Report the complete before/after edge in the batch. Each strategy updates
  // its physics and appearance from the same current graph data.
  reExpressEdge = (
    id: number,
    label: string,
    source: number,
    target: number,
    type?: number,
  ) => {
    const edge = this.edgeData.get(id);
    if (!edge) return;

    const labelChanged = edge.label !== label;
    const topologyChanged = edge.source !== source || edge.target !== target;
    const typeChanged = type !== undefined && edge.type !== type;
    if (!labelChanged && !topologyChanged && !typeChanged) return;

    const updatedEdge: EdgeData = Object.assign(
      {},
      edge,
      { label, source, target },
      type !== undefined ? { type } : {},
    );
    this.edgeData.set(id, updatedEdge);

    this.layoutController.change({
      graph: topologyChanged || typeChanged,
      labels: labelChanged,
      edgeChanges: [{ uid: id, before: edge, after: updatedEdge }],
    });
  };

  start = (activate = true) => {
    if (activate) this.layoutController.start();
    if (!this.stopMetadataReaction)
      this.stopMetadataReaction = reaction(
        () =>
          Array.from(
            this.nodeData.keys(),
            (uid) => [uid, this.metadataStore.get(uid)] as const,
          ),
        (next, previous) => {
          const old = new Map(previous);
          const changed = next
            .filter(([uid, data]) => data !== old.get(uid))
            .map(([uid]) => uid);
          if (changed.length)
            this.layoutController.change({ metadata: changed });
        },
      );
  };
  stop = () => {
    this.stopMetadataReaction?.();
    this.stopMetadataReaction = null;
    this.layoutController.dispose();
    this.viewProjection.reset();
  };
  setInvalidate = (fn: (() => void) | null) =>
    this.layoutController.setInvalidate(fn);
  wake = () => this.layoutController.wake();

  setSelectedNode = (id: number | null) => {
    this.selectedNode = id;
  };

  setHoveredNode = (id: number | null) => {
    this.hoveredNode = id;
  };

  unsetHoveredNode = () => {
    this.hoveredNode = null;
  };

  setSelectedEdge = (id: number | null) => {
    this.selectedEdge = id;
  };

  setHoveredLink = (id: number | null) => {
    this.hoveredLink = id;
  };

  unsetHoveredLink = () => {
    this.hoveredLink = null;
  };

  setHoveredAffordance = (uid: number, id: string) => {
    const cur = this.hoveredAffordance;
    if (cur && cur.uid === uid && cur.id === id) return;
    this.hoveredAffordance = { uid, id };
  };

  unsetHoveredAffordance = () => {
    if (this.hoveredAffordance !== null) this.hoveredAffordance = null;
  };

  setAffordanceStripElement = (el: HTMLElement | null) => {
    this.affordanceStripEl = el;
    // strip gone ⇒ nothing can be hovered on it
    if (el === null) this.unsetHoveredAffordance();
  };

  /** True while the pointer is physically over the mounted affordance strip. */
  isPointerOnAffordanceStrip = (): boolean =>
    this.affordanceStripEl !== null && this.affordanceStripEl.matches(":hover");

  setNodeAffordances = (affordances: NodeAffordance[] | null | undefined) => {
    this.nodeAffordances = affordances ?? [];
  };

  setIsRunning = (running: boolean) => {
    if (running) this.layoutController.wake();
    else this.layoutController.pause();
  };

  setPaletteMap = (palette: Map<number, string> | null) => {
    const next = palette ?? new Map<number, string>();
    if (
      next.size === this.paletteMap.size &&
      [...next].every(([uid, color]) => this.paletteMap.get(uid) === color)
    )
      return;
    this.paletteMap = new Map(next);
    this.layoutController.change({ theme: true });
  };
}

export default RootStore;
