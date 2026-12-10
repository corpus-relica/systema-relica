import {
  ANYTHING,
  ASPECT,
  INFORMATION,
  OCCURRENCE,
  PHYSICAL_OBJECT,
  RELATION,
  ROLE,
  SPECIALIZATION,
  STATE,
  type Uid,
} from "@relica/types";
import QuintessentialLayoutStrategy, {
  quintessentialDefinition,
} from "./QuintessentialLayoutStrategy";
import PlaneSolver from "./PlaneSolver";
import LayoutRegistry from "./LayoutRegistry";
import LayoutController, { FrameScheduler } from "./LayoutController";
import { sphericalDefinition } from "./SphericalLayoutStrategy";
import LayoutOutput from "./LayoutOutput";
import PositionStore from "../stores/PositionStore";
import { entityAppearance } from "./entityAppearance";
import {
  compartmentCentres,
  compartmentOf,
  type Compartment,
} from "./quintessentialTree";
import type { EdgeData, EntityMetadata, NodeData, Position } from "../types";
import { bandOf } from "./quintessentialHeight";
import type { LayoutChange } from "./types";
import type { Layout } from "ngraph.forcelayout";
import type { Graph } from "ngraph.graph";

const categories: EntityMetadata["category"][] = [
  "physical-object",
  "aspect",
  "information",
  "role",
  "relation",
  "state",
  "occurrence",
  "anything",
];
const roots: Uid[] = [
  PHYSICAL_OBJECT,
  ASPECT,
  INFORMATION,
  ROLE,
  RELATION,
  STATE,
  OCCURRENCE,
  ANYTHING,
];
/**
 * The fixtures count their things 1, 2, 3 … and add and subtract to link them;
 * a UID is the count as text (#33). `u` takes a count or a UID.
 */
const u = (n: number | Uid): Uid => String(n);
/** A fixture UID's count (fixture UIDs are digits). */
const countOf = (uid: number | Uid) => Number(uid);
const centresFor = (options: Record<string, unknown> = {}) =>
  compartmentCentres(quintessentialDefinition.parseOptions(options));
const centres = centresFor();
/**
 * The fixture's metadata: categories in turn, odd UIDs kinds, even
 * individuals, except that roles and `anything` are always kinds (an
 * individual of either has no compartment, #1401).
 */
const fixtureMetadata = (uid: number | Uid): EntityMetadata => {
  const n = countOf(uid);
  const category = categories[(n - 1) % 8];
  return {
    uid: u(uid),
    category,
    nature:
      n % 2 || category === "role" || category === "anything"
        ? "kind"
        : "individual",
  };
};
const centreOf = (uid: number | Uid, c = centres) =>
  c.get(compartmentOf(fixtureMetadata(uid))!)!;
/** Horizontal offset from a compartment centre. */
const offset = (p: Position, c: Position) => ({ x: p.x - c.x, z: p.z - c.z });
/** The position store keeps float32, so compare published positions loosely. */
const expectNear = (p: Position | null | undefined, q: Position) => {
  expect(p).toBeTruthy();
  for (const axis of ["x", "y", "z"] as const)
    expect(p![axis]).toBeCloseTo(q[axis], 4);
};
const graphChange: LayoutChange = {
  graph: true,
  labels: false,
  metadata: [],
  theme: false,
  anchors: new Map(),
};
const metadataChange = (...uids: Uid[]): LayoutChange => ({
  ...graphChange,
  graph: false,
  metadata: uids,
});
const node = (id: number | Uid): NodeData => ({
  id: u(id),
  name: String(id),
  val: 0.25,
});
const edge = (
  id: number | Uid,
  source: number | Uid,
  target: number | Uid,
  type: number | Uid = SPECIALIZATION,
): EdgeData => ({
  id: u(id),
  source: u(source),
  target: u(target),
  type: u(type),
  label: "fact",
});
function setup(count = 8, options?: unknown) {
  const nodes = new Map<Uid, NodeData>();
  const edges = new Map<Uid, EdgeData>();
  const metadata = new Map<Uid, EntityMetadata>();
  const seeds = new Map<Uid, Position>();
  for (let i = 1; i <= count; i++) {
    nodes.set(u(i), node(i));
    metadata.set(u(i), fixtureMetadata(i));
    seeds.set(u(i), { x: (i % 17) - 8, y: 100, z: (i % 13) - 6 });
  }
  const palette = new Map([
    ["1146", "#123456"],
    ["4907", "#654321"],
  ]);
  const context = {
    nodes,
    edges,
    metadata,
    seeds,
    palette: () => palette,
  };
  const strategy = new QuintessentialLayoutStrategy(
    quintessentialDefinition.parseOptions(options),
  );
  strategy.initialize(context);
  const positions = new PositionStore();
  nodes.forEach((n) => positions.add(n.id));
  const output = new LayoutOutput(positions, context);
  strategy.writeOutput(output);
  const publish = () => {
    nodes.forEach((n) => positions.add(n.id));
    for (const uid of positions.capture().keys())
      if (!nodes.has(u(uid))) positions.remove(uid);
    output.prune();
    strategy.writeOutput(output);
  };
  return { ...context, strategy, positions, output, publish, palette };
}
function internals(strategy: QuintessentialLayoutStrategy) {
  return strategy as unknown as {
    planes: Map<Compartment, PlaneSolver>;
    edgePlanes: Map<Uid, string>;
    incident: Map<Uid, Set<number>>;
  };
}
function physics(plane: PlaneSolver) {
  return plane as unknown as {
    layout: Layout<Graph>;
    graph: Graph;
    links: Map<Uid, { data: EdgeData }>;
  };
}
function settle(strategy: QuintessentialLayoutStrategy, limit = 1800) {
  for (let i = 0; i < limit; i++)
    if (strategy.step(1 / 60).stable) return i + 1;
  throw new Error("Fixture did not converge");
}

