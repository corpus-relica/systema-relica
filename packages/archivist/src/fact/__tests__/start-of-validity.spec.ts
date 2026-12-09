import { startOfValidity } from "../start-of-validity";

/** #1451: the one rule every create path uses for `effective_from`. */
describe("startOfValidity (#1451)", () => {
  const now = new Date("2026-11-29T22:00:00.000Z").toISOString();

  it("stamps exactly 1146 and 1726, as ISO text", () => {
    expect(startOfValidity({ rel_type_uid: "1146" }, now)).toBe(now);
    expect(startOfValidity({ rel_type_uid: "1726" }, now)).toBe(now);
    expect(startOfValidity({ rel_type_uid: "1146" }, now)).toBe(now);
    expect(
      startOfValidity({ rel_type_uid: "1726", effective_from: "" }, now),
    ).toBe(now);
    expect(startOfValidity({ rel_type_uid: "1146" }, now)).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
  });

  it("leaves a subtype of 1146 or 1726 and every other relation without a start", () => {
    // 5277 is a subtype of 1146 and 5020 of 1225; neither starts now.
    for (const rel of [
      "1225",
      "1981",
      "1986",
      "5020",
      "5277",
      "5025",
      "1190",
      "4714",
    ]) {
      expect({
        rel,
        start: startOfValidity({ rel_type_uid: rel }, now),
      }).toEqual({ rel, start: null });
    }
    expect(startOfValidity({ rel_type_uid: null }, now)).toBeNull();
    expect(startOfValidity({}, now)).toBeNull();
  });

  it("keeps a stated start", () => {
    const stated = "1994-01-01";
    for (const rel of ["1146", "1726", "1225", "5025"]) {
      // Kept as the same day, written as UTC midnight ISO text since #1453
      // (the column is a timestamptz, which would read a bare date in the
      // session's time zone)
      expect(
        startOfValidity({ rel_type_uid: rel, effective_from: stated }, now),
      ).toBe("1994-01-01T00:00:00.000Z");
    }
  });
});
