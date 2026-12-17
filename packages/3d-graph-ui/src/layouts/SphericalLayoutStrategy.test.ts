import type { Uid } from "@relica/types";
import SphericalLayoutStrategy, {
  sphericalDefinition,
} from "./SphericalLayoutStrategy";
import LayoutOutput from "./LayoutOutput";
import PositionStore from "../stores/PositionStore";
import type { EdgeData, EntityMetadata, NodeData } from "../types";
import type { LayoutChange } from "./types";

const graphChange: LayoutChange = {
  graph: true,
  labels: false,
  metadata: [],
  theme: false,
  anchors: new Map(),
};
function setup() {
  const nodes = new Map<Uid, NodeData>(
    ["1", "2", "3", "730000"].map((id) => [
      id,
      { id, name: String(id), val: 0.25 },
    ]),
  );
  const edges = new Map<Uid, EdgeData>([
    [
      "10",
      { id: "10", source: "1", target: "2", type: "1146", label: "subtype" },
    ],
  ]);
  const metadata = new Map<Uid, EntityMetadata>([
    ["1", { uid: "1", nature: "individual", category: "physical-object" }],
  ]);
  const palette = new Map([["1146", "purple"]]);
  const strategy = new SphericalLayoutStrategy(
    sphericalDefinition.parseOptions(undefined),
  );
  const positions = new PositionStore();
  nodes.forEach((node) => positions.add(node.id));
  const output = new LayoutOutput(positions, { nodes, edges });
  strategy.initialize({
    nodes,
    edges,
    metadata,
    palette: () => palette,
    seeds: new Map([["1", { x: 200, y: 0, z: 0 }]]),
  });
  strategy.writeOutput(output);
  return { nodes, edges, metadata, palette, strategy, positions, output };
}
it("preserves the sphere, universal root, all non-self springs and complete force data through edits", () => {
  const s = setup();
  expect(s.positions.getPositionOf("730000")).toEqual({ x: 0, y: 25, z: 0 });
  // "anything" is known by its text UID (#33): white, and pinned above.
  expect(s.output.nodes.get("730000")?.background).toBe("#fff");
  expect(s.positions.getPositionOf("1")?.x).toBeCloseTo(61.8, 4);
  // White-box inspection verifies the extracted physics adapter, not just graph data.
  const internals = s.strategy as unknown as {
    links: Map<Uid, { data: EdgeData; fromId: number; toId: number }>;
  };
  expect(internals.links.get("10")?.data.type).toBe("1146");
  s.edges.set("10", { ...s.edges.get("10")!, type: "1981" });
  s.strategy.update(graphChange);
  expect(internals.links.get("10")?.data.type).toBe("1981");
  s.edges.set("10", {
    ...s.edges.get("10")!,
    source: "2",
    target: "3",
    type: "1146",
  });
  s.strategy.update(graphChange);
  expect(internals.links.get("10")).toMatchObject({
    fromId: "2",
    toId: "3",
    data: { type: "1146" },
  });
  s.edges.set("10", { ...s.edges.get("10")!, target: "2" });
  s.strategy.update(graphChange);
  expect(internals.links.size).toBe(0);
  s.edges.set("10", { ...s.edges.get("10")!, target: "1" });
  s.edges.set("11", { ...s.edges.get("10")!, id: "11" });
  s.strategy.update(graphChange);
  expect(internals.links.size).toBe(2);
  s.edges.delete("10");
  s.strategy.update(graphChange);
  expect(internals.links.size).toBe(1);
  for (let i = 0; i < 100; i++) s.strategy.step(1 / 60);
  s.strategy.writeOutput(s.output);
  for (const p of s.positions.capture().values())
    expect(Math.hypot(p.x, p.y, p.z)).toBeLessThan(61.80001);
  expect(s.positions.getPositionOf("730000")).toEqual({ x: 0, y: 25, z: 0 });
  s.strategy.dispose();
});
it("updates strategy appearance without moving or reheating; validates options and empty bounds", () => {
  const s = setup();
  expect(s.output.nodes.get("1")).toMatchObject({
    border: "#8d70c9",
    background: "#08090D",
  });
  const version = s.positions.positionsVersion;
  s.metadata.set("1", { uid: "1", nature: "kind", category: "anything" });
  s.palette.clear();
  expect(
    s.strategy.update({
      ...graphChange,
      graph: false,
      metadata: ["1"],
      theme: true,
    }),
  ).toBe(false);
  s.strategy.writeOutput(s.output);
  expect(s.output.nodes.get("1")).toMatchObject({
    border: null,
    background: "#C5A58D",
  });
  expect(s.output.edges.get("10")?.color).toBe("white");
  expect(s.positions.positionsVersion).toBe(version);
  s.nodes.clear();
  s.edges.clear();
  s.strategy.update(graphChange);
  s.strategy.writeOutput(s.output);
  expect(Number.isFinite(s.output.bounds.radius)).toBe(true);
  expect(() => sphericalDefinition.parseOptions({ radius: NaN })).toThrow();
  expect(() => sphericalDefinition.parseOptions({ typo: 2 })).toThrow();
  s.strategy.dispose();
});

it("applies the directed downward force only to specialization sources", () => {
  function sourceY(type: Uid) {
    const nodes = new Map<Uid, NodeData>(
      ["1", "2"].map((id) => [id, { id, name: "", val: 0.25 }]),
    );
    const edges = new Map<Uid, EdgeData>([
      ["10", { id: "10", source: "1", target: "2", type, label: "" }],
    ]);
    const strategy = new SphericalLayoutStrategy(
      sphericalDefinition.parseOptions(undefined),
    );
    strategy.initialize({
      nodes,
      edges,
      metadata: new Map(),
      palette: () => new Map(),
      seeds: new Map([
        ["1", { x: -5, y: 0, z: 0 }],
        ["2", { x: 5, y: 0, z: 0 }],
      ]),
    });
    strategy.step(1 / 60);
    const y = strategy.capture().positions.get("1")!.y;
    strategy.dispose();
    return y;
  }
  expect(sourceY("1146")).toBeLessThan(sourceY("4907"));
});

it("releases simulator bodies and springs before detaching on repeated disposal", () => {
  const s = setup();
  const { simulator } = (
    s.strategy as unknown as {
      layout: { simulator: { bodies: unknown[]; springs: unknown[] } };
    }
  ).layout;
  expect(simulator.bodies).toHaveLength(4);
  expect(simulator.springs).toHaveLength(1);
  s.strategy.dispose();
  s.strategy.dispose();
  expect(simulator.bodies).toHaveLength(0);
  expect(simulator.springs).toHaveLength(0);
});
