import { pickerSettings } from "../pickerSettings";

describe("pickerSettings (#1104)", () => {
  it("picks individuals of a kind and its subtypes", () => {
    expect(pickerSettings(730044, "individuals")).toEqual({
      mode: "individuals",
      constraintUID: 730044,
      constraintLabel: "individuals of UID 730044 and its subtypes",
      showModeToggle: false,
    });
  });

  it.each([0, 730000])(
    "picks every individual for %p in the individuals mode",
    (filter) => {
      expect(pickerSettings(filter, "individuals")).toMatchObject({
        mode: "individuals",
        constraintUID: 730000,
        constraintLabel: "all individuals",
      });
    }
  );

  it("picks a kind and its subtypes by default", () => {
    expect(pickerSettings(790229)).toEqual({
      mode: "constrained",
      constraintUID: 790229,
      constraintLabel: "UID 790229 and its subtypes",
      showModeToggle: false,
    });
  });

  it.each([0, 730000])("searches everything for kind filter %p", (filter) => {
    expect(pickerSettings(filter, "kinds")).toEqual({
      mode: "search",
      constraintUID: undefined,
      constraintLabel: undefined,
      showModeToggle: true,
    });
  });
});
