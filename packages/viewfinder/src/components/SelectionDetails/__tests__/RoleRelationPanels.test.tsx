import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import RoleKindDetails from "../KindDetails/Role";
import RelationKindDetails from "../KindDetails/Relation";
import { NamesSection } from "../shared/CommonSections";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

// Shaped like dev's models (#1232).
describe("a kind of role's panel", () => {
  it("shows participant's inherited players and the relation that requires it", () => {
    render(
      <RoleKindDetails
        possible_players={[
          {
            uid: "730067",
            name: "individual object",
            grantedBy: { uid: "4546", name: "involved" },
            own: false,
            factUid: "1006330",
          },
        ]}
        required_by={[
          {
            relation: { uid: "4733", name: "requires a role-2 as a" },
            thing: { uid: "5644", name: "involvement as participant" },
            factUid: "1026358",
          },
        ]}
        by_definition_role_of={[]}
      />,
    );

    expect(screen.getByText("Possible players (1)")).toBeInTheDocument();
    expect(screen.getByText("▾ From involved (1)")).toBeInTheDocument();
    expect(screen.getByText("individual object")).toBeInTheDocument();
    expect(screen.getByText("Required by")).toBeInTheDocument();
    expect(screen.getByText("as role 2:")).toBeInTheDocument();
    expect(screen.getByText("involvement as participant")).toBeInTheDocument();
    expect(
      screen.queryByText("By definition a role of"),
    ).not.toBeInTheDocument();
  });

  it("lists what a role is by definition a role of", () => {
    render(
      <RoleKindDetails
        possible_players={[]}
        by_definition_role_of={[{ uid: "990002", name: "width" }]}
      />,
    );

    expect(screen.getByText("By definition a role of")).toBeInTheDocument();
    expect(screen.getByText("width")).toBeInTheDocument();
  });
});

describe("a kind of relation's panel", () => {
  it("names its required roles and says which ancestor declares one", () => {
    render(
      <RelationKindDetails
        uid="5644"
        required_roles={{
          role1: {
            uid: "4546",
            name: "involved occurrence",
            definedOn: { uid: "4767", name: "involvement in an occurrence" },
          },
          role2: {
            uid: "640118",
            name: "participant",
            definedOn: { uid: "5644", name: "involvement as participant" },
          },
        }}
        realization_of={[
          { uid: "4648", name: "conceptual involvement in an occurrence" },
        ]}
        realized_by={[]}
      />,
    );

    expect(screen.getByText("Required roles")).toBeInTheDocument();
    expect(screen.getByText("involved occurrence")).toBeInTheDocument();
    expect(
      screen.getByText("involvement in an occurrence"),
    ).toBeInTheDocument();
    expect(screen.getByText("participant")).toBeInTheDocument();
    // role 2 is its own: no "from"
    expect(screen.getAllByText(/from/)).toHaveLength(1);
    expect(screen.getByText("Can be a realization of")).toBeInTheDocument();
    expect(screen.queryByText("Realizations")).not.toBeInTheDocument();
  });

  it("titles a relation's phrases as readings", () => {
    const phrase = (factUid: number, rel: number, name: string) => ({
      name,
      relation: { uid: String(rel), name: "" },
      language: null,
      factUid: String(factUid),
    });
    render(
      <NamesSection
        category="relation"
        names={[
          phrase(1, 1981, "has as participant"),
          phrase(2, 1986, "is a participant in"),
        ]}
      />,
    );

    expect(screen.getByText("Reads as")).toBeInTheDocument();
    expect(screen.getByText("Reads backward as")).toBeInTheDocument();
    expect(screen.queryByText("Synonyms")).not.toBeInTheDocument();
  });
});
