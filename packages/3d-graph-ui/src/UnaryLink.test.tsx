import type { Uid } from "@relica/types";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import UnaryLink from "./UnaryLink";
jest.mock("@react-three/drei", () => ({
  Torus: (props: {
    args: number[];
    children?: React.ReactElement;
    userData: { uid: Uid };
    visible?: boolean;
  }) => (
    <div
      data-testid={props.visible === false ? "hit" : "loop"}
      data-uid={props.userData.uid}
      data-radius={props.args[0]}
      data-width={props.args[1]}
      data-opacity={props.children?.props.opacity}
      data-color={props.children?.props.color}
    />
  ),
  Billboard: () => null,
  Text: () => null,
}));
afterEach(cleanup);
it("uses strategy width/opacity and node extent for a self-loop with a separate minimum hit width", () => {
  // Native Three tags are inert in this harness; inspect the real props passed to Torus.
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(
      <UnaryLink
        id="5"
        idx={0}
        linksLength={1}
        offset={0}
        pos={[0, 0, 0]}
        label="loop"
        hovered={false}
        appearance={{ color: "lime", width: 0.2, opacity: 0.3 }}
        nodeExtent={3.236}
      />,
    );
    expect(screen.getByTestId("loop").getAttribute("data-radius")).toBe("4");
    expect(screen.getByTestId("loop").getAttribute("data-width")).toBe("0.2");
    expect(screen.getByTestId("loop").getAttribute("data-opacity")).toBe("0.3");
    expect(screen.getByTestId("loop").getAttribute("data-color")).toBe("lime");
    expect(screen.getByTestId("hit").getAttribute("data-width")).toBe("0.5");
    expect(screen.getByTestId("hit").getAttribute("data-uid")).toBe("5");
  } finally {
    error.mockRestore();
  }
});
