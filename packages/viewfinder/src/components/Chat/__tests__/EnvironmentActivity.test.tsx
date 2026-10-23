import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import EnvironmentActivity from "../EnvironmentActivity";

// #995: the chat shows what the agent did to the user's graph, so a graph
// that rearranges itself has a visible cause.
describe("EnvironmentActivity", () => {
  it("shows nothing while the agent has done nothing", () => {
    const { container } = render(<EnvironmentActivity activity={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows one line per thing the agent did, oldest first", () => {
    render(
      <EnvironmentActivity
        activity={[
          { id: 1, description: "NOUS loaded car" },
          { id: 2, description: "NOUS selected Zephyr's car" },
        ]}
      />,
    );
    const lines = screen.getAllByText(/^NOUS /);
    expect(lines.map((line) => line.textContent)).toEqual([
      "NOUS loaded car",
      "NOUS selected Zephyr's car",
    ]);
  });
});