it("validates options and canonicalizes explicit defaults without disturbing an active strategy", () => {
  const registry = new LayoutRegistry();
  registry.register(quintessentialDefinition);
  const normalized = quintessentialDefinition.parseOptions(undefined);
  expect(registry.prepare("quintessential").key).toBe(
    registry.prepare("quintessential", { ...normalized }).key,
  );
  for (const bad of [
    [],
    new Date(),
    { bad: 1 },
    { radius: NaN },
    { spacing: 0 },
    { nodeScale: -1 },
    { nodeScale: 1e-100 },
    { spacing: 1e39 },
    { radius: 1 },
    { gap: -1 },
    { gap: NaN },
    { gap: "12" },
    { gap: 1e39 },
    { order: categories.slice(1) },
    { order: categories.map(() => "anything") },
    { order: [...categories.slice(1), "unknown"] },
    { shape: "sphere" },
    { shape: 1 },
    { trees: "three" },
    { trees: 2 },
    { treeGap: -1 },
    { treeGap: NaN },
    { treeGap: "42" },
    { treeGap: 1e39 },
    { individuals: "up" },
    { individuals: 1 },
  ])
    expect(() => registry.prepare("quintessential", bad)).toThrow();
  expect(quintessentialDefinition.parseOptions({ gap: 0 }).gap).toBe(0);
  expect(quintessentialDefinition.parseOptions({ shape: "flat" }).shape).toBe(
    "flat",
  );
  // The column stacks eight planes closer than the trees' four levels.
  expect(
    quintessentialDefinition.parseOptions({ shape: "column" }).spacing,
  ).toBe(24);
  expect(quintessentialDefinition.parseOptions(undefined).order).toEqual(
    categories,
  );
  // Two trees, a disc radius apart, unless told otherwise.
  expect(quintessentialDefinition.parseOptions(undefined)).toMatchObject({
    trees: "two",
    treeGap: 42,
  });
  // Individuals at their kind's height unless told otherwise (#1401); with
  // one tree they share their kinds' cylinders, so always there.
  expect(quintessentialDefinition.parseOptions(undefined).individuals).toBe(
    "kind",
  );
  expect(
    quintessentialDefinition.parseOptions({ individuals: "flat" }).individuals,
  ).toBe("flat");
  expect(
    registry.prepare("quintessential", { individuals: "flat" }).key,
  ).not.toBe(registry.prepare("quintessential").key);
  expect(
    quintessentialDefinition.parseOptions({
      trees: "one",
      individuals: "force",
    }).individuals,
  ).toBe("kind");
  expect(quintessentialDefinition.parseOptions({ radius: 25 }).treeGap).toBe(
    25,
  );
  expect(quintessentialDefinition.parseOptions({ treeGap: 0 }).treeGap).toBe(0);
  expect(quintessentialDefinition.parseOptions({ trees: "one" }).trees).toBe(
    "one",
  );
  expect(setup(0, { trees: "one" }).output.guides).toHaveLength(8);
  const s = setup(0);
  // Eight concept compartments and six individual ones (no role, no anything).
  expect(s.output.guides).toHaveLength(14);
  expect(s.strategy.step(1 / 60)).toEqual({
    changed: false,
    stable: true,
  });
  expect(s.strategy.capture().positions.size).toBe(0);
  const { center, radius } = s.output.bounds;
  for (const c of centres.values())
    expect(
      Math.hypot(
        Math.hypot(c.x - center.x, c.z - center.z) + 42,
        c.y - center.y,
      ),
    ).toBeLessThan(radius);
  s.strategy.dispose();
});

it("draws each compartment as a cylinder and bounds the cylinders whole (#1401)", () => {
  for (const [options, height] of [
    [{}, 60],
    [{ shape: "flat" }, 60],
    [{ shape: "column" }, 20],
  ] as const) {
    const s = setup(0, options);
    const c = centresFor(options);
    const { center, radius } = s.output.bounds;
    for (const guide of s.output.guides) {
      const centre = c.get(
        guide.id.slice("quintessential:".length) as Compartment,
      )!;
      expect(guide.tube).toEqual({
        center: centre,
        radius: 42,
        height,
        wallOpacity: 0.015,
      });
      for (const side of [1, -1])
        expect(
          Math.hypot(
            Math.hypot(centre.x - center.x, centre.z - center.z) + 42,
            centre.y + (side * height) / 2 - center.y,
          ),
        ).toBeLessThan(radius);
    }
    s.strategy.dispose();
  }
});

it("refuses a tube it can't draw", () => {
  const positions = new PositionStore();
  const output = new LayoutOutput(positions, {
    nodes: new Map(),
    edges: new Map(),
  });
  const bounds = { center: { x: 0, y: 0, z: 0 }, radius: 10 };
  const guide = (tube: Record<string, unknown>) => ({
    id: "g",
    points: [],
    color: "red",
    opacity: 0.25,
    tube: {
      center: { x: 0, y: 0, z: 0 },
      radius: 1,
      height: 2,
      wallOpacity: 0.07,
      ...tube,
    },
  });
  expect(() => output.scene(bounds, [guide({})])).not.toThrow();
  expect(() => output.scene(bounds, [guide({ height: 0 })])).not.toThrow();
  for (const bad of [
    { radius: 0 },
    { height: -1 },
    { height: NaN },
    { wallOpacity: 2 },
    { center: { x: 0, y: Infinity, z: 0 } },
  ])
    expect(() => output.scene(bounds, [guide(bad) as never])).toThrow(
      "Invalid layout guide",
    );
});

