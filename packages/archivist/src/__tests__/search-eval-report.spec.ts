import { CaseResult, summarize, summarizeBy } from "../../search-eval/metrics";
import { Report, compareReports, formatTable } from "../../search-eval/report";

/** #960: the search eval report (search-eval/report.ts). */
const result = (id: string, rank: number | null, over = {}): CaseResult => ({
  id,
  bucket: "exact",
  split: "tune",
  expected: 1,
  rank,
  rankWithAcceptable: rank,
  leaked: [],
  expectedToFail: false,
  ...over,
});

const report = (cases: CaseResult[]): Report => ({
  set: 1,
  setHash: "h",
  adapter: "portal-rest",
  stage: "substring",
  commit: "abc1234",
  date: "2026-10-02T00:00:00.000Z",
  split: "tune",
  window: "100",
  scopeSize: 57,
  overall: summarize(cases),
  buckets: summarizeBy(cases),
  cases,
  drift: [],
  skipped: [],
});

describe("search eval report", () => {
  it("lists cases that left the top 10, and ones that entered it", () => {
    const before = report([
      result("a", 3),
      result("b", 40),
      result("c", 2),
      result("d", 1),
    ]);
    const now = report([
      result("a", 12),
      result("b", 4),
      result("c", null, { error: "Portal answered HTTP 500" }),
      result("d", 1),
    ]);
    expect(compareReports(before, now)).toEqual({
      regressions: ["a: rank 3 → 12", "c: rank 2 → Portal answered HTTP 500"],
      improvements: ["b: 40 → rank 4"],
    });
  });

  it("does not count a known miss as a regression", () => {
    const before = report([result("a", 3)]);
    const now = report([result("a", null, { expectedToFail: true })]);
    expect(compareReports(before, now).regressions).toEqual([]);
  });

  it("prints one line per bucket and one for everything", () => {
    const table = formatTable(
      report([result("a", 1), result("b", null, { bucket: "typos" })]),
    );
    const lines = table.split("\n");
    expect(lines[0]).toMatch(/set 1 · portal-rest · split tune · window 100/);
    expect(lines.map((l) => l.split(/\s+/)[0])).toEqual([
      "set",
      "bucket",
      "exact",
      "typos",
      "ALL",
    ]);
    expect(lines[4]).toMatch(/ALL\s+2\s+50%/);
  });
});
