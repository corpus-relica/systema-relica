import type { Uid } from "@relica/types";
import LayoutController, { FrameScheduler } from "./LayoutController";
import LayoutRegistry from "./LayoutRegistry";
import LayoutViewState from "./LayoutViewState";
import { sphericalDefinition } from "./SphericalLayoutStrategy";
import { quintessentialDefinition } from "./QuintessentialLayoutStrategy";
import { compartmentCentres } from "./quintessentialTree";
import { bandOf } from "./quintessentialHeight";
import type { EdgeData, EntityMetadata, NodeData, Position } from "../types";
import type { LayoutContext, LayoutStrategy } from "./types";

function fixture() {
  const nodes = new Map<Uid, NodeData>(
    ["1", "2", "3"].map((id) => [id, { id, name: `${id}`, val: 1 }]),
  );
  const edges = new Map<Uid, EdgeData>();
  const metadata = new Map<Uid, EntityMetadata>();
  const frames = new Map<number, (time: number) => void>();
  let id = 0,
    now = 0;
  const scheduler: FrameScheduler = {
    request: (callback) => {
      frames.set(++id, callback);
      return id;
    },
    cancel: (key) => {
      frames.delete(key);
    },
  };
  const registry = new LayoutRegistry();
  registry.register(sphericalDefinition);
  registry.register(quintessentialDefinition);
  const instances: { steps: number; disposed: number }[] = [];
  for (const name of ["a", "b", "c"])
    registry.register({
      name,
      parseOptions: () => ({}),
      create: (): LayoutStrategy => {
        let context: LayoutContext;
        const state = { steps: 0, disposed: 0 };
        instances.push(state);
        const positions = new Map<Uid, Position>();
        const reconcile = () => {
          for (const uid of positions.keys())
            if (!context.nodes.has(uid)) positions.delete(uid);
          for (const uid of context.nodes.keys())
            if (!positions.has(uid))
              positions.set(uid, {
                x: Number(uid),
                y: (name.charCodeAt(0) - 97) * 100,
                z: 0,
              });
        };
        return {
          initialize: (value) => {
            context = value;
            reconcile();
          },
          update: (change) => {
            reconcile();
            return change.graph || !!change.metadata.length;
          },
          step: () => {
            state.steps++;
            return { stable: true, changed: false };
          },
          writeOutput: (writer) => {
            for (const [uid, p] of positions) {
              writer.position(uid, p);
              writer.node(uid, {
                scale: 1,
                extent: 1,
                background: "blue",
                text: "white",
                border: null,
              });
            }
            writer.scene(
              {
                center: { x: 0, y: (name.charCodeAt(0) - 97) * 100, z: 0 },
                radius: 10,
              },
              [],
            );
          },
          capture: () => ({ positions }),
          dispose: () => {
            state.disposed++;
          },
        };
      },
    });
  const controller = new LayoutController(
    registry,
    { nodes, edges, metadata, palette: () => new Map() },
    scheduler,
  );
  const tick = (delta = 1000 / 60) => {
    now += delta;
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((fn) => fn(now));
    expect(frames.size).toBeLessThanOrEqual(1);
  };
  const settle = () => {
    for (let i = 0; i < 180; i++) tick();
  };
  return {
    controller,
    nodes,
    edges,
    metadata,
    registry,
    frames,
    instances,
    tick,
    settle,
  };
}

it("interpolates displayed coordinates, interrupts from the display and retires obsolete work", () => {
  const s = fixture();
  s.controller.activate("a");
  s.settle();
  s.controller.activate("b");
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(0);
  for (let i = 0; i < 18; i++) s.tick();
  const y = s.controller.positions.getPositionOf("1")!.y;
  expect(y).toBeCloseTo(50, 3);
  const stale = [...s.frames.values()][0];
  s.controller.activate("c");
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(y);
  stale(90000);
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(y);
  expect(s.instances[1].disposed).toBe(1);
  s.settle();
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(200);
  expect(s.controller.state).toBe("stable");
  expect(s.frames.size).toBe(0);
  s.controller.dispose();
});

it("finishes transition and camera work while physics is paused; reduced motion snaps", () => {
  const s = fixture();
  s.controller.activate("a");
  s.settle();
  s.controller.activate("b");
  s.controller.pause();
  const steps = s.instances[1].steps;
  let cameraFrames = 0;
  s.controller.setCameraStep(() => ++cameraFrames < 5);
  s.settle();
  expect(s.instances[1].steps).toBe(steps);
  expect(s.controller.state).toBe("paused");
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(100);
  expect(cameraFrames).toBeGreaterThanOrEqual(5);
  expect(s.frames.size).toBe(0);
  s.controller.activate("c");
  s.controller.setReducedMotion(true);
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(200);
  expect(s.controller.transitioning).toBe(false);
  s.controller.dispose();
});

