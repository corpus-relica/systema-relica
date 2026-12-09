import { readFileSync } from "fs";
import * as path from "path";
import * as XLSX from "xlsx";

/**
 * #30: the E2E template installs the two methods that write a number by its
 * `#` UID over dev's old bodies (`installNumberMethodBodies`,
 * `test/e2e/template.ts`). The bodies it installs are a file, so that the
 * template's hash covers them; this checks that file against seed 099, the
 * one place a fresh install takes them from.
 */

const SEED = path.resolve(
  __dirname,
  "../../../../seed_xls/099_systema relica - Individuals.xlsx",
);
const INSTALLED = path.resolve(
  __dirname,
  "../../test/e2e/number-method-bodies.json",
);
const LH_NAME = 7;
const REL = 9;
const RH_NAME = 13;
const FULL_DEFINITION = 15;

/** Every method definition's stored text in seed 099, by method name. */
function seededDefinitions(): Map<string, string[]> {
  // A light parse: values only, which is all the loader reads.
  const workbook = XLSX.readFile(SEED, {
    sheets: "main",
    dense: true,
    cellText: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    cellNF: false,
  });
  const rows = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets.main, {
    header: 1,
    raw: true,
    defval: "",
  });
  const found = new Map<string, string[]>();
  for (const row of rows) {
    if (
      String(row[REL]) === "1225" &&
      row[RH_NAME] === "Relica method definition"
    ) {
      const name = String(row[LH_NAME]);
      found.set(name, [
        ...(found.get(name) ?? []),
        String(row[FULL_DEFINITION]),
      ]);
    }
  }
  return found;
}

describe("the E2E template's number method bodies (#30)", () => {
  const installed: Record<string, unknown> = JSON.parse(
    readFileSync(INSTALLED, "utf8"),
  );
  let seeded: Map<string, string[]>;
  beforeAll(() => {
    seeded = seededDefinitions();
  });

  it("installs exactly the two methods that write a number", () => {
    expect(Object.keys(installed).sort()).toEqual([
      "addQuantitativeAspect",
      "setValue",
    ]);
  });

  it.each(["addQuantitativeAspect", "setValue"])(
    "%s is the body seed 099 carries, with no seed token left in it",
    (name) => {
      const definitions = seeded.get(name) ?? [];
      expect(definitions).toHaveLength(1);
      expect(definitions[0]).not.toMatch(/@\{-?\d+\}/);
      expect(installed[name]).toEqual(JSON.parse(definitions[0]));
    },
  );
});
