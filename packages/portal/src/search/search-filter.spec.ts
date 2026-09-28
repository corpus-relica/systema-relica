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

  it.each([
    ["an unknown type", { type: "subtypes", uid: "1" }],
    ["a non-numeric uid", { type: "constraint", uid: "abc" }],
    ["an empty uid", { type: "constraint", uid: "" }],
    ["a bare word", "constraint"],
    ["a number", 40018],
  ])("refuses %s with a 400", (_label, raw) => {
    expect(() => parseSearchFilterParam(raw)).toThrow(BadRequestException);
  });
});
