import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { OtherRelations } from "../shared/OtherRelations";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

// Shaped like the models Clarity2 returns (#1228).
describe("other relations", () => {
  it("shows each fact as its stored sentence, grouped by relation", () => {
    render(
      <OtherRelations
        relations={[
          {
            relation: { uid: "1000001", name: "is father of" },
            total: 12,
            facts: [
              {
                factUid: "1",
                lh: { uid: "1000000091", name: "Jean-Claude" },
                phrase: "is father of",
                rh: { uid: "1000000081", name: "Marc-Philippe" },
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText("Other relations")).toBeInTheDocument();
    expect(screen.getByText("is father of (12)")).toBeInTheDocument();
    expect(screen.getByText("Jean-Claude")).toBeInTheDocument();
    expect(screen.getByText("Marc-Philippe")).toBeInTheDocument();
    expect(screen.getByText("and 11 more")).toBeInTheDocument();
  });

  it("is hidden when every fact has its section", () => {
    const { container } = render(<OtherRelations relations={[]} />);
    expect(container.textContent).toBe("");
  });
});
