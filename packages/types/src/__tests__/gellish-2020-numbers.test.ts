/**
 * The round trip over Gellish 2020's numbers (#28, measured in #14).
 *
 * The fixture lists every `#` UID in the Gellish 2020 dictionary's
 * "mathematics & shapes" file (July 2020) with the kind its 1726 fact gives
 * it: 6,296 UIDs, one per line, `<uid>\t<kind>`. It is extracted from the
 * dictionary itself, which isn't in this repository (the script is in the
 * context directory, 28-gellish-number-uids/scripts).
 *
 * All but ten are already in the canonical form and round-trip exactly.
 * Seven are 2020's powers of ten, written with `E+`: read, and written back
 * plain. Three are typos in 2020, which the importer (#18) corrects.
 */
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

/** 2020's powers of ten from a million up, and the plain form of each. */
const POWERS_OF_TEN: Record<string, string> = {
  "#1E+6": `#1${"0".repeat(6)}`,
  "#1E+9": `#1${"0".repeat(9)}`,
  "#1E+12": `#1${"0".repeat(12)}`,
  "#1E+15": `#1${"0".repeat(15)}`,
  "#1E+18": `#1${"0".repeat(18)}`,
  "#1E+21": `#1${"0".repeat(21)}`,
  "#1E+24": `#1${"0".repeat(24)}`,
};

/** Not number UIDs: 2020 meant #1490E-3, #1740E-3 and #225E-2. */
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
    // Every number but #1000000 (only the "M" of mega) and one typo has a kind.
    expect(classified).toHaveLength(6292);
    const differing = classified.filter(
      ([written, kind]) => numberKindOf(written) !== kind,
    );
    expect(differing).toEqual([]);
  });

  it("give the plain million 2020 already has", () => {
    // #1E+6 becomes #1000000, which 2020 also uses on its own: one thing.
    expect(NUMBERS.map(([written]) => written)).toContain(
      POWERS_OF_TEN["#1E+6"],
    );
  });
});
