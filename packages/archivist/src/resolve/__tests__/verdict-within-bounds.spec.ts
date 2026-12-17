import { verdictWithinBounds } from "../resolve.service";

describe("verdictWithinBounds: Archivist re-checks two of the judge's rules", () => {
  it("turns probably-new into ambiguous when meaning search was unavailable", () => {
    expect(
      verdictWithinBounds("probably-new", null, ["1"], "unavailable"),
    ).toBe("ambiguous");
    expect(verdictWithinBounds("probably-new", null, ["1"], "used")).toBe(
      "probably-new",
    );
  });

  it("turns a match on a UID off the candidate list into ambiguous", () => {
    expect(verdictWithinBounds("matched", "9", ["1", "2"], "used")).toBe(
      "ambiguous",
    );
    expect(verdictWithinBounds("matched", undefined, ["1"], "used")).toBe(
      "ambiguous",
    );
    expect(verdictWithinBounds("matched", "2", ["1", "2"], "used")).toBe(
      "matched",
    );
  });

  it("leaves ambiguous alone", () => {
    expect(verdictWithinBounds("ambiguous", "1", ["1"], "used")).toBe(
      "ambiguous",
    );
  });
});
