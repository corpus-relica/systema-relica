import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { KindMembers, NamesSection } from "../shared/CommonSections";
import { EntityRefList } from "../shared/EntityRefList";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

const name = (
  factUid: number,
  rel: number,
  text: string,
  language: { uid: string; name: string } | null = null,
) => ({
  name: text,
  relation: { uid: String(rel), name: "" },
  language,
  factUid: String(factUid),
});

// Shaped like the models Clarity2 returns (#1227).
describe("the names section", () => {
  it("groups names by relation, with a non-English name's language", () => {
    render(
      <NamesSection
        names={[
          name(1, 1981, "town"),
          name(2, 1981, "ville", { uid: "910038", name: "French" }),
          name(3, 5523, "Mohm"),
          name(4, 1986, "is driven by"),
        ]}
      />,
    );

    expect(screen.getByText("Names")).toBeInTheDocument();
    expect(screen.getByText("Synonyms")).toBeInTheDocument();
    expect(screen.getByText("Symbols")).toBeInTheDocument();
    expect(screen.getByText("Inverse phrases")).toBeInTheDocument();
    expect(screen.getByText("ville")).toBeInTheDocument();
    expect(screen.getByText("(French)")).toBeInTheDocument();
  });

  it("says what term a symbol stands for (a unit named by its symbol)", () => {
    render(
      <NamesSection
        names={[{ ...name(1570603, 5523, "Mohm"), of: "megaohm" }]}
      />,
    );

    expect(screen.getByText("Mohm")).toBeInTheDocument();
    expect(screen.getByText("for megaohm")).toBeInTheDocument();
  });

  it("titles a relation's base and inverse phrases as its readings, its 1981 names as synonyms (#17)", () => {
    render(
      <NamesSection
        category="relation"
        names={[
          name(1, 6066, "is a part of"),
          name(2, 1986, "has as part"),
          name(3, 1981, "part-whole relation"),
        ]}
      />,
    );

    expect(screen.getByText("Reads as")).toBeInTheDocument();
    expect(screen.getByText("Reads backward as")).toBeInTheDocument();
    expect(screen.getByText("Synonyms")).toBeInTheDocument();
  });

  it("is hidden when the thing has no other names", () => {
    const { container } = render(<NamesSection names={[]} />);

    expect(container.textContent).toBe("");
  });
});

describe("a kind's subtypes and individuals", () => {
  it("lists the first ones and says how many more there are", () => {
    render(
      <KindMembers
        subtypes={[{ uid: "700009", name: "capital city" }]}
        subtypes_total={1}
        individuals={[{ uid: "1000003765", name: "San Francisco" }]}
        individuals_total={433}
      />,
    );

    expect(screen.getByText("Subtypes")).toBeInTheDocument();
    expect(screen.getByText("capital city")).toBeInTheDocument();
    expect(screen.getByText("Individuals")).toBeInTheDocument();
    expect(screen.getByText("and 432 more")).toBeInTheDocument();
  });

  it("hides both when a kind has neither", () => {
    const { container } = render(
      <KindMembers
        subtypes={[]}
        subtypes_total={0}
        individuals={[]}
        individuals_total={0}
      />,
    );

    expect(container.textContent).toBe("");
  });
});

describe("the common part's titles", () => {
  it("says None for a section every entity has (Classified as)", () => {
    render(<EntityRefList title="Classified as" refs={[]} />);

    expect(screen.getByText("Classified as")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  it("names a kind's supertypes instead of showing their UIDs (#1223)", () => {
    render(
      <EntityRefList
        title="Supertypes"
        refs={[
          { uid: "790123", name: "state" },
          { uid: "2849", name: "plural object" },
        ]}
      />,
    );

    expect(screen.getByText("state")).toBeInTheDocument();
    expect(screen.getByText("plural object")).toBeInTheDocument();
    expect(screen.queryByText("790123")).not.toBeInTheDocument();
  });
});
