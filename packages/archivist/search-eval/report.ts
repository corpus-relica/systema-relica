/**
 * The search eval report (#960): what a run writes to JSON, the table it
 * prints, and the comparison with an earlier run.
 */
import { CaseResult, Summary } from "./metrics";
import { Uid } from "@relica/types";

export interface Report {
  set: number;
  setHash: string | null;
  adapter: string;
  /** The adapter's stage: which known misses applied. */
  stage: string;
  commit: string;
  date: string;
  split: string;
  /** Fact rows (or hits) asked for per query: a rank beyond it is a miss. */
  window: Uid;
  /** How many collections benson's scope held (never the token). */
  scopeSize: number;
  overall: Summary;
  buckets: Record<string, Summary>;
  cases: CaseResult[];
  drift: string[];
  skipped: { caseId: string; problem: string }[];
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(5);

export function formatTable(report: Report): string {
  const header = [
    "bucket".padEnd(18),
    "cases".padStart(5),
    "hit@1",
    "hit@5",
    "hit@10",
    "  MRR",
    "+acc@10",
    "leaks",
    "errors",
    "xfail still/now",
  ].join("  ");
  const line = (name: string, s: Summary) =>
    [
      name.padEnd(18),
      String(s.cases).padStart(5),
      pct(s.hitAt[1]),
      pct(s.hitAt[5]),
      pct(s.hitAt[10]).padStart(6),
      s.mrr.toFixed(2).padStart(5),
      pct(s.hitAt10WithAcceptable).padStart(7),
      String(s.leaks).padStart(5),
      String(s.errors).padStart(6),
      `${s.xfail.stillFailing}/${s.xfail.nowPassing}`.padStart(15),
    ].join("  ");
  return [
    `set ${report.set} · ${report.adapter} · split ${report.split} · window ${report.window} · ${report.commit} · ${report.date}`,
    header,
    ...Object.keys(report.buckets)
      .sort()
      .map((b) => line(b, report.buckets[b])),
    line("ALL", report.overall),
  ].join("\n");
}

export interface Comparison {
  /** In the top 10 before, not now (known misses left out). */
  regressions: string[];
  /** Not in the top 10 before, in it now. */
  improvements: string[];
}

const inTop10 = (r?: CaseResult) =>
  !!r && !r.error && r.rank !== null && r.rank <= 10;

export function compareReports(before: Report, now: Report): Comparison {
  const earlier = new Map(before.cases.map((r) => [r.id, r]));
  const regressions: string[] = [];
  const improvements: string[] = [];
  for (const r of now.cases) {
    const was = earlier.get(r.id);
    if (!was || r.expected === 0) continue;
    if (inTop10(was) && !inTop10(r) && !r.expectedToFail)
      regressions.push(
        `${r.id}: rank ${was.rank} → ${r.error ?? r.rank ?? "miss"}`,
      );
    if (!inTop10(was) && inTop10(r))
      improvements.push(`${r.id}: ${was.rank ?? "miss"} → rank ${r.rank}`);
  }
  return { regressions, improvements };
}
