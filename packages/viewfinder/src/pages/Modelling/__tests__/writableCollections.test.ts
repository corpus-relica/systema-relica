import {
  initialCollection,
  writableCollectionsOf,
} from "../writableCollections";

describe("Modelling collection dropdown (#1102)", () => {
  const items = [
    { uid: "600", name: "Library", writable: false },
    { uid: "500", name: "Hugo's Facts", writable: true, isDefault: true },
    { uid: "700", name: "Shared", writable: true },
  ];

  it("lists only the collections the caller may write to", () => {
    expect(writableCollectionsOf(items).map((c) => c.uid)).toEqual([
      "500",
      "700",
    ]);
  });

  it("offers nothing until the list arrives", () => {
    expect(writableCollectionsOf(undefined)).toEqual([]);
  });

  it("preselects the caller's default, else the first", () => {
    expect(initialCollection(writableCollectionsOf(items))?.uid).toBe("500");
    expect(
      initialCollection([
        { uid: "700", name: "Shared" },
        { uid: "800", name: "Other" },
      ])?.uid,
    ).toBe("700");
    expect(initialCollection([])).toBeUndefined();
  });
});
