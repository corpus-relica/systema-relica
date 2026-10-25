/* eslint-env jest */
import "../../../../3d-graph-ui/src/__tests__/graph-harness";
import GraphViewStore, { GraphView } from "../GraphViewStore";
import AuthStore from "../AuthStore";
import { COLUMN_ORDER } from "@relica/3d-graph-ui";

// Isolate RootStore's dataset transaction from unrelated legacy fact-query code.
jest.mock("../FactDataStore", () => {
  const { makeAutoObservable } = jest.requireActual("mobx");
  return {
    __esModule: true,
    default: class {
      facts: unknown[] = [];
      constructor() {
        makeAutoObservable(this);
      }
      clearFacts() {
        this.facts = [];
      }
    },
  };
});

jest.mock("../ColorPaletteStore", () => ({
  __esModule: true,
  default: class {},
}));
jest.mock("../SetupStore", () => ({ __esModule: true, default: class {} }));
jest.mock("../PrismStore", () => ({ __esModule: true, default: class {} }));
jest.mock("../NOUSDataStore", () => ({
  __esModule: true,
  default: class {
    clearMessages() {}
  },
}));

beforeEach(() => localStorage.clear());
it("retains selection per view, preserves token refresh and clears even when the graph is unmounted", () => {
  const auth = new AuthStore();
  auth.setAuthenticated(true, { id: "a", username: "A" }, "one");
  const store = new GraphViewStore(auth);
  const graph = store.get("env-a");
  graph.setLayout("quintessential");
  expect(store.get("env-b").layoutName).toBe("spherical");
  expect(store.get("env-a")).toBe(graph);
  expect(store.get("env-a", "second-canvas")).not.toBe(graph);
  auth.setTokens("refresh");
  expect(store.get("env-a")).toBe(graph);
  const lease = graph.checkpoints.attach();
  auth.clearAuth();
  lease.save(
    new Map([
      ["bad", { positions: new Map(), signature: "", state: "stable" }],
    ]),
  );
  lease.release();
  const check = graph.checkpoints.attach();
  expect(check.read().size).toBe(0);
  check.release();
  auth.setAuthenticated(true, { id: "a", username: "A" }, "two");
  expect(store.get("env-a")).not.toBe(graph);
  expect(store.get("env-a").layoutName).toBe("spherical");
  const beforeUserChange = store.get("env-a");
  auth.setAuthenticated(true, { id: "b", username: "B" }, "three");
  expect(store.get("env-a")).not.toBe(beforeUserChange);
  store.dispose();
});

it("evicts older inactive views while keeping mounted handles and never truncates graph UIDs", () => {
  const auth = new AuthStore();
  const store = new GraphViewStore(auth);
  const active = store.get("active");
  const lease = active.checkpoints.attach();
  const old = store.get("old");
  for (let i = 0; i < 8; i++) store.get(`${i}`);
  expect(store.get("active")).toBe(active);
  expect(store.get("old")).not.toBe(old);
  lease.release();
  store.dispose();
});

it("publishes environment identity and facts atomically and clears spatial state with the session", async () => {
  const { RootStore } = await import("../RootStore");
  const { reaction } = await import("mobx");
  const host = new RootStore();
  const observed: unknown[] = [];
  const stop = reaction(
    () => [host.environmentId, host.factDataStore.facts.map((f) => f.fact_uid)],
    (value) => observed.push(value),
  );
  const old = host.graphViewStore.get("one");
  old.setLayout("quintessential");
  host.setEnvironmentFacts("one", [{ fact_uid: 11 } as never]);
  host.setEnvironmentFacts("two", [{ fact_uid: 22 } as never]);
  expect(observed).toEqual([
    ["one", [11]],
    ["two", [22]],
  ]);
  host.clearSessionState();
  expect(observed[2]).toEqual([null, []]);
  expect(host.graphViewStore.get("one")).not.toBe(old);
  stop();
  host.graphViewStore.dispose();
});

