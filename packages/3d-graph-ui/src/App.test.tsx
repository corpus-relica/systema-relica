import type { Uid } from "@relica/types";
import { graphStore } from "./__tests__/graph-harness";
import React from "react";
import { observable, runInAction } from "mobx";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import App, { AppProps } from "./App";
import type { Fact } from "@relica/types";
import type { EntityMetadata } from "./types";
import {
  compartmentCentres,
  type Compartment,
} from "./layouts/quintessentialTree";
import { quintessentialDefinition } from "./layouts/QuintessentialLayoutStrategy";

const centres = compartmentCentres(
  quintessentialDefinition.parseOptions(undefined),
);
// Twins share a height, so these hold in either tree.
const PHYSICAL_Y = centres.get("concept:physical-object")!.y,
  ASPECT_Y = centres.get("concept:aspect")!.y;
/** Within the disc of a compartment (physical object and aspect share a height). */
const inDisc = (
  p: { x: number; z: number } | null | undefined,
  compartment: Compartment,
) => {
  const c = centres.get(compartment)!;
  return !!p && Math.hypot(p.x - c.x, p.z - c.z) <= 42;
};

const fact = (
  uid: Uid,
  lh: Uid = "1",
  rh: Uid = "2",
  type: Uid = "4907",
): Fact =>
  ({
    fact_uid: uid,
    lh_object_uid: lh,
    rh_object_uid: rh,
    lh_object_name: "Individual",
    rh_object_name: "Endpoint",
    rel_type_uid: type,
    rel_type_name: "owns",
  }) as Fact;
const props = (
  resolveEntities: AppProps["resolveEntities"],
  facts = [fact("10")],
): AppProps => ({
  resolveEntities,
  facts,
  onNodeClick: jest.fn(),
  onNodeRightClick: jest.fn(),
  onStageClick: jest.fn(),
  selectedNode: null,
  selectedEdge: null,
  paletteMap: new Map([["4907", "#123456"]]),
});
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  });
};
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
});
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("colors classification-absent individuals after metadata, with identical graph membership", async () => {
  let complete!: (data: EntityMetadata[]) => void;
  const resolve = jest.fn(
    () =>
      new Promise<EntityMetadata[]>((yes) => {
        complete = yes;
      }),
  );
  render(<App {...props(resolve)} />);
  await flush();
  const store = graphStore();
  store.setIsRunning(false);
  expect(resolve).toHaveBeenCalledWith(["1", "2"]);
  expect(store.nodeData.size).toBe(2);
  expect(store.edgeData.size).toBe(1);
  expect(screen.getByTestId("graph-colors").textContent).toContain("#999");
  await act(async () =>
    complete([
      { uid: "1", nature: "individual", category: "physical-object" },
      { uid: "2", nature: "individual", category: "state" },
      { uid: "99", nature: "kind", category: "aspect" }, // never requested; must not enter cache/scene
    ]),
  );
  await flush();
  expect(screen.getByTestId("graph-colors").textContent).toBe(
    '[["1","#8d70c9"],["2","#607D8B"]]',
  );
  expect([...store.nodeData.keys()]).toEqual(["1", "2"]);
  expect([...store.edgeData.keys()]).toEqual(["10"]);
  expect(store.metadataStore.get("99")).toBeUndefined();
  expect(store.isRunning).toBe(false);
});

it("reconciles remove, re-expression and names without metadata recreating removed nodes", async () => {
  let complete!: (data: EntityMetadata[]) => void;
  const resolve = jest.fn(
    () =>
      new Promise<EntityMetadata[]>((yes) => {
        complete = yes;
      }),
  );
  const base = props(resolve);
  const view = render(<App {...base} />);
  await flush();
  const original = complete;
  const changed = {
    ...fact("10", "2", "3", "1981"),
    lh_object_name: "Renamed",
    rel_type_name: "synonym",
  };
  view.rerender(<App {...base} facts={[changed]} />);
  await flush();
  await act(async () =>
    original([{ uid: "1", nature: "individual", category: "state" }]),
  );
  await flush();
  const store = graphStore();
  expect([...store.nodeData.keys()]).toEqual(["2", "3"]);
  expect(store.nodeData.get("2")?.name).toBe("Renamed");
  expect(store.edgeData.get("10")).toMatchObject({
    source: "2",
    target: "3",
    type: "1981",
    label: "synonym",
  });
  view.rerender(<App {...base} facts={[]} />);
  await flush();
  await act(async () =>
    complete([{ uid: "3", nature: "kind", category: "anything" }]),
  );
  await flush();
  expect(store.nodeData.size).toBe(0);
  expect(store.edgeData.size).toBe(0);
});

