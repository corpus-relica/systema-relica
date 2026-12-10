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
        about={[{ uid: "1000006709", name: "TheCollision" }]}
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
        method_for_instances_of={[{ uid: "730044", name: "physical object" }]}
        possessed_by={[{ uid: "550023", name: "point in time" }]}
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

  // A draft's versions as a tree (#1186): v2 and v3 were both made from v1.
  it("shows a piece of information's version tree, status and parts", () => {
    const draft = { uid: 10, name: "TheProposalDraft" };
    const v1 = { uid: 11, name: "TheProposalDraft v1" };
    const v2 = { uid: 12, name: "TheProposalDraft v2" };
    const v3 = { uid: 13, name: "TheProposalDraft v3" };
    const underReview = {
      uid: 31,
      name: "v3 review status",
      value: { uid: 41, name: "under review" },
    };
    render(
      <KindSections
        data={{
          uid: v3.uid,
          name: v3.name,
          nature: "qualification",
          category: "information",
          values: [],
          values_total: 0,
          value_of: [{ uid: 970101, name: "document" }],
          status: underReview,
          versions: [
            { ...draft, status: null, next_of: [] },
            { ...v1, status: null, next_of: [draft] },
            { ...v2, status: null, next_of: [v1] },
            { ...v3, status: underReview, next_of: [v1] },
          ],
          current_versions: [v2, v3],
          includes: [{ uid: 21, name: "a finding" }],
          included_in: [],
          output_of: [{ uid: 20, name: "ProposalReview" }],
          input_to: [],
          possessed_by: [],
          about: [],
          carriers: [],
        }}
      />,
    );

    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getAllByText("under review")).toHaveLength(1);
    expect(screen.getByText("Versions")).toBeInTheDocument();
    expect(screen.getByText("(after TheProposalDraft)")).toBeInTheDocument();
    expect(
      screen.getByText("(current, after TheProposalDraft v1)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "(this one, current, under review, after TheProposalDraft v1)",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Includes")).toBeInTheDocument();
    expect(screen.getByText("a finding")).toBeInTheDocument();
    expect(screen.getByText("Output of")).toBeInTheDocument();
    expect(screen.queryByText("Included in")).not.toBeInTheDocument();
    expect(screen.queryByText("Aspect of")).not.toBeInTheDocument();
  });

  it("shows no information sections for a value that has none (a colour)", () => {
    render(
      <KindSections
        data={{
          uid: 1000004351,
          name: "overcast",
          nature: "qualification",
          category: "aspect",
          values: [],
          values_total: 0,
          value_of: [{ uid: 1000004336, name: "sky condition" }],
          status: null,
          versions: [],
          current_versions: [],
        }}
      />,
    );

    expect(screen.getByText("Value of")).toBeInTheDocument();
    expect(screen.queryByText("Status")).not.toBeInTheDocument();
    expect(screen.queryByText("Versions")).not.toBeInTheDocument();
  });
});
