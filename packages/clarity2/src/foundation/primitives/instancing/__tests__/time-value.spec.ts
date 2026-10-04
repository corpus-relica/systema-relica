import { msOfTimeValueName } from "../time-value";

describe("msOfTimeValueName (#1226)", () => {
  it("reads integer milliseconds", () => {
    expect(msOfTimeValueName("1753378200000")).toBe(1753378200000);
  });

  it("reads the seed sheets' scientific notation", () => {
    expect(msOfTimeValueName("1.75572E+12")).toBe(1755720000000);
  });

  it("reads an ISO date", () => {
    expect(msOfTimeValueName("2025-08-20T20:08:03.520Z")).toBe(
      Date.UTC(2025, 7, 20, 20, 8, 3, 520),
    );
  });

  it("gives null for no name or a name that is no time", () => {
    expect(msOfTimeValueName(undefined)).toBeNull();
    expect(msOfTimeValueName("")).toBeNull();
    expect(msOfTimeValueName("noon")).toBeNull();
  });
});