it("labels an end or relation with no name 'Entity N' / 'Relation N' and never lets it blank a label (#1371)", async () => {
  const resolve = jest.fn(async () => [] as EntityMetadata[]);
  const named = fact("10"); // 1 "Individual" > owns > 2 "Endpoint"
  const bare = {
    ...fact("11", "2", "3"),
    lh_object_name: undefined,
    rh_object_name: null, // Archivist can send a NULL name
    rel_type_name: undefined,
  } as unknown as Fact;
  const base = props(resolve);
  const view = render(<App {...base} facts={[named, bare]} />);
  await flush();
  const store = graphStore();
  expect(store.nodeData.get("1")?.name).toBe("Individual");
  expect(store.nodeData.get("2")?.name).toBe("Endpoint"); // fact 10's label kept
  expect(store.nodeData.get("3")?.name).toBe("Entity 3");
  expect(store.edgeData.get("10")?.label).toBe("owns");
  expect(store.edgeData.get("11")?.label).toBe("Relation 4907");

  // A name that is there, even an empty one, shows as it is.
  view.rerender(
    <App
      {...base}
      facts={[named, { ...bare, rh_object_name: "", rel_type_name: "has" }]}
    />,
  );
  await flush();
  expect(store.nodeData.get("3")?.name).toBe("");
  expect(store.edgeData.get("11")?.label).toBe("has");

  // The bare fact again: the edge has only its own name, the node keeps "".
  view.rerender(<App {...base} facts={[named, bare]} />);
  await flush();
  expect(store.nodeData.get("3")?.name).toBe("");
  expect(store.edgeData.get("11")?.label).toBe("Relation 4907");
});

it("StrictMode replay works, repeated facts/resolver identities reuse cache, and unmount retires responses", async () => {
  const resolve = jest.fn(async (uids: Uid[]) =>
    uids.map((uid) => ({
      uid,
      nature: "kind" as const,
      category: "anything" as const,
    })),
  );
  const base = props(resolve);
  const view = render(
    <React.StrictMode>
      <App {...base} />
    </React.StrictMode>,
  );
  await flush();
  const store = graphStore();
  expect(resolve).toHaveBeenCalledTimes(1);
  view.rerender(
    <React.StrictMode>
      <App
        {...base}
        facts={[...base.facts]}
        resolveEntities={(uids) => resolve(uids)}
      />
    </React.StrictMode>,
  );
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(store.output.nodes.get("1")?.background).toBe("#C5A58D");
  view.unmount();
  expect(store.metadataStore.size).toBe(0);
});

it("preserves colors for every resolved category and root while failed requests stay neutral", async () => {
  render(
    <App
      {...props(async () => {
        throw new Error("offline");
      })}
    />,
  );
  await flush();
  const store = graphStore();
  const palette = {
    "physical-object": "#8d70c9",
    occurrence: "#7fa44a",
    role: "#ca5686",
    information: "#4a86c5",
    aspect: "#49adad",
    relation: "#c7703f",
    state: "#607D8B",
    anything: "#C5A58D",
  };
  expect(store.output.nodes.get("1")?.background).toBe("#999");
  act(() => store.addNode({ id: "730000", name: "anything", val: 0.25 }));
  expect(store.output.nodes.get("730000")?.background).toBe("#fff");
  for (const [category, color] of Object.entries(palette)) {
    act(() =>
      store.metadataStore.replace([
        {
          uid: "1",
          nature: "qualification",
          category: category as EntityMetadata["category"],
        },
      ]),
    );
    expect(store.output.nodes.get("1")?.background).toBe(color);
  }
});