it("passes the quintessential shape, and the column's order only for the column (#1399 trial)", () => {
  const view = new GraphView();
  expect(view.layout).toEqual({ name: "spherical" });
  view.setLayout("quintessential");
  expect(view.layout).toEqual({
    name: "quintessential",
    options: { shape: "cone" },
  });
  view.setQuintessentialShape("column");
  expect(view.layout.options).toEqual({
    shape: "column",
    order: [...COLUMN_ORDER],
  });
  view.setQuintessentialShape("sphere");
  expect(view.quintessentialShape).toBe("column");
});

it("passes one tree only when asked, two being the layout's default (#1400 trial)", () => {
  const view = new GraphView();
  view.setLayout("quintessential");
  expect(view.quintessentialTrees).toBe("two");
  expect(view.layout.options).toEqual({ shape: "cone" });
  view.setQuintessentialTrees("one");
  expect(view.layout.options).toEqual({ shape: "cone", trees: "one" });
  view.setQuintessentialShape("column");
  expect(view.layout.options).toEqual({
    shape: "column",
    order: [...COLUMN_ORDER],
    trees: "one",
  });
  view.setQuintessentialTrees("three");
  expect(view.quintessentialTrees).toBe("one");
  view.setQuintessentialTrees("two");
  expect(view.layout.options).toEqual({
    shape: "column",
    order: [...COLUMN_ORDER],
  });
});

it("passes the individuals' mode only when not at kind height, and only with two trees (#1401 trial)", () => {
  const view = new GraphView();
  view.setLayout("quintessential");
  expect(view.quintessentialIndividuals).toBe("kind");
  expect(view.layout.options).toEqual({ shape: "cone" });
  view.setQuintessentialIndividuals("force");
  expect(view.layout.options).toEqual({ shape: "cone", individuals: "force" });
  view.setQuintessentialIndividuals("float");
  expect(view.quintessentialIndividuals).toBe("force");
  view.setQuintessentialIndividuals("flat");
  expect(view.layout.options).toEqual({ shape: "cone", individuals: "flat" });
  // One tree shares the kinds' cylinders: individuals stand at kind height.
  view.setQuintessentialTrees("one");
  expect(view.layout.options).toEqual({ shape: "cone", trees: "one" });
  view.setQuintessentialTrees("two");
  expect(view.layout.options).toEqual({ shape: "cone", individuals: "flat" });
  view.setQuintessentialIndividuals("kind");
  expect(view.layout.options).toEqual({ shape: "cone" });
});

it("moves a column plane one step, and not past either end", () => {
  const view = new GraphView();
  view.moveColumnPlane("physical-object", 1);
  expect(view.columnOrder.slice(0, 2)).toEqual(["aspect", "physical-object"]);
  view.moveColumnPlane("aspect", -1);
  expect(view.columnOrder[0]).toBe("aspect");
  view.moveColumnPlane("anything", 1);
  expect(view.columnOrder[7]).toBe("anything");
  expect(new Set(view.columnOrder).size).toBe(8);
});

it("retains the reversible Sphere lens separately from layout and checkpoints", () => {
  const store = new GraphViewStore(new AuthStore());
  const view = store.get("a"),
    checkpoints = view.checkpoints;
  expect(view.sphereLens).toBe("off");
  view.setSphereLens("center");
  expect(view.layout).toEqual({ name: "spherical" });
  view.setLayout("quintessential");
  view.setLayout("spherical");
  expect(store.get("a").sphereLens).toBe("center");
  expect(store.get("b").sphereLens).toBe("off");
  expect(view.checkpoints).toBe(checkpoints);
  view.setSphereLens("invalid");
  expect(view.sphereLens).toBe("center");
  view.setSphereLens("depth");
  expect(view.sphereLens).toBe("depth");
  view.setSphereLens("off");
  expect(view.sphereLens).toBe("off");
  store.dispose();
});
