import { isTempUid } from "../temp-uids";

describe("isTempUid", () => {
  it("takes 1 to 99", () => {
    expect(isTempUid("1")).toBe(true);
    expect(isTempUid("99")).toBe(true);
    expect(isTempUid("100")).toBe(false);
  });
});
