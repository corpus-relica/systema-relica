import { dropsValues, isPlainValue, searchFilterOf } from "../want-filter";

// #1309: want/under -> search:hybrid's filter.
describe("searchFilterOf", () => {
  it("looks for kinds under 730000, or under the given kind", () => {
    expect(searchFilterOf("kind")).toEqual({
      filter: { type: "constraint", uid: "730000" },
    });
    expect(searchFilterOf("kind", "40018")).toEqual({
      filter: { type: "constraint", uid: "40018" },
    });
  });

  it("looks for individuals of a kind, every individual without one", () => {
    expect(searchFilterOf("individual")).toEqual({
      filter: { type: "individuals-of", uid: "730000" },
    });
    expect(searchFilterOf("individual", "990010")).toEqual({
      filter: { type: "individuals-of", uid: "990010" },
    });
  });

  it("looks for a kind's values", () => {
    expect(searchFilterOf("value", "550003")).toEqual({ valuesOf: "550003" });
  });

  it("looks for relations without states and occurrences", () => {
    expect(searchFilterOf("relation")).toEqual({
      filter: { type: "constraint", uid: "2850", exclude: ["790123"] },
    });
  });

  it("filters nothing for any, but drops plain values", () => {
    expect(searchFilterOf("any")).toEqual({});
    expect(dropsValues("any")).toBe(true);
    expect(isPlainValue({ nature: "qualification", category: "aspect" })).toBe(
      true,
    );
    expect(
      isPlainValue({ nature: "qualification", category: "information" }),
    ).toBe(false);
    expect(isPlainValue({ nature: "kind", category: "aspect" })).toBe(false);
  });
});
