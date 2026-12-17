import React from "react";
import type RootStore from "../stores/RootStore";

// Keep real App reconciliation, RootStore, simulation and metadata. Stub only WebGL.
let current: RootStore;
export const graphStore = () => current;
jest.mock("@react-three/fiber", () => ({
  Canvas: ({
    children,
    onMouseDown,
    onMouseUp,
  }: React.ComponentProps<"div">) => (
    <div
      data-testid="graph-canvas"
      onMouseDown={onMouseDown}
      onMouseUp={onMouseUp}
    >
      {React.Children.toArray(children).filter(
        (child) =>
          React.isValidElement(child) && typeof child.type !== "string",
      )}
    </div>
  ),
}));
jest.mock("@react-three/drei", () => ({
  Stars: () => null,
  Stats: () => null,
}));
jest.mock("../GraphRenderer", () => {
  const { observer } = jest.requireActual("mobx-react");
  const { useStores } = jest.requireActual("../context/RootStoreContext");
  return {
    __esModule: true,
    default: observer(() => {
      current = useStores();
      return (
        <div data-testid="graph-colors">
          {JSON.stringify(
            Array.from(current.nodeData.keys()).map((uid) => [
              uid,
              current.output.nodes.get(uid)?.border ??
                current.output.nodes.get(uid)?.background,
            ]),
          )}
        </div>
      );
    }),
  };
});
