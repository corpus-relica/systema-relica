import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import IndividualPhysicalObjectDetails from "../IndividualDetails/PhysicalObject";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

const rel = (factUid: number, phrase: string, uid: number, name: string) => ({
  relation: { uid: String(factUid), name: phrase },
  thing: { uid: String(uid), name },
  factUid: String(factUid),
});

// Shaped like dev's models (#1229).
describe("an individual physical object's panel", () => {
  it("shows San Francisco's whole, current state, aspects and depiction", () => {
    render(
      <IndividualPhysicalObjectDetails
        part_of={[{ uid: "2700848", name: "California" }]}
        parts={[]}
        parts_total={0}
        current_states={[
          {
            state: { uid: "1000006549", name: "San Francisco - state" },
            kind: { uid: "1000004334", name: "weather state" },
            since_ms: Date.UTC(2026, 6, 12, 21, 32),
          },
        ]}
        states_total={11}
        aspects={[
          {
            uid: "1000006414",
            name: "San Francisco - latitude",
            classifier: { uid: "1", name: "latitude" },
            value: { uid: "2", name: "37.77", unit: null },
          },
        ]}
        described_in={[
          rel(
            1,
            "is depicted in",
            1000004378,
            "San Francisco skyline hero image",
          ),
        ]}
      />,
    );

    expect(screen.getByText("Part of")).toBeInTheDocument();
    expect(screen.getByText("California")).toBeInTheDocument();
    expect(screen.queryByText("Parts")).not.toBeInTheDocument();
    expect(screen.getByText("Current states")).toBeInTheDocument();
    expect(screen.getByText("weather state:")).toBeInTheDocument();
    expect(screen.getByText("11 states in all")).toBeInTheDocument();
    expect(screen.getByText("latitude")).toBeInTheDocument();
    expect(screen.getByText(": 37.77")).toBeInTheDocument();
    expect(screen.getByText("is depicted in:")).toBeInTheDocument();
  });

  it("groups what Marc-Philippe takes part in by the backward phrase", () => {
    render(
      <IndividualPhysicalObjectDetails
        takes_part_in={[
          rel(1, "is participant in", 1000006938, "Heather Meeker Meeting 001"),
          rel(2, "is participant in", 1000006939, "Too Much Screeentime!"),
          rel(3, "is performer in", 1000006997, "Fix Marc's oven"),
        ]}
      />,
    );

    expect(screen.getByText("Takes part in")).toBeInTheDocument();
    expect(screen.getByText("is participant in:")).toBeInTheDocument();
    expect(screen.getByText("Fix Marc's oven")).toBeInTheDocument();
  });

  it("lists TheCheeseburger's parts with how many there are", () => {
    render(
      <IndividualPhysicalObjectDetails
        parts={[
          { uid: "1000001677", name: "ThePatty" },
          { uid: "1000001678", name: "TheCheese" },
        ]}
        parts_total={3}
      />,
    );

    expect(screen.getByText("Parts")).toBeInTheDocument();
    expect(screen.getByText("and 1 more")).toBeInTheDocument();
  });

  it("shows nothing for an object with no one-step facts", () => {
    const { container } = render(<IndividualPhysicalObjectDetails />);
    expect(container.textContent).toBe("");
  });
});
