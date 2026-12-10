import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import PhysicalObjectKindDetails from "../PhysicalObject";

// Clicking a name loads it in the graph; the socket and stores stay out.
const loadInGraph = jest.fn();
jest.mock("../../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

beforeEach(() => loadInGraph.mockClear());

const grant = (
  factUid: number,
  role: [string, string],
  grantor: [string, string],
  own = false,
) => ({
  uid: role[0],
  name: role[1],
  grantedBy: { uid: grantor[0], name: grantor[1] },
  own,
  factUid: String(factUid),
});

// Shaped like Clarity2's model for car on dev (#1201), abridged:
// nearest grantor first, car itself grants none.
const carRoles = [
  grant(1, ["7001", "reference location"], ["160177", "material"]),
  grant(2, ["4293", "assembled whole"], ["730044", "physical object"]),
  grant(3, ["4291", "connected"], ["730044", "physical object"]),
  grant(4, ["4682", "involved"], ["730067", "individual object"]),
  grant(5, ["4729", "relator"], ["730000", "anything"]),
];

describe("kind of physical object panel (#1201)", () => {
  it("groups the roles by the kind that grants them, with a count", () => {
    render(<PhysicalObjectKindDetails possible_kinds_of_roles={carRoles} />);

    expect(screen.getByText("Possible Kinds of Roles (5)")).toBeInTheDocument();
    expect(screen.getByText("▾ From material (1)")).toBeInTheDocument();
    expect(screen.getByText("▸ From physical object (2)")).toBeInTheDocument();
    expect(
      screen.getByText("▸ From individual object (1)"),
    ).toBeInTheDocument();
    expect(screen.getByText("▸ From anything (1)")).toBeInTheDocument();
  });

  it("opens only the nearest group when the kind grants none itself", () => {
    render(<PhysicalObjectKindDetails possible_kinds_of_roles={carRoles} />);

    expect(screen.getByText("reference location")).toBeInTheDocument();
    expect(screen.queryByText("assembled whole")).not.toBeInTheDocument();
    expect(screen.queryByText("relator")).not.toBeInTheDocument();
  });

  it("opens the kind's own grants and the nearest supertype's", () => {
    render(
      <PhysicalObjectKindDetails
        possible_kinds_of_roles={[
          grant(9, ["99", "parked"], ["670024", "car"], true),
          ...carRoles,
        ]}
      />,
    );

    expect(screen.getByText("▾ Own (1)")).toBeInTheDocument();
    expect(screen.getByText("parked")).toBeInTheDocument();
    expect(screen.getByText("reference location")).toBeInTheDocument();
    expect(screen.queryByText("assembled whole")).not.toBeInTheDocument();
  });

  it("unfolds and folds a group on a click", () => {
    render(<PhysicalObjectKindDetails possible_kinds_of_roles={carRoles} />);

    fireEvent.click(screen.getByText("▸ From physical object (2)"));
    expect(screen.getByText("assembled whole")).toBeInTheDocument();
    expect(screen.getByText("connected")).toBeInTheDocument();

    fireEvent.click(screen.getByText("▾ From physical object (2)"));
    expect(screen.queryByText("assembled whole")).not.toBeInTheDocument();
  });

  it("loads a role in the graph on a click", () => {
    render(<PhysicalObjectKindDetails possible_kinds_of_roles={carRoles} />);

    fireEvent.click(screen.getByText("reference location"));

    expect(loadInGraph).toHaveBeenCalledWith("7001");
  });

  it("shows None for a kind with no roles", () => {
    render(<PhysicalObjectKindDetails possible_kinds_of_roles={[]} />);

    expect(screen.getByText("Possible Kinds of Roles (0)")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  describe("defining aspects", () => {
    const aspect = (
      factUid: number,
      name: [string, string],
      grantor: [string, string],
      value: [string, string] | null,
      own = false,
    ) => ({
      ...grant(factUid, name, grantor, own),
      value: value && { uid: String(value[0]), name: value[1] },
    });

    it("lists each defining aspect with its value, the kind's own first", () => {
      render(
        <PhysicalObjectKindDetails
          possible_kinds_of_roles={carRoles}
          definitive_kinds_of_aspects={[
            aspect(
              11,
              ["502", "colour of a red car"],
              ["900", "red car"],
              ["910", "red"],
              true,
            ),
            aspect(12, ["503", "mass of a car"], ["670024", "car"], null),
          ]}
        />,
      );

      expect(screen.getByText("Defining Aspects (2)")).toBeInTheDocument();
      expect(screen.getByText("▾ Own (1)")).toBeInTheDocument();
      expect(screen.getByText("colour of a red car")).toBeInTheDocument();
      expect(screen.getByText(": red")).toBeInTheDocument();
      expect(screen.getByText("▾ From car (1)")).toBeInTheDocument();
      expect(screen.getByText("mass of a car")).toBeInTheDocument();
    });

    it("shows nothing for a kind with no defining aspects", () => {
      render(
        <PhysicalObjectKindDetails
          possible_kinds_of_roles={carRoles}
          definitive_kinds_of_aspects={[]}
        />,
      );

      expect(screen.queryByText(/Defining Aspects/)).not.toBeInTheDocument();
    });
  });
});
