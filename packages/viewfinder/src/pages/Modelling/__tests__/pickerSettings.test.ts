import { pickerSettings } from "../pickerSettings";

describe("pickerSettings (#1104)", () => {
  it("picks individuals of a kind and its subtypes", () => {
    expect(pickerSettings("730044", "individuals")).toEqual({
      mode: "individuals",
      constraintUID: "730044",
      constraintLabel: "individuals of UID 730044 and its subtypes",
      showModeToggle: false,
    });
  });

  it.each([null, "730000"])(
    "picks every individual for %p in the individuals mode",
    (filter) => {
      expect(pickerSettings(filter, "individuals")).toMatchObject({
        mode: "individuals",
        constraintUID: "730000",
        constraintLabel: "all individuals",
      });
    },
  );

  it("picks a kind and its subtypes by default", () => {
    expect(pickerSettings("790229")).toEqual({
      mode: "constrained",
      constraintUID: "790229",
      constraintLabel: "UID 790229 and its subtypes",
      showModeToggle: false,
    });
  });

  it("leaves out the excluded kinds and says so (#1122)", () => {
    expect(pickerSettings("790229", "kinds", ["970002", "160170"])).toEqual({
      mode: "constrained",
      constraintUID: "790229",
      constraintExclude: ["970002", "160170"],
      constraintLabel:
        "UID 790229 and its subtypes, except UIDs 970002, 160170 and their subtypes",
      showModeToggle: false,
    });
  });

  it("leaves out values on request and says so (#1123)", () => {
    expect(pickerSettings("970002", "kinds", [], true)).toEqual({
      mode: "constrained",
      constraintUID: "970002",
      constraintWithoutValues: true,
      constraintLabel: "UID 970002 and its subtypes, without values",
      showModeToggle: false,
    });
  });

  it("asks for no values only from a kinds picker", () => {
    expect(
      pickerSettings("730044", "individuals", [], true).constraintWithoutValues,
    ).toBeUndefined();
    expect(
      pickerSettings(null, "kinds", [], true).constraintWithoutValues,
    ).toBe(undefined);
  });

  it("names a single excluded kind", () => {
    expect(
      pickerSettings("730044", "individuals", ["40018"]).constraintLabel,
    ).toBe(
      "individuals of UID 730044 and its subtypes, except UID 40018 and its subtypes",
    );
  });

  it("picks a kind's values (#1209)", () => {
    expect(pickerSettings("1733", "values")).toEqual({
      mode: "values",
      constraintUID: "1733",
      constraintLabel: "values of UID 1733 and its subtypes",
      showModeToggle: false,
    });
  });

  it.each([null, "730000"])(
    "picks every value for %p in the values mode",
    (filter) => {
      expect(pickerSettings(filter, "values")).toMatchObject({
        mode: "values",
        constraintUID: "730000",
        constraintLabel: "all values",
      });
    },
  );

  it("sends no exclusions or value switch with a values picker", () => {
    const settings = pickerSettings("1733", "values", ["40018"], true);
    expect(settings.constraintExclude).toBeUndefined();
    expect(settings.constraintWithoutValues).toBeUndefined();
  });

  it("sends every key, so fact-search-ui gets them all", () => {
    for (const settings of [
      pickerSettings("790229"),
      pickerSettings(null),
      pickerSettings("730044", "individuals"),
      pickerSettings("1733", "values"),
    ]) {
      expect(Object.keys(settings).sort()).toEqual([
        "constraintExclude",
        "constraintLabel",
        "constraintUID",
        "constraintWithoutValues",
        "mode",
        "showModeToggle",
      ]);
    }
  });

  it.each([null, "730000"])(
    "searches everything for kind filter %p",
    (filter) => {
      expect(pickerSettings(filter, "kinds")).toEqual({
        mode: "search",
        constraintUID: undefined,
        constraintLabel: undefined,
        showModeToggle: true,
      });
    },
  );
});
