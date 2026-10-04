import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import KindSections from "../KindDetails/KindSections";
import IndividualAspectDetails from "../IndividualDetails/Aspect";
import IndividualInformationDetails from "../IndividualDetails/Information";

// Clicking a name loads it in the graph; the socket and stores stay out.
const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));
// The relation and role sections read the socket; not under test here.
jest.mock("../KindDetails/Relation", () => () => null);
jest.mock("../KindDetails/Role", () => () => null);

// An aspect or information kind's panel below its common part (#1226).
const AspectKindDetails = (props: any) => (
  <KindSections data={{ category: "aspect", ...props }} />
);
const InformationKindDetails = (props: any) => (
  <KindSections data={{ category: "information", ...props }} />
);

beforeEach(() => loadInGraph.mockClear());

// Shaped like the models Clarity2 returns on dev (#1156).
describe("kind panels", () => {
  it("lists an aspect kind's values", () => {
    render(
      <AspectKindDetails
        nature="kind"
        values={[
          { uid: 1000004349, name: "clear" },
          { uid: 1000004351, name: "overcast" },
        ]}
        values_total={2}
        value_of={[]}
      />,
    );

    expect(screen.getByText("Values")).toBeInTheDocument();
    expect(screen.getByText("overcast")).toBeInTheDocument();
    expect(screen.queryByText("Value of")).not.toBeInTheDocument();
    expect(screen.queryByText(/more/)).not.toBeInTheDocument();
  });

  it("says how many values it doesn't show", () => {
    render(
      <AspectKindDetails
        nature="kind"
        values={[{ uid: 1, name: "0" }]}
        values_total={2304}
        value_of={[]}
      />,
    );

    expect(screen.getByText("and 2,303 more")).toBeInTheDocument();
  });

  it("shows None for a kind with no values", () => {
    render(<AspectKindDetails nature="kind" values={[]} values_total={0} />);

    expect(screen.getByText("Values")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  it("says what a value is a value of, and lists no empty Values", () => {
    render(
      <AspectKindDetails
        nature="qualification"
        values={[]}
        values_total={0}
        value_of={[{ uid: 1000004336, name: "sky condition" }]}
      />,
    );

    expect(screen.getByText("Value of")).toBeInTheDocument();
    expect(screen.getByText("sky condition")).toBeInTheDocument();
    expect(screen.queryByText("Values")).not.toBeInTheDocument();
  });

  it("calls an information kind's values its pieces of information", () => {
    render(
      <InformationKindDetails
        nature="kind"
        values={[{ uid: 1000000075, name: "Test Information" }]}
        values_total={9}
        value_of={[]}
      />,
    );

    expect(screen.getByText("Pieces of information")).toBeInTheDocument();
    expect(screen.getByText("and 8 more")).toBeInTheDocument();
  });

  it("lists a standard's editions, and what an edition is a version of", () => {
    const { unmount } = render(
      <InformationKindDetails
        nature="qualification"
        values={[]}
        values_total={0}
        value_of={[{ uid: 1, name: "MSS standard" }]}
        versions={[
          { uid: 491998, name: "MSS SP-75, 1993 edition" },
          { uid: 491999, name: "MSS SP-75, 1998 edition" },
        ]}
        version_of={[]}
      />,
    );
    expect(screen.getByText("Versions")).toBeInTheDocument();
    expect(screen.getByText("MSS SP-75, 1998 edition")).toBeInTheDocument();
    expect(screen.queryByText("Version of")).not.toBeInTheDocument();
    unmount();

    render(
      <InformationKindDetails
        nature="qualification"
        values={[]}
        values_total={0}
        value_of={[{ uid: 1, name: "MSS standard" }]}
        versions={[]}
        version_of={[{ uid: 491997, name: "MSS SP-75" }]}
      />,
    );
    expect(screen.getByText("Version of")).toBeInTheDocument();
    expect(screen.getByText("MSS SP-75")).toBeInTheDocument();
    expect(screen.queryByText("Versions")).not.toBeInTheDocument();
  });

  it("loads a value in the graph when it is clicked", () => {
    render(
      <AspectKindDetails
        nature="kind"
        values={[{ uid: 1000004351, name: "overcast" }]}
        values_total={1}
      />,
    );

    fireEvent.click(screen.getByText("overcast"));
    expect(loadInGraph).toHaveBeenCalledWith(1000004351);
  });
});

describe("individual aspect panel", () => {
  it("shows the possessor and a quality", () => {
    render(
      <IndividualAspectDetails
        possessed_by={[{ uid: 1000004539, name: "Oakland - state" }]}
        qualification_value={{
          uid: 1000004351,
          name: "overcast",
          kind: "quality",
          unit: null,
        }}
      />,
    );

    expect(screen.getByText("Aspect of")).toBeInTheDocument();
    expect(screen.getByText("Oakland - state")).toBeInTheDocument();
    expect(screen.getByText("overcast")).toBeInTheDocument();
  });

  it("shows a number as stored, with its unit", () => {
    render(
      <IndividualAspectDetails
        possessed_by={[]}
        qualification_value={{
          uid: 1000004526,
          name: "55.4",
          kind: "number",
          unit: { uid: 1000004343, name: "degree Fahrenheit" },
        }}
      />,
    );

    expect(screen.getByText("55.4")).toBeInTheDocument();
    expect(screen.getByText("degree Fahrenheit")).toBeInTheDocument();
  });

  it("shows None for no possessor and no value", () => {
    render(
      <IndividualAspectDetails possessed_by={[]} qualification_value={null} />,
    );

    expect(screen.getAllByText("None")).toHaveLength(2);
  });
});

describe("individual information panel", () => {
  const v1 = {
    uid: 1000003836,
    name: "TheProposalDraft-v1",
    status: {
      uid: 1000003837,
      name: "TheProposalDraft-v1-review status",
      value: { uid: 1000003802, name: "in progress" },
    },
  };
  const v2 = {
    uid: 1000003846,
    name: "TheProposalDraft-v2",
    status: {
      uid: 1000003847,
      name: "TheProposalDraft-v2-review status",
      value: { uid: 1000003805, name: "under review" },
    },
  };

  it("shows the current version's status, the versions and the carriers", () => {
    render(
      <IndividualInformationDetails
        versions={[v1, v2]}
        current_version={{ uid: v2.uid, name: v2.name }}
        carriers={[{ uid: 1000003811, name: "TheProposalFile" }]}
        status={v2.status}
      />,
    );

    expect(screen.getByText("under review")).toBeInTheDocument();
    expect(
      screen.getByText("(in progress)", { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("(current, under review)", { exact: false }),
    ).toBeInTheDocument();
    // v2 appears in the status line ("of v2") and in the versions list
    expect(screen.getAllByText("TheProposalDraft-v2")).toHaveLength(2);
    expect(screen.getByText("TheProposalFile")).toBeInTheDocument();
  });

  it("shows a status with no value by the aspect's name", () => {
    render(
      <IndividualInformationDetails
        status={{ uid: 880000, name: "draft status", value: null }}
      />,
    );

    expect(screen.getByText("draft status")).toBeInTheDocument();
  });

  it("lists the parts it includes and what includes it", () => {
    render(
      <IndividualInformationDetails
        includes={[{ uid: 1000006763, name: "Blake: Reyes ran the red light" }]}
        included_in={[{ uid: 1000006709, name: "TheCollision file" }]}
      />,
    );

    expect(screen.getByText("Includes")).toBeInTheDocument();
    expect(
      screen.getByText("Blake: Reyes ran the red light"),
    ).toBeInTheDocument();
    expect(screen.getByText("Included in")).toBeInTheDocument();
    expect(screen.getByText("TheCollision file")).toBeInTheDocument();
  });

  it("shows None for an information individual with no versions, carriers or status", () => {
    render(<IndividualInformationDetails />);

    expect(screen.getAllByText("None")).toHaveLength(3);
    expect(screen.queryByText("Includes")).not.toBeInTheDocument();
    expect(screen.queryByText("Included in")).not.toBeInTheDocument();
  });
});
