import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import KindSections from "../KindDetails/KindSections";
import IndividualSection from "../IndividualDetails/IndividualSection";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));
// Category sections that read the socket stand in as markers.
jest.mock(
  "../KindDetails/Relation",
  () =>
    function Relation() {
      return <div>relation section</div>;
    },
);
jest.mock(
  "../KindDetails/Role",
  () =>
    function Role() {
      return <div>role section</div>;
    },
);
jest.mock(
  "../KindDetails/Occurrence",
  () =>
    function Occurrence() {
      return <div>occurrence section</div>;
    },
);
jest.mock(
  "../IndividualDetails/PhysicalObject",
  () =>
    function PhysicalObject() {
      return <div>physical object section</div>;
    },
);

// Shaped like the models Clarity2 returns on dev (#1226).
describe("a kind's sections", () => {
  it("gives a unit the value section, not its category's (ohm, category relation)", () => {
    render(
      <KindSections
        data={{
          uid: 570104,
          name: "ohm",
          nature: "qualification",
          category: "relation",
          values: [],
          values_total: 0,
          value_of: [{ uid: 570599, name: "electric resistance scale" }],
        }}
      />,
    );

    expect(screen.getByText("Value of")).toBeInTheDocument();
    expect(screen.getByText("electric resistance scale")).toBeInTheDocument();
    expect(screen.queryByText("relation section")).not.toBeInTheDocument();
    expect(screen.queryByText("Values")).not.toBeInTheDocument();
  });

  it("gives an occurrence value the value section, not the occurrence stub", () => {
    render(
      <KindSections
        data={{
          nature: "qualification",
          category: "occurrence",
          values: [],
          values_total: 0,
          value_of: [{ uid: 1, name: "some occurrence kind" }],
        }}
      />,
    );

    expect(screen.queryByText("occurrence section")).not.toBeInTheDocument();
    expect(screen.getByText("Value of")).toBeInTheDocument();
  });

  it("lists a scale's units below its relation section", () => {
    render(
      <KindSections
        data={{
          uid: 570599,
          name: "electric resistance scale",
          nature: "kind",
          category: "relation",
          values: [
            { uid: 570104, name: "ohm" },
            { uid: 570105, name: "kiloohm" },
          ],
          values_total: 7,
          value_of: [],
        }}
      />,
    );

    expect(screen.getByText("relation section")).toBeInTheDocument();
    expect(screen.getByText("Values")).toBeInTheDocument();
    expect(screen.getByText("ohm")).toBeInTheDocument();
    expect(screen.getByText("and 5 more")).toBeInTheDocument();
  });

  it("hides an empty Values section outside aspect and information", () => {
    render(
      <KindSections
        data={{
          nature: "kind",
          category: "occurrence",
          values: [],
          values_total: 0,
          value_of: [],
        }}
      />,
    );

    expect(screen.getByText("occurrence section")).toBeInTheDocument();
    expect(screen.queryByText("Values")).not.toBeInTheDocument();
  });

  it("shows an anything kind's common part only (collection of facts)", () => {
    const { container } = render(
      <KindSections
        data={{
          uid: 970178,
          name: "collection of facts",
          nature: "kind",
          category: "anything",
          values: [],
          values_total: 0,
          value_of: [],
        }}
      />,
    );

    expect(container.textContent).toBe("");
  });
});

describe("an individual's section", () => {
  it.each([
    ["a collection", "anything"],
    ["a coordinate system", "role"],
  ])("shows nothing for %s (common part only)", (_label, category) => {
    const { container } = render(
      <IndividualSection data={{ uid: 1, name: "x", category }} />,
    );

    expect(container.textContent).toBe("");
  });

  it("still routes a physical object to its section", () => {
    render(<IndividualSection data={{ category: "physical-object" }} />);

    expect(screen.getByText("physical object section")).toBeInTheDocument();
  });
});
