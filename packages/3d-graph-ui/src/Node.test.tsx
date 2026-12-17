import type { Uid } from "@relica/types";
import React from "react";
import * as THREE from "three";
import { act, cleanup, render, screen } from "@testing-library/react";
import NodeLabel from "./Node";
import RootStore from "./stores/RootStore";
import RootStoreContext from "./context/RootStoreContext";

// Exercise real label sizing, backing geometry and picking identity without WebGL.
jest.mock("@react-three/drei", () => {
  const React = jest.requireActual("react");
  const THREE = jest.requireActual("three");
  return {
    Billboard: React.forwardRef(
      (
        { children }: { children: React.ReactNode },
        ref: React.Ref<THREE.Group>,
      ) => {
        const group = React.useMemo(() => new THREE.Group(), []);
        React.useImperativeHandle(ref, () => group, [group]);
        return (
          <div>
            {React.Children.map(children, (child: React.ReactElement) => {
              if (child?.type !== "mesh") return child;
              const [geometry, material] = React.Children.toArray(
                child.props.children,
              ) as React.ReactElement[];
              const shape = geometry.props.args[0];
              const mesh = new THREE.ShapeGeometry(shape);
              const positions = mesh.getAttribute("position");
              const indices = mesh.getIndex();
              let area = 0;
              for (let i = 0; i < indices.count; i += 3) {
                const vertices = [0, 1, 2].map((offset) =>
                  new THREE.Vector3().fromBufferAttribute(
                    positions,
                    indices.getX(i + offset),
                  ),
                );
                area += new THREE.Triangle(...vertices).getArea();
              }
              mesh.dispose();
              return (
                <div
                  data-testid="border"
                  data-uid={child.props.userData.uid}
                  data-area={area}
                  data-color={material.props.color}
                />
              );
            })}
          </div>
        );
      },
    ),
    Plane: (props: {
      args: number[];
      userData: { uid: Uid };
      visible?: boolean;
      "material-color": string;
    }) => (
      <div
        data-testid="backing"
        data-size={JSON.stringify(props.args)}
        data-color={props["material-color"]}
        data-uid={props.userData.uid}
        data-visible={props.visible !== false}
      />
    ),
    Text: ({
      children,
      fontSize,
      color,
      onSync,
    }: {
      children: string;
      fontSize: number;
      color: string;
      onSync: (value: unknown) => void;
    }) => {
      React.useEffect(() => {
        onSync({
          textRenderInfo: {
            blockBounds: [0, 0, children.length * fontSize, fontSize],
          },
        });
      }, [children, fontSize]);
      return (
        <div data-testid="text" data-font-size={fontSize} data-color={color}>
          {children}
        </div>
      );
    },
  };
});
jest.mock("./AffordanceStrip", () => ({
  __esModule: true,
  default: () => <div data-testid="affordance" />,
}));
afterEach(cleanup);

it("keeps individual border, dark backing and category text through hover and selection", () => {
  const store = new RootStore();
  store.addNode({ id: "1", name: "test", val: 0.25 });
  store.start();
  store.setIsRunning(false);
  store.metadataStore.replace([
    { uid: "1", nature: "individual", category: "physical-object" },
  ]);
  const tree = (hovered = false) => (
    <RootStoreContext.Provider value={store}>
      <NodeLabel
        id="1"
        name="Marc"
        appearance={store.output.nodes.get("1")!}
        hovered={hovered}
      />
    </RootStoreContext.Provider>
  );
  const view = render(tree());
  expect(screen.getByTestId("backing").getAttribute("data-color")).toBe(
    "#08090D",
  );
  expect(screen.getByTestId("text").getAttribute("data-color")).toBe("#8d70c9");
  expect(screen.getByTestId("border").getAttribute("data-color")).toBe(
    "#8d70c9",
  );
  expect(screen.getByTestId("border").getAttribute("data-uid")).toBe("1");
  expect(screen.getByTestId("backing").getAttribute("data-uid")).toBe("1");
  const [width, height] = JSON.parse(
    screen.getByTestId("backing").getAttribute("data-size")!,
  );
  const area = Number(screen.getByTestId("border").getAttribute("data-area"));
  expect(area).toBeCloseTo(
    (width + 0.09) * (height + 0.09) - width * height,
    4,
  );
  view.rerender(tree(true));
  expect(screen.getByTestId("affordance")).toBeTruthy();
  act(() => store.setSelectedNode("1"));
  expect(screen.getByTestId("text").textContent).toBe("1 : Marc");
  expect(screen.getByTestId("text").getAttribute("data-font-size")).toBe("1.5");
  expect(screen.getByTestId("backing").getAttribute("data-visible")).toBe(
    "true",
  );
  expect(screen.getByTestId("backing").getAttribute("data-color")).toBe(
    "#08090D",
  );
  expect(screen.getByTestId("border")).toBeTruthy();
  store.stop();
});

it("keeps kinds filled and tan readable, including selection; pending labels stay neutral", () => {
  const store = new RootStore();
  store.addNode({ id: "1", name: "test", val: 0.25 });
  store.start();
  store.setIsRunning(false);
  expect(store.output.nodes.get("1")!).toEqual({
    background: "#999",
    text: "#333",
    border: null,
    scale: 1,
    extent: 1.618,
  });
  store.metadataStore.replace([
    { uid: "1", nature: "kind", category: "anything" },
  ]);
  render(
    <RootStoreContext.Provider value={store}>
      <NodeLabel
        id="1"
        name="concept"
        appearance={store.output.nodes.get("1")!}
        hovered={false}
      />
    </RootStoreContext.Provider>,
  );
  expect(screen.getByTestId("backing").getAttribute("data-color")).toBe(
    "#C5A58D",
  );
  expect(screen.getByTestId("text").getAttribute("data-color")).toBe("#333");
  expect(screen.queryByTestId("border")).toBeNull();
  act(() => store.setSelectedNode("1"));
  expect(screen.getByTestId("backing").getAttribute("data-visible")).toBe(
    "true",
  );
  expect(screen.getByTestId("text").getAttribute("data-color")).toBe("#333");
  expect(screen.queryByTestId("border")).toBeNull();
  store.stop();
});

it("applies strategy label scale while selection leaves physical extent unchanged", () => {
  const store = new RootStore();
  store.addNode({ id: "1", name: "scaled", val: 0.25 });
  store.start();
  store.setIsRunning(false);
  const appearance = {
    ...store.output.nodes.get("1")!,
    scale: 2,
    extent: 3.236,
  };
  render(
    <RootStoreContext.Provider value={store}>
      <NodeLabel id="1" name="scaled" hovered={false} appearance={appearance} />
    </RootStoreContext.Provider>,
  );
  expect(screen.getByTestId("text").getAttribute("data-font-size")).toBe("1.1");
  act(() => store.setSelectedNode("1"));
  expect(screen.getByTestId("text").getAttribute("data-font-size")).toBe("3");
  expect(appearance.extent).toBe(3.236);
  expect(store.isRunning).toBe(false);
  store.stop();
});