it("keeps a stable circle per compartment and category-root anchors in the concepts' tree without synthesizing nodes", () => {
  const s = setup();
  for (let i = 0; i < 8; i++) {
    s.nodes.set(u(roots[i]), node(roots[i]));
    s.metadata.set(u(roots[i]), {
      uid: roots[i],
      category: categories[i],
      nature: i === 7 ? "anything" : "kind",
    });
    s.edges.set(u(100 + i), edge(100 + i, i + 1, roots[i]));
  }
  s.strategy.update(graphChange);
  settle(s.strategy);
  s.publish();
  const { center, radius } = s.output.bounds;
  for (let i = 0; i < 8; i++) {
    const c = centres.get(`concept:${categories[i]}`)!;
    expectNear(s.positions.getPositionOf(u(roots[i])), c);
    expect(s.positions.getPositionOf(u(i + 1))?.y).toBe(centreOf(i + 1).y);
  }
  const compartments = [
    ...categories.map((c) => `concept:${c}`),
    ...categories
      .filter((c) => c !== "role" && c !== "anything")
      .map((c) => `individual:${c}`),
  ] as Compartment[];
  expect(s.output.guides.map((g) => g.id)).toEqual(
    compartments.map((c) => `quintessential:${c}`),
  );
  for (const [i, guide] of s.output.guides.entries()) {
    const c = centres.get(compartments[i])!;
    expect(guide.points[0]).toEqual(guide.points[guide.points.length - 1]);
    for (const point of guide.points) {
      expect(point.y).toBe(c.y);
      expect(Math.hypot(point.x - c.x, point.z - c.z)).toBeCloseTo(42);
      expect(
        Math.hypot(point.x - center.x, point.y - center.y, point.z - center.z),
      ).toBeLessThan(radius);
    }
  }
  expect([...s.strategy.capture().positions.keys()].sort()).toEqual(
    [...s.nodes.keys()].sort(),
  );
  const guides = s.output.guides;
  s.nodes.delete(u(roots[0]));
  s.edges.delete("100");
  s.strategy.update(graphChange);
  s.publish();
  expect(s.strategy.capture().positions.has(u(roots[0]))).toBe(false);
  expect(s.output.guides).toBe(guides);
  expect(s.output.nodes.get("730000")?.background).toBe("#fff");
  s.strategy.dispose();
});

it("repairs only affected springs on category, endpoint, type and self-loop changes", () => {
  const s = setup(9);
  s.edges.set("10", edge("10", "1", "9"));
  s.edges.set("11", edge("11", "1", "9"));
  s.edges.set("12", edge("12", "1", "2", 4907));
  s.edges.set("13", edge("13", "3", "3"));
  s.strategy.update(graphChange);
  s.publish();
  const state = internals(s.strategy);
  const physical = physics(state.planes.get("concept:physical-object")!);
  expect(physical.links.size).toBe(2);
  expect(state.edgePlanes.size).toBe(2);
  expect(s.output.edges.get("12")).toEqual({
    color: "#654321",
    width: 0.05,
    opacity: 0.2,
  });
  expect(s.output.edges.has("13")).toBe(true);
  const unrelated = physics(
    state.planes.get("concept:information")!,
  ).layout.getBody("3");
  s.metadata.set("9", {
    uid: "9",
    category: "aspect",
    nature: "individual",
  });
  s.strategy.update(metadataChange("9"));
  expect(physical.links.size).toBe(0);
  expect(state.edgePlanes.size).toBe(0);
  s.metadata.set("1", { uid: "1", category: "aspect", nature: "individual" });
  s.strategy.update(metadataChange("1"));
  const aspect = physics(state.planes.get("individual:aspect")!);
  expect(aspect.links.size).toBe(3);
  s.edges.set("10", edge("10", "1", "2", 4907));
  s.edges.set("11", edge("11", "1", "1"));
  s.strategy.update(graphChange);
  expect(aspect.links.get("10")?.data).toMatchObject({
    source: "1",
    target: "2",
    type: "4907",
  });
  expect(aspect.links.has("11")).toBe(false);
  s.edges.set("11", edge("11", "2", "9"));
  s.strategy.update(graphChange);
  expect(aspect.links.has("11")).toBe(true);
  expect(
    physics(state.planes.get("concept:information")!).layout.getBody("3"),
  ).toBe(unrelated);
  s.nodes.delete("9");
  s.edges.delete("11");
  s.strategy.update(graphChange);
  s.publish();
  expect(aspect.layout.getBody("9")).toBeUndefined();
  expect(s.positions.slotCount).toBe(8);
  expect(s.output.edges.size).toBe(s.edges.size);
  s.strategy.dispose();
  expect(state.edgePlanes.size).toBe(0);
  expect(state.incident.size).toBe(0);
});

it("keeps neutral pending nodes visible, migrates without classifier facts and ignores removed UIDs", () => {
  const s = setup(0);
  s.nodes.set("1", node("1"));
  s.nodes.set("2", node("2"));
  s.edges.set("10", edge("10", "1", "2", 4907));
  expect(s.strategy.update(graphChange)).toBe(false);
  s.publish();
  // Pending sits at the centre of the bounds, in no compartment.
  expectNear(s.positions.getPositionOf("1"), s.output.bounds.center);
  expect(s.output.nodes.get("1")?.background).toBe("#999");
  expect(internals(s.strategy).edgePlanes.size).toBe(0);
  s.nodes.delete("2");
  s.edges.delete("10");
  s.strategy.update(graphChange);
  s.metadata.set("1", { uid: "1", category: "anything", nature: "kind" });
  s.metadata.set("2", {
    uid: "2",
    category: "occurrence",
    nature: "individual",
  });
  expect(s.strategy.update(metadataChange("1", "2"))).toBe(true);
  s.publish();
  expect(s.positions.getPositionOf("1")?.y).toBe(
    centres.get("concept:anything")!.y,
  );
  expect(s.output.nodes.get("1")?.background).toBe("#C5A58D");
  expect(s.strategy.capture().positions.has("2")).toBe(false);
  expect(s.output.nodes.size).toBe(1);
  s.strategy.dispose();
});

it("sleeps locally and leaves unrelated planes and positions untouched during appearance updates", () => {
  // In one tree a nature change moves nothing (with two trees, see the #1400 tests).
  const s = setup(8, { trees: "one" });
  const oneTree = centresFor({ trees: "one" });
  settle(s.strategy);
  s.publish();
  const state = internals(s.strategy);
  const unrelated = physics(state.planes.get("concept:aspect")!).layout;
  const spy = jest.spyOn(unrelated, "step");
  const old = s.positions.capture(),
    version = s.positions.positionsVersion;
  s.metadata.set("1", {
    uid: "1",
    category: "physical-object",
    nature: "individual",
  });
  expect(s.strategy.update(metadataChange("1"))).toBe(false);
  s.strategy.writeOutput(s.output);
  expect(s.positions.positionsVersion).toBe(version);
  expect(s.output.nodes.get("1")?.border).toBe("#8d70c9");
  expect(
    s.strategy.update({ ...metadataChange(), labels: true, theme: true }),
  ).toBe(false);
  expect(s.strategy.step(1 / 60)).toEqual({
    changed: false,
    stable: true,
  });
  s.metadata.set("1", { uid: "1", category: "role", nature: "individual" });
  s.strategy.update(metadataChange("1"));
  for (let i = 0; i < 10; i++) s.strategy.step(1 / 60);
  s.publish();
  expect(spy).not.toHaveBeenCalled();
  expect(s.positions.getPositionOf("2")).toEqual(old.get("2"));
  expect(s.positions.getPositionOf("1")?.y).toBe(
    oneTree.get("concept:role")!.y,
  );
  s.strategy.dispose();
});

