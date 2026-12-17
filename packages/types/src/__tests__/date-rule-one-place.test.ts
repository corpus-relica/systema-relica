/**
 * The date rule is one predicate (#27, #35): `isDateUid` / `isDayUid` in
 * TypeScript, `isDateUidSql` in SQL. Before #30 it was written out as a
 * number range in four places, and as text a range is alphabetical
 * ('1600000000' falls inside '15000000'..'29999999'), so a copy written
 * again would quietly take ten-digit UIDs for dates.
 *
 * This scans every package's source, code and SQL strings alike (comments
 * aside), for the range's ends written out, outside the predicate's own
 * files. The UID lint rule catches `15000000 <= uid` in TypeScript; this
 * also catches `BETWEEN 15000000 AND 30000000` inside a query string.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";

const PACKAGES = path.resolve(__dirname, "../../..");

/** Where the range may be written: the predicates, their SQL twins and edge cases. */
const ALLOWED = new Set(
  ["uid-predicates.ts", "uid-sql.ts", "uid-edge-cases.ts"].map((file) =>
    path.join(PACKAGES, "types", "src", file),
  ),
);

/** A date range's ends, as numbers or as text: 15000000, 29999999, 30000000. */
const RANGE_END =
  /(?<![\d.])(?:15_?000_?000|29_?999_?999|30_?000_?000|1\.5e7|3e7)(?![\d])/i;

const SOURCE = /\.(ts|tsx|js|cjs|mjs)$/;
const TEST = /(__tests__|\.spec\.|\.test\.)/;

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...sources(full));
    else if (SOURCE.test(entry) && !TEST.test(full)) found.push(full);
  }
  return found;
}

/** The code with its comments blanked out, line numbers kept. */
const withoutComments = (code: string): string =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

describe("the date rule", () => {
  const files = readdirSync(PACKAGES)
    .map((pkg) => path.join(PACKAGES, pkg, "src"))
    .filter((src) => {
      try {
        return statSync(src).isDirectory();
      } catch {
        return false;
      }
    })
    .flatMap(sources);

  it("finds the packages' sources", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain(
      path.join(PACKAGES, "archivist", "src", "graph", "queries.pg.ts"),
    );
  });

  it("is written out only in the predicate's own files", () => {
    const copies = files
      .filter((file) => !ALLOWED.has(file))
      .flatMap((file) =>
        withoutComments(readFileSync(file, "utf8"))
          .split("\n")
          .flatMap((line, i) =>
            RANGE_END.test(line)
              ? [`${path.relative(PACKAGES, file)}:${i + 1}: ${line.trim()}`]
              : [],
          ),
      );
    expect(copies).toEqual([]);
  });

  it("would be found in a query string", () => {
    const query = "WHERE lh_object_uid BETWEEN 15000000 AND 30000000 -- dates";
    expect(RANGE_END.test(withoutComments(query))).toBe(true);
    expect(RANGE_END.test(withoutComments("const x = '29999999';"))).toBe(true);
    expect(RANGE_END.test(withoutComments("// 15000000 in a comment"))).toBe(
      false,
    );
    expect(RANGE_END.test("0.30000000000000004")).toBe(false);
    expect(RANGE_END.test("1500000000")).toBe(false);
  });
});