it("uses a registered strategy through unchanged reconciliation and never reloads metadata for activation", async () => {
  const resolve = jest.fn(async () => []);
  const base = props(resolve);
  const view = render(<App {...base} />);
  await flush();
  const store = graphStore();
  let context: import("./layouts/types").LayoutContext;
  const updates = jest.fn(
    (_change: import("./layouts/types").LayoutChange) => false,
  );
  const dispose = jest.fn();
  store.layoutController.registry.register({
    name: "fixture",
    parseOptions: () => ({}),
    create: () => ({
      initialize: (value) => {
        context = value;
      },
      update: updates,
      step: () => ({ changed: false, stable: true }),
      writeOutput: (writer) => {
        for (const uid of context.nodes.keys()) {
          writer.position(uid, { x: Number(uid) * 10, y: 22, z: 33 });
          writer.node(uid, {
            background: "#123abc",
            text: "white",
            border: null,
            scale: 2,
            extent: 3,
          });
        }
        for (const uid of context.edges.keys())
          writer.edge(uid, { color: "lime", width: 0.2, opacity: 0.3 });
        writer.scene({ center: { x: 0, y: 22, z: 33 }, radius: 50 }, []);
      },
      capture: () => ({ positions: store.positions.capture() }),
      dispose,
    }),
  });
  act(() => {
    store.layoutController.setReducedMotion(true);
    store.layoutController.activate("fixture");
  });
  expect(screen.getByTestId("graph-colors").textContent).toContain("#123abc");
  expect(store.positions.getPositionOf("1")).toEqual({ x: 10, y: 22, z: 33 });
  expect(store.output.nodes.get("1")?.scale).toBe(2);
  expect(store.output.edges.get("10")).toEqual({
    color: "lime",
    width: 0.2,
    opacity: 0.3,
  });
  view.rerender(
    <App
      {...base}
      facts={[...base.facts]}
      paletteMap={new Map(base.paletteMap!)}
    />,
  );
  expect(updates).not.toHaveBeenCalled();
  view.rerender(<App {...base} facts={[fact("10", "2", "3", "1146")]} />);
  expect(updates).toHaveBeenCalledTimes(1);
  expect(updates.mock.calls[0][0]).toMatchObject({
    graph: true,
    edgeChanges: [
      {
        uid: "10",
        before: { source: "1", target: "2" },
        after: { source: "2", target: "3", type: "1146" },
      },
    ],
  });
  expect(store.positions.getPositionOf("1")).toBeNull();
  expect(store.positions.getPositionOf("3")).toEqual({ x: 30, y: 22, z: 33 });
  await flush();
  expect(resolve).toHaveBeenCalledTimes(2); // Initial endpoints, then newly displayed 3 only.
  view.unmount();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("runs quintessential through facts reconciliation, delayed metadata and unchanged UID interactions", async () => {
  let complete!: (data: EntityMetadata[]) => void;
  const resolve = jest.fn(
    () =>
      new Promise<EntityMetadata[]>((yes) => {
        complete = yes;
      }),
  );
  const base = props(resolve, [
    fact("10", "1", "2"),
    fact("11", "2", "3", "1146"),
    fact("12", "3", "3"),
  ]);
  const onEdgeClick = jest.fn();
  const view = render(<App {...base} onEdgeClick={onEdgeClick} />);
  await flush();
  const store = graphStore();
  act(() => {
    store.layoutController.setReducedMotion(true);
    store.layoutController.activate("quintessential");
  });
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(store.output.guides).toHaveLength(14);
  expect([...store.nodeData.keys()]).toEqual(["1", "2", "3"]);
  await act(async () =>
    complete([
      { uid: "1", nature: "individual", category: "physical-object" },
      { uid: "2", nature: "kind", category: "physical-object" },
      { uid: "3", nature: "qualification", category: "aspect" },
    ]),
  );
  await flush();
  expect(store.positions.getPositionOf("1")?.y).toBe(PHYSICAL_Y);
  expect(store.positions.getPositionOf("2")?.y).toBe(PHYSICAL_Y);
  expect(store.positions.getPositionOf("3")?.y).toBe(ASPECT_Y);
  expect(inDisc(store.positions.getPositionOf("3"), "concept:aspect")).toBe(
    true,
  );
  // The individual sits in its own tree, its kind in the concepts'.
  expect(
    inDisc(store.positions.getPositionOf("1"), "individual:physical-object"),
  ).toBe(true);
  expect(
    inDisc(store.positions.getPositionOf("2"), "concept:physical-object"),
  ).toBe(true);
  expect(store.output.nodes.get("1")?.border).toBe(
    store.output.nodes.get("2")?.background,
  );
  expect(store.output.edges.get("10")?.opacity).toBe(0.2);
  expect(store.output.edges.get("11")?.opacity).toBe(0.2);
  expect(store.output.edges.get("12")?.opacity).toBe(1);
  act(() => store.layoutController.pause());
  const before = store.positions.capture();
  view.rerender(
    <App
      {...base}
      onEdgeClick={onEdgeClick}
      facts={base.facts.map((f) => ({ ...f, lh_object_name: "Renamed" }))}
    />,
  );
  expect(store.layoutController.state).toBe("paused");
  expect(store.positions.capture()).toEqual(before);
  // App's existing UID callbacks see the same IDs in the new layout.
  act(() => store.setHoveredNode("1"));
  const container = screen.getByTestId("graph-canvas");
  fireEvent.mouseDown(container, { button: 0 });
  fireEvent.mouseUp(container, { button: 0 });
  expect(base.onNodeClick).toHaveBeenCalledWith("1");
  act(() => {
    store.unsetHoveredNode();
    store.setHoveredLink("11");
  });
  fireEvent.mouseDown(container, { button: 0 });
  fireEvent.mouseUp(container, { button: 0 });
  expect(onEdgeClick).toHaveBeenCalledWith("11");
  act(() =>
    store.metadataStore.replace([
      { uid: "3", nature: "qualification", category: "physical-object" },
    ]),
  );
  expect(store.positions.getPositionOf("3")?.y).toBe(PHYSICAL_Y);
  expect(
    inDisc(store.positions.getPositionOf("3"), "concept:physical-object"),
  ).toBe(true);
  expect(store.output.edges.get("11")?.opacity).toBe(1);
  view.rerender(<App {...base} facts={[fact("11", "2", "2", "1981")]} />);
  await flush();
  expect([...store.nodeData.keys()]).toEqual(["2"]);
  expect(store.positions.slotCount).toBe(1);
  expect([...store.edgeData.keys()]).toEqual(["11"]);
  expect(store.edgeData.get("11")).toMatchObject({
    source: "2",
    target: "2",
    type: "1981",
  });
  expect(resolve).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(store.layoutController.state).toBe("stopped");
  expect(store.metadataStore.size).toBe(0);
});

it("controls layout through props without facts reload, supports remount checkpoints and view-only changes", async () => {
  const { default: LayoutViewState } = await import(
    "./layouts/LayoutViewState"
  );
  const state = new LayoutViewState();
  const nextView = new LayoutViewState();
  const resolve = jest.fn(async (uids: Uid[]) =>
    uids.map((uid) => ({
      uid,
      nature: "individual" as const,
      category: "physical-object" as const,
    })),
  );
  const base = props(resolve);
  const tree = (name: string, viewState = state) => (
    <App {...base} selectedNode="1" layout={{ name }} viewState={viewState} />
  );
  const view = render(tree("quintessential"));
  await flush();
  const originalStore = graphStore();
  expect(originalStore.output.guides).toHaveLength(14);
  expect(originalStore.positions.getPositionOf("1")?.y).toBe(PHYSICAL_Y);
  const revision = originalStore.layoutController.layoutRevision;
  view.rerender(tree("quintessential"));
  await flush();
  expect(originalStore.layoutController.layoutRevision).toBe(revision);
  view.rerender(tree("spherical"));
  await flush();
  expect(graphStore()).toBe(originalStore);
  expect(originalStore.selectedNode).toBe("1");
  expect(resolve).toHaveBeenCalledTimes(1);
  act(() => {
    originalStore.layoutController.setReducedMotion(true);
    originalStore.layoutController.pause();
  });
  const sphere = originalStore.positions.capture();
  view.rerender(tree("spherical", nextView));
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(graphStore()).toBe(originalStore);
  view.rerender(tree("spherical"));
  await flush();
  expect(originalStore.positions.capture()).toEqual(sphere);
  view.unmount();
  const remount = render(tree("spherical"));
  await flush();
  expect(graphStore()).not.toBe(originalStore);
  expect(graphStore().positions.capture()).toEqual(sphere);
  remount.unmount();
});

it.each(["spherical", "quintessential"])(
  "updates %s edge colors when the host mutates its existing observable palette",
  async (name) => {
    const resolve = jest.fn(async (uids: Uid[]) =>
      uids.map((uid) => ({
        uid,
        nature: "individual" as const,
        category: "physical-object" as const,
      })),
    );
    const palette = observable.map<Uid, string>();
    const base = { ...props(resolve), layout: { name }, paletteMap: palette };
    const view = render(<App {...base} />);
    await flush();
    const store = graphStore();
    act(() => store.layoutController.pause());
    const positions = store.positions.capture();
    expect(store.output.edges.get("10")?.color).toBe("white");
    act(() => runInAction(() => palette.set("4907", "#54b9bd")));
    await flush();
    expect(store.output.edges.get("10")?.color).toBe("#54b9bd");
    act(() => runInAction(() => palette.set("4907", "#e2a3c3")));
    await flush();
    expect(store.output.edges.get("10")?.color).toBe("#e2a3c3");
    expect(store.positions.capture()).toEqual(positions);
    expect(store.layoutController.state).toBe("paused");
    expect(resolve).toHaveBeenCalledTimes(1);
    view.rerender(
      <App {...base} paletteMap={new Map([["4907", "#123456"]])} />,
    );
    await flush();
    act(() => runInAction(() => palette.set("4907", "#ffffff")));
    await flush();
    expect(store.output.edges.get("10")?.color).toBe("#123456");
    view.rerender(<App {...base} />);
    await flush();
    expect(store.paletteMap.get("4907")).toBe("#ffffff");
    view.unmount();
    act(() => runInAction(() => palette.set("4907", "#000000")));
    expect(store.paletteMap.get("4907")).toBe("#ffffff");
  },
);