it("constrains radial motion and removes outward velocity even under sustained rim pressure", () => {
  // An off-axis centre: the rim is around the compartment, not the world axis.
  const center = { x: 30, y: 12, z: -20 };
  const plane = new PlaneSolver(center, "730044", 5, 1);
  plane.beginUpdate();
  plane.add("1", { x: 130, y: 99, z: -20 });
  plane.endUpdate();
  const internal = physics(plane);
  internal.layout.simulator.addForce("outward-test", () => {
    internal.layout.getBody("1")!.force.x += 100;
  });
  for (let i = 0; i < 200; i++) {
    plane.step();
    const p = plane.position("1")!;
    const local = { x: p.x - center.x, z: p.z - center.z };
    expect(plane.local("1")!.x).toBeCloseTo(local.x);
    expect(Math.hypot(local.x, local.z)).toBeLessThanOrEqual(5.000001);
    expect(p.y).toBe(12);
    const body = internal.layout.getBody("1")!;
    expect(
      body.velocity.x * local.x + body.velocity.y * local.z,
    ).toBeLessThanOrEqual(1e-9);
  }
  expect(plane.awake).toBe(false);
  plane.dispose();
  plane.dispose();
  expect(internal.graph.getNodesCount()).toBe(0);
  expect(internal.layout.simulator.bodies).toHaveLength(0);
  expect(plane.step()).toBe(false);
});

it("pins nothing in a plane without a root", () => {
  const center = { x: 30, y: 12, z: -20 };
  const plane = new PlaneSolver(center, null, 40, 1);
  plane.beginUpdate();
  plane.add("730044", { x: 40, y: 12, z: -20 });
  plane.endUpdate();
  expect(physics(plane).layout.getBody("730044")!.isPinned).toBe(false);
  expect(plane.local("730044")).toEqual({ x: 10, z: 0 });
  plane.dispose();
});

it.each([8, 100, 1000])(
  "keeps %i mixed nodes finite and bounded with independent plane physics",
  (count) => {
    const s = setup(count, { radius: 25, spacing: 12, nodeScale: 1.5 });
    for (let uid = 1; uid <= count; uid++) {
      if (uid + 8 <= count) s.edges.set(u(uid), edge(uid, uid, uid + 8));
      if (uid < count)
        s.edges.set(u(count + uid), edge(count + uid, uid, uid + 1, 4907));
    }
    s.strategy.update(graphChange);
    for (let i = 0; i < 120; i++) s.strategy.step(1 / 60);
    s.publish();
    expect(s.positions.slotCount).toBe(count);
    const small = centresFor({ radius: 25, spacing: 12 });
    for (const [uid, p] of s.strategy.capture().positions) {
      expect([p.x, p.y, p.z].every(Number.isFinite)).toBe(true);
      const c = centreOf(uid, small);
      expect(p.y).toBe(c.y);
      const o = offset(p, c);
      expect(Math.hypot(o.x, o.z) + 1.618 * 1.5).toBeLessThanOrEqual(25.000001);
    }
    expect(s.output.edges.size).toBe(s.edges.size);
    s.strategy.dispose();
  },
);

it("preserves approved semantic label treatment for every nature/category", () => {
  for (const category of categories)
    for (const nature of [
      "kind",
      "individual",
      "qualification",
      "anything",
    ] as const) {
      const appearance = entityAppearance(
        "1",
        { uid: "1", category, nature },
        2,
      );
      expect(appearance.extent).toBe(3.236);
      expect(appearance.scale).toBe(2);
      if (nature === "individual") {
        expect(appearance.background).toBe("#08090D");
        expect(appearance.text).toBe(appearance.border);
      } else {
        expect(appearance.border).toBeNull();
        expect(appearance.text).toBe("#333");
      }
    }
});

it("uses one controller frame chain, sleeps, restarts and cancels fully", () => {
  const s = setup();
  s.strategy.dispose();
  const frames = new Map<number, (time: number) => void>();
  let next = 0;
  const scheduler: FrameScheduler = {
    request: (cb) => {
      frames.set(++next, cb);
      return next;
    },
    cancel: (id) => {
      frames.delete(id);
    },
  };
  const registry = new LayoutRegistry();
  registry.register(sphericalDefinition);
  registry.register(quintessentialDefinition);
  const controller = new LayoutController(registry, s, scheduler);
  controller.activate("quintessential");
  for (let i = 0; frames.size && i < 1800; i++) {
    expect(frames.size).toBe(1);
    const [id, cb] = frames.entries().next().value!;
    frames.delete(id);
    cb((i * 1000) / 60);
  }
  expect(controller.state).toBe("stable");
  expect(frames.size).toBe(0);
  const before = controller.positions.capture();
  controller.activate("quintessential", {
    ...quintessentialDefinition.parseOptions(undefined),
  });
  expect(frames.size).toBe(0);
  expect(() => controller.activate("quintessential", { order: [] })).toThrow();
  expect(controller.positions.capture()).toEqual(before);
  controller.dispose();
  controller.start();
  expect(controller.positions.capture()).toEqual(before);
  controller.dispose();
  expect(frames.size).toBe(0);
});

