import LayoutController, { FrameScheduler } from "./LayoutController";
import LayoutRegistry from "./LayoutRegistry";
import { sphericalDefinition } from "./SphericalLayoutStrategy";
import type { EdgeData, NodeData } from "../types";
import type {
  LayoutContext,
  LayoutStrategy,
  LayoutChange,
  LayoutOutputWriter,
} from "./types";

class TestStrategy implements LayoutStrategy {
  context!: LayoutContext;
  changes: LayoutChange[] = [];
  steps = 0;
  disposed = 0;
  stable = false;
  constructor(readonly offset = 0) {}
  initialize(context: LayoutContext) {
    this.context = context;
  }
  update(change: LayoutChange) {
    this.changes.push(change);
    return change.graph;
  }
  step() {
    this.steps++;
    return { stable: this.stable, changed: true };
  }
  writeOutput(writer: LayoutOutputWriter) {
    for (const uid of this.context.nodes.keys()) {
      writer.position(
        uid,
        this.context.seeds.get(uid) ?? { x: uid * 2 + this.offset, y: 7, z: 9 },
      );
      writer.node(uid, {
        background: "blue",
        text: "white",
        border: "lime",
        scale: 2,
        extent: 3,
      });
    }
    for (const uid of this.context.edges.keys())
      writer.edge(uid, { color: "lime", width: 0.3, opacity: 0.4 });
    writer.scene({ center: { x: 0, y: 7, z: 0 }, radius: 20 }, [
      {
        id: "axis",
        points: [
          { x: 0, y: 7, z: 0 },
          { x: 20, y: 7, z: 0 },
        ],
        color: "red",
        opacity: 0.5,
      },
    ]);
  }
  capture() {
    return {
      positions: new Map(
        [...this.context.nodes.keys()].map((uid) => [
          uid,
          { x: 100 + uid, y: 7, z: 9 },
        ]),
      ),
    };
  }
  dispose() {
    this.disposed++;
  }
}
function setup() {
  const callbacks = new Map<number, (time: number) => void>();
  let nextId = 0,
    time = 0;
  const frames: FrameScheduler = {
    request: (fn) => {
      callbacks.set(++nextId, fn);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
  };
  const nodes = new Map<number, NodeData>();
  const edges = new Map<number, EdgeData>();
  const registry = new LayoutRegistry();
  registry.register(sphericalDefinition);
  const instances: TestStrategy[] = [];
  registry.register({
    name: "test",
    parseOptions(input) {
      const offset = (input as { offset?: number } | undefined)?.offset ?? 0;
      if (!Number.isFinite(offset)) throw new Error("Invalid offset");
      return { offset };
    },
    create: ({ offset }) => {
      const strategy = new TestStrategy(offset);
      instances.push(strategy);
      return strategy;
    },
  });
  const controller = new LayoutController(
    registry,
    {
      nodes,
      edges,
      palette: () => new Map(),
      metadata: { get: () => undefined },
    },
    frames,
  );
  const add = (uid: number) => {
    nodes.set(uid, { id: uid, name: String(uid), val: 0.25 });
    controller.positions.add(uid);
    controller.change({ graph: true });
  };
  const tick = (dt = 1000 / 60) => {
    time += dt;
    const current = [...callbacks.values()];
    callbacks.clear();
    current.forEach((fn) => fn(time));
  };
  return {
    controller,
    registry,
    nodes,
    edges,
    instances,
    callbacks,
    add,
    tick,
  };
}
it("accepts a registered strategy with positions, sizes, colors, opacity, bounds and guides", () => {
  const s = setup();
  s.add(1);
  s.add(2);
  s.edges.set(10, {
    id: 10,
    source: 1,
    target: 2,
    type: 1146,
    label: "subtype",
  });
  s.controller.activate("test");
  expect(s.controller.output.nodes.get(1)).toMatchObject({
    scale: 2,
    border: "lime",
    extent: 3,
  });
  expect(s.controller.output.edges.get(10)).toEqual({
    color: "lime",
    width: 0.3,
    opacity: 0.4,
  });
  expect(s.controller.output.guides[0].id).toBe("axis");
  expect(s.controller.output.bounds.radius).toBe(20);
  s.controller.dispose();
  expect(s.instances[0].disposed).toBe(1);
  expect(s.callbacks.size).toBe(0);
});
it("batches graph mutations, retains style-only pause, and validates before replacement", () => {
  const s = setup();
  s.controller.activate("test");
  s.controller.beginUpdate();
  s.add(1);
  s.add(2);
  s.controller.endUpdate();
  expect(s.instances[0].changes).toHaveLength(1);
  expect(s.callbacks.size).toBe(1);
  s.controller.pause();
  s.controller.change({ labels: true, metadata: [1], theme: true });
  expect(s.controller.state).toBe("paused");
  expect(s.callbacks.size).toBe(0);
  s.controller.activate("test", { offset: 0 });
  expect(s.instances).toHaveLength(1);
  expect(() => s.controller.activate("missing")).toThrow("Unknown layout");
  expect(() => s.controller.activate("test", { offset: Infinity })).toThrow();
  expect(s.instances[0].disposed).toBe(0);
  s.controller.dispose();
});
it("normalizes display cadence, distinguishes convergence/budget and retires callbacks on stop", () => {
  const s = setup();
  s.add(1);
  s.controller.activate("test");
  s.tick();
  const before = s.instances[0].steps;
  for (let i = 0; i < 120; i++) s.tick(1000 / 120);
  expect(s.instances[0].steps - before).toBe(60);
  s.instances[0].stable = true;
  for (let i = 0; i < 31; i++) s.tick();
  expect(s.controller.state).toBe("stable");
  expect(s.callbacks.size).toBe(0);
  s.instances[0].stable = false;
  s.controller.wake();
  s.tick();
  s.tick(31000);
  expect(s.controller.state).toBe("budget");
  s.controller.wake();
  const oldCallback = [...s.callbacks.values()][0];
  s.controller.dispose();
  s.controller.start();
  const next = s.instances[1];
  oldCallback(40000);
  expect(next.steps).toBe(0);
  s.controller.dispose();
});
it("retains compatible surviving checkpoint UIDs without sharing state across instances", () => {
  const s = setup();
  s.controller.setReducedMotion(true);
  s.add(1);
  s.add(2);
  s.controller.activate("test");
  s.controller.activate("test", { offset: 5 });
  s.nodes.delete(1);
  s.controller.positions.remove(1);
  s.controller.change({ graph: true });
  s.controller.activate("test");
  expect(s.controller.positions.getPositionOf(2)?.x).toBe(102);
  expect(s.controller.positions.getPositionOf(1)).toBeNull();
  expect(s.controller.output.nodes.has(1)).toBe(false);
  const other = setup();
  expect(other.controller.positions.slotCount).toBe(0);
  s.controller.dispose();
  other.controller.dispose();
});
