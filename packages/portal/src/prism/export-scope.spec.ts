import {
  EXPORT_HIDDEN_COLLECTION_MESSAGE,
  scopeExportCollections,
} from "./export-scope";

describe("scopeExportCollections (#1381)", () => {
  const visible = ["11", "22"];

  it.each([
    ["absent", undefined],
    ["null", null],
    ["empty", []],
  ])("reads the whole scope when the request names %s", (_label, asked) => {
    expect(scopeExportCollections(asked, visible)).toEqual(["11", "22"]);
  });

  it("keeps the asked collections that are all in scope", () => {
    expect(scopeExportCollections(["22"], visible)).toEqual(["22"]);
  });

  it("reads each asked collection once", () => {
    expect(scopeExportCollections(["22", "11", "22"], visible)).toEqual([
      "22",
      "11",
    ]);
  });

  it.each([
    ["one hidden among visible ones", ["22", "99"]],
    ["only a hidden one", ["99"]],
    ["something that isn't a collection", ["abc"]],
    // a number is no UID (#32): it never matches the session's text scope
    ["a visible collection sent as a number", [22]],
  ])("refuses %s", (_label, asked) => {
    expect(() => scopeExportCollections(asked, visible)).toThrow(
      EXPORT_HIDDEN_COLLECTION_MESSAGE,
    );
  });

  it("refuses a value that isn't a list", () => {
    expect(() => scopeExportCollections("22", visible)).toThrow(
      "criteria.collections must be a list",
    );
  });

  it("never answers an empty list", () => {
    expect(() => scopeExportCollections(undefined, [])).toThrow(
      "No visible collections resolved for this session",
    );
  });
});
