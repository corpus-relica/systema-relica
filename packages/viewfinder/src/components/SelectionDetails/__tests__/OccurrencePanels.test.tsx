import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import IndividualOccurrenceDetails from "../IndividualDetails/Occurrence";
import OccurrenceKindDetails from "../KindDetails/Occurrence";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

const involved = (
  factUid: number,
  phrase: string,
  uid: number,
  name: string,
) => ({
  relation: { uid: String(factUid), name: phrase },
  thing: { uid: String(uid), name },
  factUid: String(factUid),
});

// Shaped like dev's models (#1230).
describe("an individual occurrence's panel", () => {
  it("groups TheCollision's involvements by phrase and shows its point, place and information", () => {
    render(
      <IndividualOccurrenceDetails
        involvements={[
          {
            ...involved(1, "has as participant", 1000006706, "Reyes sedan"),
            relation: { uid: "5644", name: "has as participant" },
          },
          {
            ...involved(2, "has as participant", 1000006707, "Blake pickup"),
            relation: { uid: "5644", name: "has as participant" },
          },
          involved(3, "involvement as witness", 1000006731, "Wren Alvarez"),
        ]}
        point_in_time={{
          uid: "1000006736",
          name: "TheCollision - point in time",
          ms: Date.UTC(2026, 2, 14, 18, 42),
        }}
        place={{ uid: "1000006708", name: "Telegraph & 27th intersection" }}
        described_in={[{ uid: "1000006711", name: "Police Report 26-4411" }]}
        causes={[{ uid: "1000006760", name: "Reyes cervical strain" }]}
        parts={[]}
        aspects={[]}
      />,
    );

    expect(screen.getByText("Involved")).toBeInTheDocument();
    expect(screen.getByText("has as participant:")).toBeInTheDocument();
    expect(screen.getByText("Reyes sedan")).toBeInTheDocument();
    expect(screen.getByText("Blake pickup")).toBeInTheDocument();
    expect(screen.getByText("When")).toBeInTheDocument();
    expect(
      screen.getByText("Telegraph & 27th intersection"),
    ).toBeInTheDocument();
    expect(screen.getByText("Police Report 26-4411")).toBeInTheDocument();
    expect(screen.getByText("Causes")).toBeInTheDocument();
    // optional sections with nothing in them are hidden
    expect(screen.queryByText("Parts")).not.toBeInTheDocument();
    expect(screen.queryByText("Aspects")).not.toBeInTheDocument();
    expect(screen.queryByText("Due within")).not.toBeInTheDocument();
  });

  it("shows the burger assembly's period, its order and the state it began", () => {
    const start = Date.UTC(2026, 5, 11, 19, 11);
    render(
      <IndividualOccurrenceDetails
        period={{
          uid: "1000001702",
          name: "period·1781204880000",
          start_ms: start,
          end_ms: start + 120000,
          duration_ms: 120000,
        }}
        previous={[{ uid: "1000001685", name: "ThePatty - burger cooking" }]}
        next={[{ uid: "1000001690", name: "TheCheeseburger - serving" }]}
        began_states={[{ uid: "1000001700", name: "TheCheeseburger - state" }]}
      />,
    );

    expect(screen.getByText(/\(2 min\)/)).toBeInTheDocument();
    expect(screen.getByText("Before")).toBeInTheDocument();
    expect(screen.getByText("ThePatty - burger cooking")).toBeInTheDocument();
    expect(screen.getByText("After")).toBeInTheDocument();
    expect(screen.getByText("Began")).toBeInTheDocument();
  });

  it("shows nothing for an occurrence with no one-step facts", () => {
    const { container } = render(<IndividualOccurrenceDetails />);
    expect(container.textContent).toBe("");
  });
});

describe("a kind of occurrence's panel", () => {
  it("lists its involvements by definition and the information about it", () => {
    render(
      <OccurrenceKindDetails
        definitive_kinds_of_aspects={[]}
        involvements_by_definition={[
          involved(1, "can have as input a", 550501, "electricity"),
          involved(2, "is by definition concerning a", 550500, "battery"),
        ]}
        information_about={[{ uid: "990200", name: "incident report" }]}
      />,
    );

    expect(screen.getByText("Involvements by definition")).toBeInTheDocument();
    expect(screen.getByText("can have as input a:")).toBeInTheDocument();
    expect(screen.getByText("battery")).toBeInTheDocument();
    expect(screen.getByText("Information about it")).toBeInTheDocument();
    expect(screen.getByText("incident report")).toBeInTheDocument();
    expect(screen.queryByText("UNDER CONSTRUCTION O")).not.toBeInTheDocument();
  });

  it("shows nothing for a kind with none of them", () => {
    const { container } = render(<OccurrenceKindDetails />);
    expect(container.textContent).toBe("");
  });
});