it("aligns crossing endpoints' offsets from their centres without plane-order bias or changing category Y", () => {
  const unlinked = setup(16),
    linked = setup(16),
    reordered = setup(16);
  // Step the planes in the opposite order: alignment must not depend on it.
  const planes = internals(reordered.strategy).planes;
  const reversed = [...planes].reverse();
  planes.clear();
  for (const [category, plane] of reversed) planes.set(category, plane);
  for (const s of [linked, reordered]) {
    for (let uid = 1; uid <= 8; uid++)
      s.edges.set(u(uid), edge(uid, uid, uid === 8 ? 9 : uid + 9));
    expect(s.strategy.update(graphChange)).toBe(true);
  }
  for (let i = 0; i < 300; i++) {
    unlinked.strategy.step(1 / 60);
    linked.strategy.step(1 / 60);
    reordered.strategy.step(1 / 60);
  }
  const distance = (s: ReturnType<typeof setup>) => {
    const positions = s.strategy.capture().positions;
    return [...linked.edges.values()].reduce((sum, e) => {
      const a = offset(positions.get(u(e.source))!, centreOf(e.source)),
        b = offset(positions.get(u(e.target))!, centreOf(e.target));
      return sum + Math.hypot(a.x - b.x, a.z - b.z);
    }, 0);
  };
  expect(distance(linked)).toBeLessThan(distance(unlinked) * 0.2);
  for (const [uid, p] of linked.strategy.capture().positions) {
    const q = reordered.strategy.capture().positions.get(u(uid))!;
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.z).toBeCloseTo(p.z, 9);
    expect(q.y).toBe(p.y);
    expect(p.y).toBe(centreOf(uid).y);
  }
  for (const s of [unlinked, linked, reordered]) s.strategy.dispose();
});

it("caps parallel crossing pulls and leaves unrelated planes alone", () => {
  const single = setup(8),
    multiple = setup(8),
    unlinked = setup(8);
  single.edges.set("1", edge("1", "1", "2"));
  for (let i = 1; i <= 100; i++) multiple.edges.set(u(i), edge(i, 1, 2));
  single.strategy.update(graphChange);
  multiple.strategy.update(graphChange);
  for (let i = 0; i < 150; i++) {
    for (const s of [single, multiple, unlinked]) s.strategy.step(1 / 60);
  }
  const a = single.strategy.capture().positions,
    b = multiple.strategy.capture().positions;
  for (const [uid, p] of a) {
    expect(b.get(u(uid))!.x).toBeCloseTo(p.x, 9);
    expect(b.get(u(uid))!.z).toBeCloseTo(p.z, 9);
  }
  expect(a.get("3")).toEqual(unlinked.strategy.capture().positions.get("3"));
  for (const s of [single, multiple, unlinked]) s.strategy.dispose();
});

it("separates a crowded plane and keeps roots pinned under crossing attraction", () => {
  const s = setup(0);
  for (let uid = 1; uid <= 24; uid++) {
    s.nodes.set(u(uid), node(uid));
    // Kinds, so their springs to the root stay inside its compartment.
    s.metadata.set(u(uid), {
      uid: u(uid),
      category: "physical-object",
      nature: "kind",
    });
    s.edges.set(u(uid), edge(uid, uid, roots[0]));
  }
  for (let i = 0; i < 2; i++) {
    s.nodes.set(u(roots[i]), node(roots[i]));
    s.metadata.set(u(roots[i]), {
      uid: roots[i],
      category: categories[i],
      nature: "kind",
    });
  }
  s.edges.set("100", edge("100", roots[0], roots[1]));
  s.strategy.update(graphChange);
  for (let i = 0; i < 600; i++) s.strategy.step(1 / 60);
  const positions = s.strategy.capture().positions;
  const leaves = [...positions]
    .filter(([uid]) => countOf(uid) <= 24)
    .map(([, p]) => offset(p, centres.get("concept:physical-object")!));
  const meanRadius =
    leaves.reduce((sum, p) => sum + Math.hypot(p.x, p.z), 0) / leaves.length;
  expect(meanRadius).toBeGreaterThan(14);
  expect(meanRadius).toBeLessThan(40.382);
  expect(positions.get(u(roots[0]))).toEqual(
    centres.get("concept:physical-object"),
  );
  expect(positions.get(u(roots[1]))).toEqual(centres.get("concept:aspect"));
  s.strategy.dispose();
});

it("wakes sleeping crossing endpoints and removes coupling on deletion or pending metadata", () => {
  const s = setup(2);
  settle(s.strategy);
  s.edges.set("1", edge("1", "1", "2"));
  expect(s.strategy.update(graphChange)).toBe(true);
  expect(s.strategy.step(1 / 60).changed).toBe(true);
  settle(s.strategy);
  expect(s.strategy.step(1 / 60)).toEqual({
    changed: false,
    stable: true,
  });
  s.metadata.delete("2");
  expect(s.strategy.update(metadataChange("2"))).toBe(true);
  expect(() => settle(s.strategy)).not.toThrow();
  s.metadata.set("2", { uid: "2", nature: "kind", category: "aspect" });
  s.strategy.update(metadataChange("2"));
  settle(s.strategy);
  s.edges.delete("1");
  expect(s.strategy.update(graphChange)).toBe(true);
  settle(s.strategy);
  expect(s.strategy.step(1 / 60)).toEqual({
    changed: false,
    stable: true,
  });
  s.nodes.delete("2");
  s.strategy.update(graphChange);
  expect(() => s.strategy.step(1 / 60)).not.toThrow();
  s.strategy.dispose();
});

it("resolves a coincident pending batch and preserves bounded seeds on category moves and reloads", () => {
  const s = setup(0);
  for (let uid = 1; uid <= 30; uid++) s.nodes.set(u(uid), node(uid));
  s.strategy.update(graphChange);
  for (let uid = 1; uid <= 30; uid++)
    s.metadata.set(u(uid), {
      uid: u(uid),
      nature: "individual",
      category: "physical-object",
    });
  s.strategy.update(metadataChange(...s.nodes.keys()));
  for (let i = 0; i < 300; i++) s.strategy.step(1 / 60);
  const before = offset(
    s.strategy.capture().positions.get("1")!,
    centres.get("individual:physical-object")!,
  );
  expect(Math.hypot(before.x, before.z)).toBeGreaterThan(0);
  s.metadata.set("1", {
    uid: "1",
    nature: "individual",
    category: "information",
  });
  s.strategy.update(metadataChange("1"));
  // A category move keeps the offset from the compartment centre.
  const target = centres.get("individual:information")!;
  const moved = s.strategy.capture().positions.get("1")!;
  expect(offset(moved, target).x).toBeCloseTo(before.x, 9);
  expect(offset(moved, target).z).toBeCloseTo(before.z, 9);
  expect(moved.y).toBe(target.y);
  s.nodes.delete("1");
  s.strategy.update(graphChange);
  s.nodes.set("1", node("1"));
  s.strategy.update(graphChange);
  s.publish();
  for (const p of s.positions.capture().values())
    expect([p.x, p.y, p.z].every(Number.isFinite)).toBe(true);
  expect(s.positions.slotCount).toBe(30);
  s.strategy.dispose();
});

