/* eslint-env jest */
import { graphStore } from "../../../../3d-graph-ui/src/__tests__/graph-harness";
import {
  act,
  cleanup,
  render,
  screen as testScreen,
} from "@testing-library/react";
import { SessionGraphView } from "../SessionGraphView";
import RootStoreContext from "../../context/RootStoreContext";
import AuthStore from "../../stores/AuthStore";
import type { RootStore } from "../../stores/RootStore";
import type { Fact } from "@relica/types";
import type { AppProps, EntityMetadata } from "@relica/3d-graph-ui";

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  });
};
beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers();
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
});
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("isolates mounted user changes and logout/relogin; preserves same-user cache on token/environment change", async () => {
  const authStore = new AuthStore();
  const host = { authStore } as RootStore;
  const responses: ((value: EntityMetadata[]) => void)[] = [];
  const resolve = jest.fn(
    () => new Promise<EntityMetadata[]>((yes) => responses.push(yes)),
  );
  const facts = [
    {
      fact_uid: "10",
      lh_object_uid: "1",
      rh_object_uid: "2",
      rel_type_uid: "4907",
    } as Fact,
  ];
  const props: AppProps = {
    resolveEntities: resolve,
    facts,
    onNodeClick: jest.fn(),
    onStageClick: jest.fn(),
    onNodeRightClick: jest.fn(),
    selectedNode: null,
    selectedEdge: null,
    paletteMap: null,
  };
  const tree = (current = facts) => (
    <RootStoreContext.Provider value={host}>
      <SessionGraphView {...props} facts={current} />
    </RootStoreContext.Provider>
  );
  const view = render(tree());
  await flush();
  expect(resolve).not.toHaveBeenCalled();
  act(() =>
    authStore.setAuthenticated(true, { id: "a", username: "A" }, "token-a"),
  );
  await flush();
  const old = graphStore();
  expect(resolve).toHaveBeenCalledTimes(1);
  act(() =>
    authStore.setAuthenticated(true, { id: "b", username: "B" }, "token-b"),
  );
  await flush();
  const next = graphStore();
  expect(next).not.toBe(old);
  expect(old.metadataStore.size).toBe(0);
  await act(async () =>
    responses[0]([{ uid: "1", nature: "individual", category: "state" }]),
  );
  await flush();
  expect(next.metadataStore.get("1")).toBeUndefined();
  await act(async () =>
    responses[1]([
      { uid: "1", nature: "individual", category: "anything" },
      { uid: "2", nature: "kind", category: "aspect" },
    ]),
  );
  await flush();
  expect(next.output.nodes.get("1")?.border).toBe("#C5A58D");
  act(() => authStore.setTokens("refreshed-token"));
  view.rerender(tree([]));
  view.rerender(tree());
  await flush();
  expect(graphStore()).toBe(next);
  expect(resolve).toHaveBeenCalledTimes(2);
  act(() => authStore.clearAuth());
  await flush();
  expect(testScreen.queryByTestId("graph-colors")).toBeNull();
  expect(next.metadataStore.size).toBe(0);
  act(() =>
    authStore.setAuthenticated(true, { id: "b", username: "B" }, "new-token"),
  );
  await flush();
  expect(graphStore()).not.toBe(next);
  expect(resolve).toHaveBeenCalledTimes(3);
  view.unmount();
  await act(async () =>
    responses[2]([{ uid: "1", nature: "kind", category: "state" }]),
  );
  await flush();
  expect(graphStore().metadataStore.size).toBe(0);
});
