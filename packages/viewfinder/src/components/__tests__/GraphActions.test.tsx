/* eslint-env jest */
import { graphStore } from "../../../../3d-graph-ui/src/__tests__/graph-harness";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen as testScreen,
} from "@testing-library/react";
import { observer } from "mobx-react";
import { observable, runInAction } from "mobx";
import GraphView from "@relica/3d-graph-ui";
import type { Fact } from "@relica/types";
import { PortalUserActions } from "@relica/websocket-contracts";
import FactDataStore from "../../stores/FactDataStore";
import RootStoreContext from "../../context/RootStoreContext";
import { useUnloadEntity } from "../../hooks/useUnloadEntity";
import IndividualContextMenu from "../GraphContextMenu/IndividualContextMenu";
import { portalSocket } from "../../socket";

jest.mock("../../socket", () => ({ portalSocket: { send: jest.fn() } }));
const fact = (id: number, source: number, target: number, type = 4907): Fact =>
  ({
    fact_uid: String(id),
    lh_object_uid: String(source),
    rh_object_uid: String(target),
    lh_object_name: `Entity ${source}`,
    rh_object_name: `Entity ${target}`,
    rel_type_uid: String(type),
    rel_type_name: `Relation ${type}`,
  }) as Fact;
const flush = async () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  });
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});

// Real host fact store, menu, unload hook and graph reconciliation. Transport and
// WebGL are mocked; these tests do not establish live Portal event delivery/picking.
it.each([
  ["spherical", "depth"],
  ["spherical", "center"],
  ["quintessential", false],
] as const)(
  "preserves host actions and fact edits in %s with %s lens",
  async (name, lens) => {
    const data = new FactDataStore();
    data.addFacts([fact(10, 1, 2), fact(11, 2, 3)] as never);
    const host = {
      factDataStore: data,
      authStore: { userId: 26 },
      environmentId: "fixture-environment",
    };
    const palette = observable.map([
      ["4907", "#55aaaa"],
      ["1146", "#aa55aa"],
    ]);
    const resolve = jest.fn(async (uids: string[]) =>
      uids.map((uid) => ({
        uid,
        nature: "individual" as const,
        category: "physical-object" as const,
      })),
    );
    const Host = observer(() => {
      const { unloadEntity } = useUnloadEntity();
      return (
        <GraphView
          cameraLens={lens}
          facts={data.facts}
          resolveEntities={resolve}
          layout={{ name }}
          selectedNode="2"
          selectedEdge={null}
          paletteMap={palette}
          onNodeClick={jest.fn()}
          onStageClick={jest.fn()}
          onNodeRightClick={jest.fn()}
          nodeAffordances={[{ id: "unload", glyph: "×" }]}
          onNodeAffordance={(uid, id) => {
            if (id === "unload") unloadEntity(uid);
          }}
        />
      );
    });
    const view = render(
      <RootStoreContext.Provider value={host as never}>
        <Host />
        <IndividualContextMenu
          uid="1"
          category="physical-object"
          open
          x={0}
          y={0}
          handleClose={jest.fn()}
          setUidToDelete={jest.fn()}
          setWarnIsOpen={jest.fn()}
        />
      </RootStoreContext.Provider>,
    );
    await flush();
    expect([...graphStore().nodeData.keys()]).toEqual(["1", "2", "3"]);
    expect(resolve).toHaveBeenCalledTimes(1);
    fireEvent.click(testScreen.getByRole("menuitem", { name: "show 'all'" }));
    expect(portalSocket.send).toHaveBeenLastCalledWith(
      PortalUserActions.LOAD_ALL_RELATED_FACTS,
      { userId: 26, environmentId: "fixture-environment", uid: "1" },
    );
    fireEvent.click(testScreen.getByRole("menuitem", { name: "rem this" }));
    expect(portalSocket.send).toHaveBeenLastCalledWith(
      PortalUserActions.UNLOAD_ENTITIES,
      { userId: 26, environmentId: "fixture-environment", uids: ["1"] },
    );
    // Sending a request alone must not preempt the server's fact membership.
    expect([...graphStore().nodeData.keys()]).toEqual(["1", "2", "3"]);
    act(() => data.removeFacts(["10"]));
    expect([...graphStore().nodeData.keys()].sort()).toEqual(["2", "3"]);
    expect(graphStore().selectedNode).toBe("2");
    act(() => data.addFacts([fact(12, 3, 4)] as never));
    await flush();
    expect(resolve.mock.calls[1][0]).toEqual(["4"]);
    act(() => data.renameEntity("3", "Renamed"));
    expect(graphStore().nodeData.get("3")?.name).toBe("Renamed");
    act(() => data.reExpressFact({ ...fact(12, 3, 3, 1146) } as never));
    expect(graphStore().nodeData.has("4")).toBe(false);
    expect(graphStore().edgeData.get("12")).toMatchObject({
      source: "3",
      target: "3",
      type: "1146",
    });
    expect(graphStore().output.edges.get("12")?.color).toBe("#aa55aa");
    act(() => data.reExpressFact({ ...fact(12, 3, 2) } as never));
    expect(graphStore().edgeData.get("12")).toMatchObject({
      source: "3",
      target: "2",
      type: "4907",
    });
    act(() => runInAction(() => palette.set("4907", "#ff8800")));
    expect(graphStore().output.edges.get("12")?.color).toBe("#ff8800");
    const calls = resolve.mock.calls.length;
    // Exercise the graph's real mouse-up -> UID affordance callback -> host hook.
    act(() => graphStore().setHoveredAffordance("2", "unload"));
    fireEvent.mouseDown(testScreen.getByTestId("graph-canvas"), {
      button: 0,
      clientX: 5,
      clientY: 5,
    });
    fireEvent.mouseUp(testScreen.getByTestId("graph-canvas"), {
      button: 0,
      clientX: 5,
      clientY: 5,
    });
    expect(portalSocket.send).toHaveBeenLastCalledWith(
      PortalUserActions.UNLOAD_ENTITY,
      { userId: 26, environmentId: "fixture-environment", uid: "2" },
    );
    act(() => data.removeFacts(["11", "12"]));
    expect(graphStore().nodeData.size).toBe(0);
    expect(graphStore().positions.slotCount).toBe(0);
    await flush();
    expect(resolve).toHaveBeenCalledTimes(calls);
    view.unmount();
  },
);