describe("two trees (#1400)", () => {
  const natures = ["kind", "individual", "qualification", "anything"] as const;
  /** One entity per nature and category, with its expected compartment. */
  const pairs = natures.flatMap((nature) =>
    categories.map((category) => ({
      nature,
      category,
      compartment: (nature !== "individual"
        ? `concept:${category}`
        : category === "role" || category === "anything"
          ? undefined
          : `individual:${category}`) as Compartment | undefined,
    })),
  );
  const fromMetadata = (s: ReturnType<typeof setup>) => {
    for (const [i, { nature, category }] of pairs.entries()) {
      s.nodes.set(u(i + 1), node(i + 1));
      s.metadata.set(u(i + 1), { uid: u(i + 1), nature, category });
    }
    s.strategy.update(graphChange);
    settle(s.strategy);
    return s.strategy.capture().positions;
  };
  const inside = (p: Position, c: Position) =>
    p.y === c.y && Math.hypot(p.x - c.x, p.z - c.z) <= 42;

  it("puts each nature and category in its tree and compartment", () => {
    const s = setup(0);
    const positions = fromMetadata(s);
    for (const [i, { nature, category, compartment }] of pairs.entries()) {
      const p = positions.get(u(i + 1))!;
      expect({
        nature,
        category,
        // An individual with no compartment waits like pending metadata.
        inside: compartment
          ? inside(p, centres.get(compartment)!)
          : JSON.stringify(p) === JSON.stringify(s.output.bounds.center),
      }).toEqual({ nature, category, inside: true });
    }
    s.strategy.dispose();
  });

  it("gives a role individual, or an individual in no category, no compartment (#1401)", () => {
    const s = setup(0);
    s.nodes.set("1", node("1"));
    s.metadata.set("1", { uid: "1", nature: "individual", category: "role" });
    s.nodes.set("2", node("2"));
    s.metadata.set("2", {
      uid: "2",
      nature: "individual",
      category: "anything",
    });
    s.strategy.update(graphChange);
    const positions = s.strategy.capture().positions;
    for (const uid of [1, 2])
      expect(positions.get(u(uid))).toEqual(s.output.bounds.center);
    for (const compartment of ["individual:role", "individual:anything"])
      expect(internals(s.strategy).planes.has(compartment as Compartment)).toBe(
        false,
      );
    s.strategy.dispose();
  });

  it("puts every entity in the concepts' tree with one tree", () => {
    const s = setup(0, { trees: "one" });
    const oneTree = centresFor({ trees: "one" });
    const positions = fromMetadata(s);
    for (const [i, { category }] of pairs.entries())
      expect(
        inside(positions.get(u(i + 1))!, oneTree.get(`concept:${category}`)!),
      ).toBe(true);
    s.strategy.dispose();
  });

  it("pins the category roots in the concepts' tree only", () => {
    const s = setup(0);
    // The physical-object root as a kind, and (as no real entity is) an individual.
    s.nodes.set("730044", node("730044"));
    s.metadata.set("730044", {
      uid: "730044",
      nature: "kind",
      category: "physical-object",
    });
    s.strategy.update(graphChange);
    settle(s.strategy);
    expectNear(
      s.strategy.capture().positions.get("730044"),
      centres.get("concept:physical-object")!,
    );
    s.metadata.set("730044", {
      uid: "730044",
      nature: "individual",
      category: "physical-object",
    });
    s.strategy.update(metadataChange("730044"));
    const plane = internals(s.strategy).planes.get(
      "individual:physical-object",
    )!;
    expect(physics(plane).layout.getBody("730044")!.isPinned).toBe(false);
    s.strategy.dispose();
  });

  it("moves a node between the trees, keeping its offset and height", () => {
    const s = setup(0);
    for (let uid = 1; uid <= 6; uid++) {
      s.nodes.set(u(uid), node(uid));
      s.metadata.set(u(uid), {
        uid: u(uid),
        nature: "kind",
        category: "aspect",
      });
    }
    s.strategy.update(graphChange);
    settle(s.strategy);
    const kind = centres.get("concept:aspect")!,
      individual = centres.get("individual:aspect")!;
    const before = offset(s.strategy.capture().positions.get("1")!, kind);
    expect(Math.hypot(before.x, before.z)).toBeGreaterThan(0);
    s.metadata.set("1", { uid: "1", nature: "individual", category: "aspect" });
    expect(s.strategy.update(metadataChange("1"))).toBe(true);
    const moved = s.strategy.capture().positions.get("1")!;
    expect(offset(moved, individual).x).toBeCloseTo(before.x, 9);
    expect(offset(moved, individual).z).toBeCloseTo(before.z, 9);
    expect(moved.y).toBe(kind.y);
    s.strategy.dispose();
  });

  it("leaves a kind that becomes a value where it is", () => {
    const s = setup(0);
    s.nodes.set("1", node("1"));
    s.metadata.set("1", { uid: "1", nature: "kind", category: "aspect" });
    s.strategy.update(graphChange);
    settle(s.strategy);
    const before = s.strategy.capture().positions.get("1");
    s.metadata.set("1", {
      uid: "1",
      nature: "qualification",
      category: "aspect",
    });
    expect(s.strategy.update(metadataChange("1"))).toBe(false);
    expect(s.strategy.step(1 / 60)).toEqual({ changed: false, stable: true });
    expect(s.strategy.capture().positions.get("1")).toEqual(before);
    s.strategy.dispose();
  });

  it("lines an individual up with its kind across the trees", () => {
    const linked = setup(0),
      unlinked = setup(0);
    for (const s of [linked, unlinked]) {
      for (let uid = 1; uid <= 8; uid++) {
        s.nodes.set(u(uid), node(uid));
        // Kinds 1–4, individuals 5–8, each individual of kind uid − 4.
        s.metadata.set(u(uid), {
          uid: u(uid),
          nature: uid <= 4 ? "kind" : "individual",
          category: "physical-object",
        });
      }
    }
    for (let uid = 5; uid <= 8; uid++)
      linked.edges.set(u(uid), edge(uid, uid, uid - 4, 1225));
    for (const s of [linked, unlinked]) {
      s.strategy.update(graphChange);
      for (let i = 0; i < 300; i++) s.strategy.step(1 / 60);
      s.publish();
    }
    expect(linked.output.edges.get("5")?.opacity).toBe(0.2);
    const apart = (s: ReturnType<typeof setup>) => {
      const positions = s.strategy.capture().positions;
      let sum = 0;
      for (let uid = 5; uid <= 8; uid++) {
        const a = offset(
            positions.get(u(uid))!,
            centres.get("individual:physical-object")!,
          ),
          b = offset(
            positions.get(u(uid - 4))!,
            centres.get("concept:physical-object")!,
          );
        sum += Math.hypot(a.x - b.x, a.z - b.z);
        // Level across the gap.
        expect(positions.get(u(uid))!.y).toBe(positions.get(u(uid - 4))!.y);
      }
      return sum;
    };
    expect(apart(linked)).toBeLessThan(apart(unlinked) * 0.2);
    for (const s of [linked, unlinked]) s.strategy.dispose();
  });
});

