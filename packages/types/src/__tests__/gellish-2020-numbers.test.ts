import { readFileSync } from "fs";
import { join } from "path";
import {
  canonicalNumberUid,
  numberKindOf,
  numberUidOf,
  writtenTextOf,
} from "../number-uids";
import { isNumberUidShape } from "../uid";

const NUMBERS: [written: string, kind: string][] = readFileSync(
  join(__dirname, "fixtures", "gellish-2020-number-uids.tsv"),
  "utf8",
)
  .split("\n")
  .filter((line) => line !== "")
  .map((line) => {
    const [written, kind = ""] = line.split("\t");
    return [written, kind];
  });

const POWERS_OF_TEN: Record<string, string> = {
  "#1E+6": `#1${"0".repeat(6)}`,
  "#1E+9": `#1${"0".repeat(9)}`,
  "#1E+12": `#1${"0".repeat(12)}`,
  "#1E+15": `#1${"0".repeat(15)}`,
  "#1E+18": `#1${"0".repeat(18)}`,
  "#1E+21": `#1${"0".repeat(21)}`,
  "#1E+24": `#1${"0".repeat(24)}`,
};

const TYPOS = ["#1.490E-3", "#1.740E-3", "#225E-4-2"];

describe("Gellish 2020's number UIDs", () => {
  it("are the 6,296 of the mathematics & shapes file", () => {
    expect(NUMBERS).toHaveLength(6296);
    expect(new Set(NUMBERS.map(([written]) => written)).size).toBe(6296);
  });

  it("round-trip exactly, all but the seven powers of ten and three typos", () => {
    const exact: string[] = [];
    const rewritten: Record<string, string | null> = {};
    const refused: string[] = [];
    for (const [written] of NUMBERS) {
      const text = writtenTextOf(written);
      if (text === null) refused.push(written);
      else if (numberUidOf(text) === written) exact.push(written);
      else rewritten[written] = numberUidOf(text);
    }
    expect(refused).toEqual(TYPOS);
    expect(rewritten).toEqual(POWERS_OF_TEN);
    expect(exact).toHaveLength(6286);
  });

  it("are UIDs exactly when they round-trip", () => {
    const notUids = NUMBERS.map(([written]) => written).filter(
      (written) => !isNumberUidShape(written),
    );
    expect(notUids.sort()).toEqual(
      [...TYPOS, ...Object.keys(POWERS_OF_TEN)].sort(),
    );
    for (const [written] of NUMBERS) {
      if (isNumberUidShape(written)) {
        expect(canonicalNumberUid(written)).toBe(written);
      }
    }
  });

  it("each have the kind their UID gives, with no exception", () => {
    const classified = NUMBERS.filter(
      ([written, kind]) => kind !== "" && !TYPOS.includes(written),
    );
    expect(classified).toHaveLength(6292);
    const differing = classified.filter(
      ([written, kind]) => numberKindOf(written) !== kind,
    );
    expect(differing).toEqual([]);
  });

  it("give the plain million 2020 already has", () => {
    expect(NUMBERS.map(([written]) => written)).toContain(
      POWERS_OF_TEN["#1E+6"],
    );
  });
});