jest.mock("react-admin", () => ({ useStore: () => [null, jest.fn()] }));
jest.mock("../../RLCBaseClient", () => ({
  getSubtypes: jest.fn(),
  getClassified: jest.fn(),
}));
import KindContextMenu from "../GraphContextMenu/KindContextMenu";
import { getSubtypes } from "../../RLCBaseClient";
it("keeps explicit cone actions and subtype choice retrieval separate from graph metadata", async () => {
  const data = new FactDataStore();
  data.addFacts([fact(10, 2, 1, 1146)] as never);
  const host = {
    factDataStore: data,
    authStore: { userId: 26 },
    environmentId: "fixture-environment",
  };
  const possible = jest.fn(),
    existing = jest.fn(),
    open = jest.fn();
  (getSubtypes as jest.Mock).mockResolvedValue([
    fact(10, 2, 1, 1146),
    fact(11, 3, 1, 1146),
  ]);
  render(
    <RootStoreContext.Provider value={host as never}>
      <KindContextMenu
        uid="1"
        category="anything"
        open
        x={0}
        y={0}
        handleClose={jest.fn()}
        setPossibleSubtypes={possible}
        setExistingSubtypes={existing}
        setSubtypesDialogueIsOpen={open}
        setClassifiedDialogueIsOpen={jest.fn()}
        setPossibleClassified={jest.fn()}
        setExistingClassified={jest.fn()}
        setUidToDelete={jest.fn()}
        setWarnIsOpen={jest.fn()}
      />
    </RootStoreContext.Provider>,
  );
  fireEvent.click(
    testScreen.getByRole("menuitem", {
      name: "load subtypes cone",
    }),
  );
  expect(portalSocket.send).toHaveBeenLastCalledWith(
    PortalUserActions.LOAD_SUBTYPES_CONE,
    { userId: 26, environmentId: "fixture-environment", uid: "1" },
  );
  fireEvent.click(
    testScreen.getByRole("menuitem", {
      name: "unload subtypes cone",
    }),
  );
  expect(portalSocket.send).toHaveBeenLastCalledWith(
    PortalUserActions.UNLOAD_SUBTYPES_CONE,
    { userId: 26, environmentId: "fixture-environment", uid: "1" },
  );
  const sends = (portalSocket.send as jest.Mock).mock.calls.length;
  fireEvent.click(testScreen.getByRole("menuitem", { name: "load subtypes" }));
  await flush();
  expect(getSubtypes).toHaveBeenCalledWith("1");
  expect(possible).toHaveBeenCalledWith([
    fact(10, 2, 1, 1146),
    fact(11, 3, 1, 1146),
  ]);
  expect(existing).toHaveBeenCalledWith(["2"]);
  expect(open).toHaveBeenCalledWith(true);
  expect(portalSocket.send).toHaveBeenCalledTimes(sends);
});