describe("heights by depth (#1401)", () => {
  const band = bandOf(72, 1.618);
  const po = centres.get("concept:physical-object")!;
  const place = (
    s: ReturnType<typeof setup>,
    uid: Uid,
    metadata: Partial<EntityMetadata> = {},
  ) => {
    s.nodes.set(u(uid), node(uid));
    s.metadata.set(u(uid), {
      uid: u(uid),
      nature: "kind",
      category: "physical-object",
      ...metadata,
    });
  };
  const y = (s: ReturnType<typeof setup>, uid: Uid) =>
    s.strategy.capture().positions.get(u(uid))!.y;

  it("stands the root at the top, the deepest at the floor and the rest evenly between", () => {
    const s = setup(0);
    place(s, "730044", { depth: 0 });
    place(s, "1", { depth: 1 });
    place(s, "2", { nature: "qualification", depth: 2 });
    place(s, "3", { depth: 3 });
    s.strategy.update(graphChange);
    // New nodes stand at their height at once.
    expect(y(s, "730044")).toBeCloseTo(po.y + band);
    expect(y(s, "1")).toBeCloseTo(po.y + band / 3);
    expect(y(s, "2")).toBeCloseTo(po.y - band / 3);
    expect(y(s, "3")).toBeCloseTo(po.y - band);
    settle(s.strategy);
    const root = s.strategy.capture().positions.get("730044")!;
    expect(root.x).toBeCloseTo(po.x);
    expect(root.z).toBeCloseTo(po.z);
    expect(y(s, "3")).toBeCloseTo(po.y - band);
    s.strategy.dispose();
  });

  it("moves nothing when an ancestor loads, and re-spaces the cylinder for a deeper kind", () => {
    const s = setup(0);
    place(s, "1", { depth: 2 });
    place(s, "2", { depth: 4 });
    s.strategy.update(graphChange);
    settle(s.strategy);
    const before = [y(s, "1"), y(s, "2")];
    place(s, "3", { depth: 1 });
    s.strategy.update(graphChange);
    settle(s.strategy);
    expect([y(s, "1"), y(s, "2")]).toEqual(before);
    place(s, "4", { depth: 8 });
    expect(s.strategy.update(graphChange)).toBe(true);
    settle(s.strategy);
    expect(y(s, "1")).toBeCloseTo(po.y + band / 2);
    expect(y(s, "2")).toBeCloseTo(po.y);
    expect(y(s, "4")).toBeCloseTo(po.y - band);
    s.strategy.dispose();
  });

  it("stands a thing of unknown depth at mid-height and moves it when its depth arrives", () => {
    const s = setup(0);
    place(s, "1");
    place(s, "2", { depth: 2 });
    s.strategy.update(graphChange);
    expect(y(s, "1")).toBe(po.y);
    expect(y(s, "2")).toBeCloseTo(po.y - band);
    settle(s.strategy);
    s.metadata.set("1", { ...s.metadata.get("1")!, depth: 0 });
    expect(s.strategy.update(metadataChange("1"))).toBe(true);
    settle(s.strategy);
    expect(y(s, "1")).toBeCloseTo(po.y + band);
    s.strategy.dispose();
  });

  it("keeps each cylinder's own scale", () => {
    const s = setup(0);
    place(s, "1", { depth: 1 });
    place(s, "2", { depth: 3, category: "aspect" });
    place(s, "3", { depth: 1, category: "aspect" });
    s.strategy.update(graphChange);
    const aspect = centres.get("concept:aspect")!;
    expect(y(s, "1")).toBeCloseTo(po.y - band);
    expect(y(s, "3")).toBeCloseTo(aspect.y + band / 3);
    s.strategy.dispose();
  });

  it("fits the column's lower cylinders", () => {
    const s = setup(0, { shape: "column" });
    place(s, "730044", { depth: 0 });
    place(s, "1", { depth: 1 });
    s.strategy.update(graphChange);
    const c = centresFor({ shape: "column" }).get("concept:physical-object")!;
    expect(y(s, "730044")).toBeCloseTo(c.y + bandOf(24, 1.618));
    expect(y(s, "1")).toBeCloseTo(c.y - bandOf(24, 1.618));
    s.strategy.dispose();
  });

  it("never lets a crossing pull change a height", () => {
    const s = setup(0);
    place(s, "1", { depth: 0 });
    place(s, "2", { depth: 2 });
    place(s, "3", { nature: "individual" });
    s.edges.set("10", edge("10", "3", "2", 1225));
    s.strategy.update(graphChange);
    const heights = [y(s, "1"), y(s, "2"), y(s, "3")];
    for (let i = 0; i < 200; i++) {
      s.strategy.step(1 / 60);
      expect([y(s, "1"), y(s, "2"), y(s, "3")]).toEqual(heights);
    }
    s.strategy.dispose();
  });
});

