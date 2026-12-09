/**
 * Scoring for the search eval set (#960): ranks, hit@k and MRR, per case
 * and per bucket. Pure functions over resolved UIDs.
 */
import { Bucket, EvalCase, Stage, beforeStage } from "./types";
import { Uid } from "@relica/types";

export const KS = [1, 5, 10] as const;

/** One entity in an endpoint's answer, best first, one per entity. */
export interface Hit {
  uid: Uid;
  name: string;
  /** The name that matched, when the endpoint says (a synonym, a code …). */
  matchedName?: string;
  /** The relation of the matching name fact (1146, 1981, …), if known. */
  matchedVia?: Uid;
  rank: number;
}

/** A case with its refs resolved to today's UIDs. */
export interface ResolvedCase {
  case: EvalCase;
  expect: Uid[];
  acceptable: Uid[];
  forbid: number[];
}

export interface CaseResult {
  id: string;
  bucket: Bucket;
  split: EvalCase["split"];
  /** How many right answers the case has (0 for a scope control). */
  expected: number;
  /** Rank of the best expected entity; null when none is in the window. */
  rank: number | null;
  /** Same, with the acceptable entities counted too. */
  rankWithAcceptable: number | null;
  /** `mode: all`: how many expected entities are in the top 10. */
  senses?: { found: number; of: number };
  /** Forbidden entities that came back. */
  leaked: number[];
  expectedToFail: boolean;
  error?: string;
}

/** 1-based rank of the first hit among `uids`, or null. */
export function rankOf(hits: Hit[], uids: Uid[]): number | null {
  const wanted = new Set(uids);
  const hit = hits.find((h) => wanted.has(h.uid));
  return hit ? hit.rank : null;
}

export function scoreCase(
  rc: ResolvedCase,
  hits: Hit[],
  stage: Stage,
): CaseResult {
  const c = rc.case;
  const top10 = new Set(hits.filter((h) => h.rank <= 10).map((h) => h.uid));
  const returned = new Set(hits.map((h) => h.uid));
  return {
    id: c.id,
    bucket: c.bucket,
    split: c.split,
    expected: rc.expect.length,
    rank: rc.expect.length ? rankOf(hits, rc.expect) : null,
    rankWithAcceptable: rc.expect.length
      ? rankOf(hits, [...rc.expect, ...rc.acceptable])
      : null,
    ...(c.mode === "all"
      ? {
          senses: {
            found: rc.expect.filter((u) => top10.has(u)).length,
            of: rc.expect.length,
          },
        }
      : {}),
    leaked: rc.forbid.filter((u) => returned.has(u)),
    expectedToFail:
      !!c.expectedToFail && beforeStage(stage, c.expectedToFail.until),
  };
}

export interface Summary {
  cases: number;
  /** Cases that score ranks (scope controls only check leaks). */
  scored: number;
  hitAt: Record<(typeof KS)[number], number>;
  mrr: number;
  /** hit@10 with acceptable answers counted. */
  hitAt10WithAcceptable: number;
  leaks: number;
  errors: number;
  xfail: { stillFailing: number; nowPassing: number };
}

const ratio = (n: number, d: number) => (d ? n / d : 0);

export function summarize(results: CaseResult[]): Summary {
  const scored = results.filter((r) => !r.error && r.expected > 0);
  const within = (r: CaseResult, k: number) => r.rank !== null && r.rank <= k;
  const xfail = results.filter((r) => r.expectedToFail && !r.error);
  return {
    cases: results.length,
    scored: scored.length,
    hitAt: Object.fromEntries(
      KS.map((k) => [
        k,
        ratio(scored.filter((r) => within(r, k)).length, scored.length),
      ]),
    ) as Summary["hitAt"],
    mrr: ratio(
      scored.reduce((sum, r) => sum + (r.rank ? 1 / r.rank : 0), 0),
      scored.length,
    ),
    hitAt10WithAcceptable: ratio(
      scored.filter(
        (r) => r.rankWithAcceptable !== null && r.rankWithAcceptable <= 10,
      ).length,
      scored.length,
    ),
    leaks: results.filter((r) => r.leaked.length).length,
    errors: results.filter((r) => r.error).length,
    xfail: {
      stillFailing: xfail.filter((r) => !within(r, 10)).length,
      nowPassing: xfail.filter((r) => within(r, 10)).length,
    },
  };
}

export function summarizeBy(results: CaseResult[]): Record<string, Summary> {
  const buckets = [...new Set(results.map((r) => r.bucket))];
  return Object.fromEntries(
    buckets.map((b) => [b, summarize(results.filter((r) => r.bucket === b))]),
  );
}
