import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import IndividualInformationDetails from "../IndividualDetails/Information";
import KindSections from "../KindDetails/KindSections";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));
jest.mock("../KindDetails/Relation", () => () => null);
jest.mock("../KindDetails/Role", () => () => null);

// Shaped like dev's models (#1233).
describe("information panels", () => {
  it("says what a police report is about", () => {
    render(
      <IndividualInformationDetails
        carriers={[]}
        about={[{ uid: 1000006709, name: "TheCollision" }]}
        output_of={[]}
        method_for_instances_of={[]}
        possessed_by={[]}
      />,
    );

    expect(screen.getByText("About")).toBeInTheDocument();
    expect(screen.getByText("TheCollision")).toBeInTheDocument();
    expect(screen.queryByText("Output of")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Method of instances of"),
    ).not.toBeInTheDocument();
  });

  it("says which kinds a method definition is mounted on", () => {
    render(
      <IndividualInformationDetails
        methodDefinition={{ dsl: "" }}
        method_for_instances_of={[{ uid: 730044, name: "physical object" }]}
        possessed_by={[{ uid: 550023, name: "point in time" }]}
      />,
    );

    expect(screen.getByText("Method of instances of")).toBeInTheDocument();
    expect(screen.getByText("physical object")).toBeInTheDocument();
    expect(screen.getByText("Method of the kind")).toBeInTheDocument();
  });

  it("says what a kind of information is by definition about", () => {
    render(
      <KindSections
        data={{
          nature: "kind",
          category: "information",
          values: [],
          values_total: 0,
          about: [{ uid: 990300, name: "incident" }],
        }}
      />,
    );

    expect(
      screen.getByText("By definition information about"),
    ).toBeInTheDocument();
    expect(screen.getByText("incident")).toBeInTheDocument();
    expect(screen.getByText("Pieces of information")).toBeInTheDocument();
  });

  it("gives a piece of information made as a value its subject and carriers", () => {
    render(
      <KindSections
        data={{
          nature: "qualification",
          category: "information",
          values: [],
          values_total: 0,
          value_of: [{ uid: 970002, name: "information" }],
          about: [{ uid: 1000006900, name: "the roof" }],
          carriers: [{ uid: 1000007101, name: "notes.pdf" }],
        }}
      />,
    );

    expect(screen.getByText("Value of")).toBeInTheDocument();
    expect(screen.getByText("the roof")).toBeInTheDocument();
    expect(screen.getByText("notes.pdf")).toBeInTheDocument();
  });
});