describe("individuals' heights (#1401)", () => {
  const band = bandOf(72, 1.618);
  const kinds = centres.get("concept:physical-object")!;
  const individuals = centres.get("individual:physical-object")!;
  const place = (
    s: ReturnType<typeof setup>,
    uid: Uid,
    metadata: Partial<EntityMetadata> = {},
  ) => {
    s.nodes.set(u(uid), node(uid));
    s.metadata.set(u(uid), {
      uid: u(uid),
      nature: "kind",
      category: "physical-object",
      ...metadata,
    });
  };
  const y = (s: ReturnType<typeof setup>, uid: Uid) =>
    s.strategy.capture().positions.get(u(uid))!.y;
  /** A root at 0 and a kind at 2, with individuals of depths 1, 2 and 5. */
  const scene = (options?: unknown) => {
    const s = setup(0, options);
    place(s, "730044", { depth: 0 });
    place(s, "1", { depth: 2 });
    place(s, "11", { nature: "individual", depth: 2 });
    place(s, "12", { nature: "individual", depth: 1 });
    place(s, "13", { nature: "individual", depth: 5 });
    s.edges.set("20", edge("20", "11", "1", 1225));
    s.strategy.update(graphChange);
    return s;
  };

  it("stands an individual level with its kind, shown or not, on the floor past the deepest kind", () => {
    const s = scene();
    expect(individuals.y).toBe(kinds.y);
    expect(y(s, "11")).toBeCloseTo(y(s, "1"));
    expect(y(s, "11")).toBeCloseTo(individuals.y - band);
    // Its kind isn't shown, but stands one step below the root.
    expect(y(s, "12")).toBeCloseTo(individuals.y);
    expect(y(s, "13")).toBeCloseTo(individuals.y - band);
    s.strategy.dispose();
  });

  it("stands individuals at mid-height with no kind shown in their kinds' cylinder", () => {
    const s = setup(0);
    place(s, "11", { nature: "individual", depth: 2 });
    s.strategy.update(graphChange);
    expect(y(s, "11")).toBe(individuals.y);
    place(s, "1", { depth: 2 });
    expect(s.strategy.update(graphChange)).toBe(true);
    settle(s.strategy);
    expect(y(s, "11")).toBeCloseTo(individuals.y - band);
    s.strategy.dispose();
  });

  it("stands every individual at mid-height when flat, leaving the kinds where they were", () => {
    const flat = scene({ individuals: "flat" }),
      kind = scene();
    for (const uid of ["11", "12", "13"])
      expect(y(flat, uid)).toBe(individuals.y);
    for (const uid of [PHYSICAL_OBJECT, "1"])
      expect(y(flat, uid)).toBe(y(kind, uid));
    flat.strategy.dispose();
    kind.strategy.dispose();
  });

  it("stands an individual level with its kind in one tree", () => {
    const s = scene({ trees: "one" });
    expect(y(s, "11")).toBeCloseTo(y(s, "1"));
    s.strategy.dispose();
  });
});

describe("free individuals (#1401)", () => {
  const band = bandOf(72, 1.618);
  const c = centres.get("individual:physical-object")!;
  const crowd = (count: number) => {
    const s = setup(0, { individuals: "force" });
    for (let uid = 1; uid <= count; uid++) {
      s.nodes.set(u(uid), node(uid));
      s.metadata.set(u(uid), {
        uid: u(uid),
        nature: "individual",
        category: "physical-object",
        depth: 3,
      });
    }
    s.strategy.update(graphChange);
    return s;
  };

  it("lets individuals find their own heights inside the cylinder", () => {
    const s = crowd(40);
    for (let i = 0; i < 600; i++) s.strategy.step(1 / 60);
    const heights = [...s.strategy.capture().positions.values()].map(
      (p) => p.y - c.y,
    );
    for (const p of s.strategy.capture().positions.values()) {
      expect(Math.abs(p.y - c.y)).toBeLessThanOrEqual(band + 1e-9);
      expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeLessThanOrEqual(
        42 - 1.618 + 1e-9,
      );
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(band);
    s.strategy.dispose();
  });

  it("keeps a seed's height, inside the band", () => {
    const s = setup(0, { individuals: "force" });
    s.seeds.clear();
    s.nodes.set("1", node("1"));
    s.metadata.set("1", {
      uid: "1",
      nature: "individual",
      category: "physical-object",
    });
    s.nodes.set("2", node("2"));
    s.metadata.set("2", {
      uid: "2",
      nature: "individual",
      category: "physical-object",
    });
    const fresh = new QuintessentialLayoutStrategy(
      quintessentialDefinition.parseOptions({ individuals: "force" }),
    );
    fresh.initialize({
      ...s,
      seeds: new Map([
        ["1", { x: c.x, y: c.y + 10, z: c.z }],
        ["2", { x: c.x + 5, y: c.y + 1000, z: c.z }],
      ]),
    });
    const positions = fresh.capture().positions;
    expect(positions.get("1")!.y).toBeCloseTo(c.y + 10);
    expect(positions.get("2")!.y).toBeCloseTo(c.y + band);
    fresh.dispose();
    s.strategy.dispose();
  });

  it("keeps kinds standing by depth", () => {
    const s = setup(0, { individuals: "force" });
    const kinds = centres.get("concept:physical-object")!;
    for (const [uid, depth] of [
      [730044, 0],
      [1, 2],
    ]) {
      s.nodes.set(u(uid), node(uid));
      s.metadata.set(u(uid), {
        uid: u(uid),
        nature: "kind",
        category: "physical-object",
        depth,
      });
    }
    s.strategy.update(graphChange);
    for (let i = 0; i < 100; i++) s.strategy.step(1 / 60);
    const positions = s.strategy.capture().positions;
    expect(positions.get("730044")!.y).toBeCloseTo(kinds.y + band);
    expect(positions.get("1")!.y).toBeCloseTo(kinds.y - band);
    s.strategy.dispose();
  });
});
