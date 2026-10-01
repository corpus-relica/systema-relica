import { BadRequestException } from "@nestjs/common";
import { parseSearchFilterParam } from "./search-filter";

describe("parseSearchFilterParam (#1104)", () => {
  it.each([undefined, null, ""])("is absent for %p", (raw) => {
    expect(parseSearchFilterParam(raw)).toBeUndefined();
  });

  it("reads a nested query object with a string uid", () => {
    expect(
      parseSearchFilterParam({ type: "individuals-of", uid: "730044" }),
    ).toEqual({ type: "individuals-of", uid: 730044 });
  });

  it("reads a JSON string", () => {
    expect(parseSearchFilterParam('{"type":"constraint","uid":40018}')).toEqual(
      { type: "constraint", uid: 40018 },
    );
  });

  it("reads the kinds to leave out, from a query or JSON (#1122)", () => {
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "790229",
        exclude: ["970002", "160170"],
      }),
    ).toEqual({ type: "constraint", uid: 790229, exclude: [970002, 160170] });
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "790229",
        exclude: "970002",
      }),
    ).toEqual({ type: "constraint", uid: 790229, exclude: [970002] });
    expect(
      parseSearchFilterParam(
        '{"type":"constraint","uid":790229,"exclude":[970002]}',
      ),
    ).toEqual({ type: "constraint", uid: 790229, exclude: [970002] });
  });

  it("reads withoutValues, from a query or JSON (#1123)", () => {
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "970002",
        withoutValues: "true",
      }),
    ).toEqual({ type: "constraint", uid: 970002, withoutValues: true });
    expect(
      parseSearchFilterParam(
        '{"type":"constraint","uid":970002,"withoutValues":false}',
      ),
    ).toEqual({ type: "constraint", uid: 970002, withoutValues: false });
  });

  it.each([
    ["an unknown type", { type: "subtypes", uid: "1" }],
    [
      "a non-numeric exclude",
      { type: "constraint", uid: "1", exclude: ["abc"] },
    ],
    [
      "a JSON exclude that is not a list",
      '{"type":"constraint","uid":1,"exclude":2}',
    ],
    [
      "a withoutValues that is not true or false",
      { type: "constraint", uid: "1", withoutValues: "yes" },
    ],
    ["a non-numeric uid", { type: "constraint", uid: "abc" }],
    ["an empty uid", { type: "constraint", uid: "" }],
    ["a bare word", "constraint"],
    ["a number", 40018],
  ])("refuses %s with a 400", (_label, raw) => {
    expect(() => parseSearchFilterParam(raw)).toThrow(BadRequestException);
  });
});
