import { makeAutoObservable } from "mobx";

import { Fact, NodeData, EdgeData, Position } from "../types";

import createGraph, { Graph, Link } from "ngraph.graph";
import createLayout, { Layout } from "ngraph.forcelayout";

// #907 Task 7: module-level position cache. The store is per-mount now (the
// old module singleton preserved layout across page unmount/remount only by
// accident); this cache preserves that UX deliberately — App flushes node
// positions into it on unmount, addEntity seeds ngraph from it on hit, so a
// remount resumes the previous layout and converges near-instantly. Session-
// bounded uid set, no eviction.
export const nodePositionCache = new Map<number, Position>();

const physicsSettings = {
  timeStep: 1, //0.5,
  dimensions: 3,
  gravity: -6, // -12,
  theta: 0.8,
  springLength: 10,
  springCoefficient: 0.9,
  dragCoefficient: 0.9,
};

const INITIAL_SLOT_CAPACITY = 256;

class SimulationStore {
  // nodePositions: Map<number, Position> = new Map();
  links: Map<number, Link> = new Map();

  graph: Graph;
  layout: Layout<Graph>;

  // #908 Task 1: positions live in a mutable typed array, NOT in MobX.
  // The physics tick writes xyz per node slot; consumers (instanced meshes,
  // camera follow, cache flush) read the array imperatively. Slots are dense —
  // removal swaps the last slot down — so the array doubles as the instance
  // buffer order for InstancedMesh rendering. positionsVersion is a plain
  // counter bumped per tick so per-frame consumers can skip work when idle.
  positions: Float32Array = new Float32Array(INITIAL_SLOT_CAPACITY * 3);
  slotCount: number = 0;
  private uidToSlot: Map<number, number> = new Map();
  private slotToUid: number[] = [];
  positionsVersion: number = 0;

  // #908 Task 6: no RootStore back-reference anymore — the per-tick MobX
  // position feed was its only use; positions now flow one way (typed array).
  constructor() {
    this.graph = createGraph();
    this.layout = createLayout(this.graph, physicsSettings);

    this.layout.simulator.addForce("hello", () => {
      this.graph.forEachLink((link) => {
        if (link.data.rel_type_uid === 1146) {
          const fromBody = this.layout.getBody(link.fromId);
          // @ts-ignore
          fromBody.force.y += -0.1; //0.1; // Negative value to force it downward
        }
      });
    });

    makeAutoObservable(this, {
      // per-frame mutable position state — deliberately outside MobX (#908)
      positions: false,
      slotCount: false,
      positionsVersion: false,
      // @ts-ignore private fields are valid MobX annotation keys
      uidToSlot: false,
      slotToUid: false,
    });
  }

  // ---- slot allocator (#908 Task 1) ----

  slotOf = (uid: number): number | undefined => this.uidToSlot.get(uid);

  uidAt = (slot: number): number => this.slotToUid[slot];

  private allocateSlot = (uid: number): number => {
    let slot = this.uidToSlot.get(uid);
    if (slot !== undefined) return slot;
    slot = this.slotCount++;
    if (slot * 3 >= this.positions.length) {
      const grown = new Float32Array(this.positions.length * 2);
      grown.set(this.positions);
      this.positions = grown;
    }
    this.uidToSlot.set(uid, slot);
    this.slotToUid[slot] = uid;
    return slot;
  };

  private freeSlot = (uid: number) => {
    const slot = this.uidToSlot.get(uid);
    if (slot === undefined) return;
    const last = this.slotCount - 1;
    if (slot !== last) {
      // swap-with-last keeps the array dense (instance buffers stay compact)
      const lastUid = this.slotToUid[last];
      this.positions[slot * 3] = this.positions[last * 3];
      this.positions[slot * 3 + 1] = this.positions[last * 3 + 1];
      this.positions[slot * 3 + 2] = this.positions[last * 3 + 2];
      this.slotToUid[slot] = lastUid;
      this.uidToSlot.set(lastUid, slot);
    }
    this.slotToUid.length = last;
    this.uidToSlot.delete(uid);
    this.slotCount = last;
  };

  private writeSlot = (slot: number, x: number, y: number, z: number) => {
    const i = slot * 3;
    this.positions[i] = x;
    this.positions[i + 1] = y;
    this.positions[i + 2] = z;
  };

  getPositionOf = (uid: number): Position | null => {
    const slot = this.uidToSlot.get(uid);
    if (slot === undefined) return null;
    const i = slot * 3;
    return {
      x: this.positions[i],
      y: this.positions[i + 1],
      z: this.positions[i + 2],
    };
  };

