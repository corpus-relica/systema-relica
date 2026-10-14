import { MAX_TEMP_UID, isTempUid } from "@relica/types";

/** #1263: one temporary-UID range, 1–99, for every service. */
describe("isTempUid", () => {
  it("is 1 to 99", () => {
    expect(MAX_TEMP_UID).toBe(99);
    expect([1, 50, 99].map(isTempUid)).toEqual([true, true, true]);
    expect([0, 100, -1, 5.5, 1000000].map(isTempUid)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("reads numeric strings, as UIDs arrive off the wire", () => {
    expect(["7", " 7 ", "100", "", "abc"].map(isTempUid)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("is false for anything that isn't a number or a string", () => {
    expect([null, undefined, true, [5], {}].map(isTempUid)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});