it("reconciles dense removal/new nodes during interpolation without resurrecting slots", () => {
  const s = fixture();
  s.controller.activate("a");
  s.controller.activate("b");
  s.tick();
  s.nodes.delete("2");
  s.nodes.set("4", { id: "4", name: "new", val: 1 });
  s.controller.change({ graph: true, metadata: ["2", "4"] });
  s.settle();
  expect(s.controller.positions.slotCount).toBe(3);
  expect(s.controller.positions.getPositionOf("2")).toBeNull();
  expect(s.controller.positions.getPositionOf("3")?.y).toBe(100);
  expect(s.controller.positions.getPositionOf("4")?.y).toBe(100);
  expect(s.controller.output.nodes.has("2")).toBe(false);
  s.controller.dispose();
});

it("restores sphere checkpoints across layout changes and route remounts; scopes views independently", () => {
  const view = new LayoutViewState();
  const otherView = new LayoutViewState();
  const s = fixture();
  s.controller.bindView(view);
  s.controller.activate("spherical");
  s.controller.pause();
  const original = s.controller.positions.capture();
  s.controller.activate("quintessential");
  s.controller.activate("spherical");
  s.settle();
  expect(s.controller.positions.capture()).toEqual(original);
  expect(s.controller.state).toBe("paused");
  s.controller.dispose();
  const next = fixture();
  next.controller.bindView(view);
  next.controller.activate("spherical");
  expect(next.controller.positions.capture()).toEqual(original);
  next.controller.bindView(otherView);
  next.controller.activate("b");
  next.settle();
  expect(next.controller.positions.getPositionOf("1")?.y).toBe(100);
  next.controller.bindView(view);
  next.controller.activate("spherical");
  expect(next.controller.positions.capture()).toEqual(original);
  next.controller.dispose();
});

it("rejects shared handles and ignores writes after logout invalidates a lease", () => {
  const view = new LayoutViewState();
  const first = fixture();
  const second = fixture();
  first.controller.bindView(view);
  first.controller.activate("a");
  expect(() => second.controller.bindView(view)).toThrow("separate");
  view.clear();
  first.controller.dispose();
  const lease = view.attach();
  expect(lease.read().size).toBe(0);
  lease.release();
  second.controller.dispose();
});

it("rejects malformed candidate output before disposing or moving the current layout", () => {
  const s = fixture();
  s.controller.activate("a");
  const dispose = jest.fn();
  s.registry.register({
    name: "bad",
    parseOptions: () => ({}),
    create: () => ({
      initialize: () => {},
      update: () => false,
      step: () => ({ stable: true, changed: false }),
      writeOutput: (w) => w.position("1", { x: NaN, y: 0, z: 0 }),
      capture: () => ({ positions: new Map() }),
      dispose,
    }),
  });
  expect(() => s.controller.activate("bad")).toThrow();
  expect(s.instances[0].disposed).toBe(0);
  expect(s.controller.positions.getPositionOf("1")?.y).toBe(0);
  expect(dispose).toHaveBeenCalledTimes(1);
  s.controller.dispose();
});

it("bounds checkpoints and preserves compatible ones when option keys are equivalent", () => {
  const s = fixture();
  const view = new LayoutViewState();
  s.controller.bindView(view);
  for (const name of ["a", "b", "c", "spherical"]) s.controller.activate(name);
  const revision = s.controller.layoutRevision;
  s.controller.activate("spherical", { nodeScale: 1, radius: 61.8 });
  expect(s.controller.layoutRevision).toBe(revision);
  s.controller.dispose();
  const lease = view.attach();
  const saved = lease.read();
  expect(saved.size).toBe(3);
  expect([...saved.keys()].some((key) => key.startsWith("a:"))).toBe(false);
  saved.clear();
  expect(lease.read().size).toBe(3);
  lease.release();
});

it("reconciles late categories and crossing/self-loop edge edits during a real plane transition", () => {
  const s = fixture();
  s.controller.activate("spherical");
  s.controller.activate("quintessential");
  s.tick();
  s.metadata.set("1", {
    uid: "1",
    nature: "individual",
    category: "physical-object",
  });
  s.metadata.set("3", { uid: "3", nature: "kind", category: "information" });
  s.edges.set("11", {
    id: "11",
    source: "1",
    target: "3",
    type: "1146",
    label: "crossing",
  });
  s.controller.change({ graph: true, metadata: ["1", "3"] });
  expect(s.controller.output.edges.get("11")?.opacity).toBe(0.2);
  s.edges.set("11", {
    id: "11",
    source: "3",
    target: "3",
    type: "1981",
    label: "self",
  });
  s.nodes.delete("1");
  s.controller.change({ graph: true });
  s.metadata.set("1", { uid: "1", nature: "individual", category: "state" });
  s.controller.change({ metadata: ["1"] });
  s.settle();
  expect(s.controller.positions.getPositionOf("1")).toBeNull();
  expect(s.controller.positions.getPositionOf("3")?.y).toBe(
    compartmentCentres(quintessentialDefinition.parseOptions(undefined)).get(
      "concept:information",
    )!.y,
  );
  expect(s.controller.output.edges.get("11")?.opacity).toBe(1);
  expect(s.controller.output.nodes.has("1")).toBe(false);
  s.controller.dispose();
});