  // Unmount flush (#907 Task 7) — the typed array is the position truth now.
  flushPositionsToCache = () => {
    this.uidToSlot.forEach((slot, uid) => {
      const i = slot * 3;
      nodePositionCache.set(uid, {
        x: this.positions[i],
        y: this.positions[i + 1],
        z: this.positions[i + 2],
      });
    });
  };

  addLink = (edgeData: EdgeData, fact: Fact) => {
    this.graph.beginUpdate();
    if (!this.links.has(edgeData.id)) {
      const link = this.graph.addLink(edgeData.source, edgeData.target, fact);
      this.links.set(edgeData.id, link);
    }
    this.graph.endUpdate();
  };

  removeLink = (id: number) => {
    this.graph.beginUpdate();
    const link = this.links.get(id);
    if (link) {
      this.graph.removeLink(link);
      this.links.delete(id);
    }
    this.graph.endUpdate();
  };

  addEntity = (nodeData: NodeData, spawnAt?: Position) => {
    this.graph.beginUpdate();
    if (!this.graph.getNode(nodeData.id)) {
      const node = this.graph.addNode(nodeData.id);
      const slot = this.allocateSlot(nodeData.id);
      if (nodeData.id === 730000) {
        this.layout.pinNode(node, true);
        this.layout.setNodePosition(730000, 0, 25, 0);
        this.writeSlot(slot, 0, 25, 0);
      } else {
        const cached = nodePositionCache.get(nodeData.id);
        if (cached) {
          this.layout.setNodePosition(nodeData.id, cached.x, cached.y, cached.z);
          this.writeSlot(slot, cached.x, cached.y, cached.z);
        } else if (spawnAt) {
          // #919: expansion loads spawn at their anchor node, not the graph
          // centre — ngraph's own neighbor-average placement never fires
          // because nodes are added before their edges. Jitter is mandatory:
          // coincident bodies give the repulsion force degenerate
          // zero-distance pairs. ±springLength/2 matches ngraph's spawn.
          const j = physicsSettings.springLength;
          const x = spawnAt.x + (Math.random() - 0.5) * j;
          const y = spawnAt.y + (Math.random() - 0.5) * j;
          const z = spawnAt.z + (Math.random() - 0.5) * j;
          this.layout.setNodePosition(nodeData.id, x, y, z);
          this.writeSlot(slot, x, y, z);
        } else {
          // sane pre-first-tick value; the next stepLayout overwrites it
          const p = this.layout.getNodePosition(nodeData.id);
          this.writeSlot(slot, p.x, p.y, p.z || 0);
        }
      }
    }
    this.graph.endUpdate();
  };

  removeEntity = (id: number) => {
    this.graph.beginUpdate();
    const node = this.graph.getNode(id);
    if (node) {
      this.graph.removeNode(id);
      this.freeSlot(id);
    }
    this.graph.endUpdate();
  };

  // removeEntities = (nodeData: Array<NodeData>) => {
  //   this.graph.beginUpdate();
  //   nodeData.forEach(({ id }: { id: number }) => {
  //     if (this.graph.getNode(id)) {
  //       this.graph.removeNode(id);
  //     }
  //   });
  //   this.graph.endUpdate();
  // };

  updateNodes() {
    const radius = 61.8;
    this.graph.forEachNode((node) => {
      // @ts-ignore
      const id: number = node.id;
      const nodePosition: any = this.layout.getNodePosition(id);

      // Calculate distance from the origin
      const distanceFromOrigin = Math.sqrt(
        nodePosition.x ** 2 + nodePosition.y ** 2 + nodePosition.z ** 2,
      );

      // Check if the node is outside the bounding sphere
      if (distanceFromOrigin > radius) {
        // Normalize the node's position vector and scale it to the radius
        const scaleFactor = radius / distanceFromOrigin;
        nodePosition.x *= scaleFactor;
        nodePosition.y *= scaleFactor;
        nodePosition.z *= scaleFactor;
      }

      // #908: the typed array is the ONLY position sink — nothing
      // React-observable changes per tick.
      const slot = this.uidToSlot.get(id);
      if (slot !== undefined) {
        this.writeSlot(slot, nodePosition.x, nodePosition.y, nodePosition.z || 0);
      }

      const body = this.layout.getBody(id);
      if (body === undefined) return;
      body.pos.x = nodePosition.x;
      body.pos.y = nodePosition.y;
      body.pos.z = nodePosition.z;
    });
  }

  // Returns ngraph's stability verdict so the animation loop can stop on
  // convergence instead of running out a fixed timer (#907 Task 4).
  // Edge endpoints are no longer pushed anywhere per tick (#908 Task 3) —
  // LinksInstanced derives them from the two node slots each frame.
  stepLayout = (): boolean => {
    const stable = this.layout.step();
    this.updateNodes();
    this.positionsVersion++;
    return stable;
  };
}

export default SimulationStore;
