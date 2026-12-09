import { SearchFilterSchema, SearchMessageSchema } from "../search";
import { ExecuteSearchRequestSchema } from "../../portal/user-actions";

describe("SearchFilterSchema (#1104)", () => {
  it.each(["constraint", "individuals-of"])("accepts a %s filter", (type) => {
    expect(SearchFilterSchema.safeParse({ type, uid: "730044" }).success).toBe(
      true,
    );
  });

  it("accepts kinds to leave out (#1122)", () => {
    expect(
      SearchFilterSchema.safeParse({
        type: "constraint",
        uid: "790229",
        exclude: ["970002", "160170"],
      }).success,
    ).toBe(true);
  });

  it("accepts a constraint without values", () => {
    expect(
      SearchFilterSchema.safeParse({
        type: "constraint",
        uid: "970002",
        withoutValues: true,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["an unknown type", { type: "subtypes", uid: "730044" }],
    [
      "a number in exclude",
      { type: "constraint", uid: "790229", exclude: [970002] },
    ],
    [
      "an exclude that is not a list",
      { type: "constraint", uid: "790229", exclude: "970002" },
    ],
    [
      "a string withoutValues",
      { type: "constraint", uid: "970002", withoutValues: "true" },
    ],
    ["a number uid", { type: "constraint", uid: 730044 }],
    ["a zero uid", { type: "constraint", uid: "0" }],
    ["a fractional uid", { type: "individuals-of", uid: "1.5" }],
    ["a missing uid", { type: "individuals-of" }],
    ["a bare string", "constraint"],
  ])("refuses %s", (_label, filter) => {
    expect(SearchFilterSchema.safeParse(filter).success).toBe(false);
  });

  it("is optional on the Archivist search message and the Portal request", () => {
    expect(
      SearchMessageSchema.safeParse({
        searchTerm: "car",
        visibleCollections: ["1"],
      }).success,
    ).toBe(true);
    expect(
      ExecuteSearchRequestSchema.safeParse({ userId: 1, searchTerm: "" })
        .success,
    ).toBe(true);
  });

  it("refuses a malformed filter on the Portal request", () => {
    expect(
      ExecuteSearchRequestSchema.safeParse({
        userId: 1,
        searchTerm: "car",
        filter: { type: "constraint", uid: "x" },
      }).success,
    ).toBe(false);
  });
});