it("restores a settled sphere while metadata is pending after remount, then updates its appearance", () => {
  const state = new LayoutViewState();
  const s = fixture();
  s.metadata.set("1", { uid: "1", nature: "kind", category: "state" });
  s.controller.bindView(state);
  s.controller.activate("spherical");
  s.controller.pause();
  const before = s.controller.positions.capture();
  s.controller.dispose();
  const next = fixture();
  next.controller.bindView(state);
  next.controller.activate("spherical");
  next.tick();
  expect(next.controller.state).toBe("paused");
  expect(next.controller.positions.capture()).toEqual(before);
  next.metadata.set("1", {
    uid: "1",
    nature: "individual",
    category: "information",
  });
  next.controller.change({ metadata: ["1"] });
  expect(next.controller.positions.capture()).toEqual(before);
  expect(next.controller.output.nodes.get("1")?.border).toBe("#4a86c5");
  next.controller.dispose();
});

it("wakes a restored quintessential view whose node changed nature while it was away (#1400)", () => {
  const view = new LayoutViewState();
  const s = fixture();
  for (const uid of ["1", "2", "3"])
    s.metadata.set(uid, { uid, nature: "kind", category: "physical-object" });
  s.controller.bindView(view);
  s.controller.activate("quintessential");
  for (let i = 0; i < 1800 && s.controller.state !== "stable"; i++) s.tick();
  expect(s.controller.state).toBe("stable");
  s.controller.dispose();
  // Same nodes, edges and categories, but node 1 is now an individual: it
  // belongs in the other tree, so the saved "stable" must not be restored.
  const next = fixture();
  for (const uid of ["1", "2", "3"])
    next.metadata.set(uid, {
      uid,
      nature: "kind",
      category: "physical-object",
    });
  next.metadata.set("1", {
    uid: "1",
    nature: "individual",
    category: "physical-object",
  });
  next.controller.bindView(view);
  next.controller.activate("quintessential");
  expect(next.controller.state).toBe("running");
  for (let i = 0; i < 1800 && next.controller.state === "running"; i++)
    next.tick();
  const centre = compartmentCentres(
    quintessentialDefinition.parseOptions(undefined),
  ).get("individual:physical-object")!;
  const p = next.controller.positions.getPositionOf("1")!;
  // Settled inside its own disc, not left on the rim nearest its old one.
  expect(Math.hypot(p.x - centre.x, p.z - centre.z)).toBeLessThan(30);
  next.controller.dispose();
});

it("flips the individuals' mode live (#1401)", () => {
  const s = fixture();
  s.metadata.set("1", {
    uid: "1",
    nature: "kind",
    category: "physical-object",
    depth: 0,
  });
  s.metadata.set("2", {
    uid: "2",
    nature: "kind",
    category: "physical-object",
    depth: 2,
  });
  s.metadata.set("3", {
    uid: "3",
    nature: "individual",
    category: "physical-object",
    depth: 2,
  });
  s.controller.setReducedMotion(true);
  const c = compartmentCentres(
    quintessentialDefinition.parseOptions(undefined),
  ).get("individual:physical-object")!;
  const band = bandOf(72, 1.618);
  const y = (uid: Uid) => s.controller.positions.getPositionOf(uid)!.y;
  const settle = () => {
    for (let i = 0; i < 3000 && s.controller.state === "running"; i++) s.tick();
  };
  s.controller.activate("quintessential");
  settle();
  expect(y("3")).toBeCloseTo(c.y - band, 4);
  expect(y("3")).toBeCloseTo(y("2"), 4);
  s.controller.activate("quintessential", { individuals: "flat" });
  settle();
  expect(y("3")).toBeCloseTo(c.y, 4);
  expect(y("2")).toBeCloseTo(c.y - band, 4);
  s.controller.activate("quintessential", { individuals: "force" });
  settle();
  expect(Math.abs(y("3") - c.y)).toBeLessThanOrEqual(band + 1e-4);
  expect(y("2")).toBeCloseTo(c.y - band, 4);
  s.controller.activate("quintessential");
  settle();
  expect(y("3")).toBeCloseTo(c.y - band, 4);
  s.controller.dispose();
});
