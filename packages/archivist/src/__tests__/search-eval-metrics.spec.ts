import {
  Hit,
  ResolvedCase,
  rankOf,
  scoreCase,
  summarize,
  summarizeBy,
} from "../../search-eval/metrics";
import {
  EvalCase,
  caseErrors,
  caseFromFile,
  holdoutIds,
} from "../../search-eval/types";
import { Uid } from "@relica/types";

/** #960: scoring for the search eval set (search-eval/metrics.ts). */
const hits = (...uids: Uid[]): Hit[] =>
  uids.map((uid, i) => ({ uid, name: `e${uid}`, rank: i + 1 }));

const evalCase = (over: Partial<EvalCase> = {}): EvalCase => ({
  id: "c1",
  bucket: "exact",
  split: "tune",
  query: "car",
  expect: [{ uid: "670024", name: "car" }],
  source: { kind: "synthetic" },
  ...over,
});

const resolved = (
  c: EvalCase,
  expect: Uid[],
  acceptable: Uid[] = [],
  forbid: Uid[] = [],
): ResolvedCase => ({ case: c, expect, acceptable, forbid });

describe("search eval metrics", () => {
  it("ranks the first expected entity, 1-based", () => {
    expect(rankOf(hits("5", "7", "9"), ["9", "7"])).toBe(2);
    expect(rankOf(hits("5", "7"), ["1"])).toBeNull();
  });

  it("counts one right answer as a hit, and reports acceptable ones apart", () => {
    const r = scoreCase(
      resolved(evalCase(), ["9"], ["7"]),
      hits("5", "7", "9"),
      "substring",
    );
    expect(r.rank).toBe(3);
    expect(r.rankWithAcceptable).toBe(2);
  });

  it("reports how many senses of a homonym are in the top 10", () => {
    const c = evalCase({ mode: "all" });
    const many = hits(...Array.from({ length: 12 }, (_, i) => String(100 + i)));
    const r = scoreCase(resolved(c, ["101", "111", "999"]), many, "substring");
    expect(r.rank).toBe(2);
    expect(r.senses).toEqual({ found: 1, of: 3 });
  });

  it("reports forbidden entities that came back", () => {
    const c = evalCase({ bucket: "scope-controls", expect: [], forbid: [] });
    const r = scoreCase(
      resolved(c, [], [], ["7", "8"]),
      hits("5", "7"),
      "substring",
    );
    expect(r.leaked).toEqual(["7"]);
    expect(r.expected).toBe(0);
  });

  it("marks a known miss only before the stage it names", () => {
    const c = evalCase({
      expectedToFail: { reason: "paraphrase", until: "embeddings" },
    });
    expect(scoreCase(resolved(c, ["9"]), [], "trigram").expectedToFail).toBe(
      true,
    );
    expect(scoreCase(resolved(c, ["9"]), [], "embeddings").expectedToFail).toBe(
      false,
    );
  });

  it("summarizes hit@k and MRR over the cases with right answers", () => {
    const results = [
      scoreCase(resolved(evalCase({ id: "a" }), ["1"]), hits("1"), "substring"), // rank 1
      scoreCase(
        resolved(evalCase({ id: "b" }), ["4"]),
        hits("1", "2", "3", "4"),
        "substring",
      ), // rank 4
      scoreCase(resolved(evalCase({ id: "c" }), ["9"]), hits("1"), "substring"), // miss
      scoreCase(
        resolved(
          evalCase({ id: "d", bucket: "scope-controls" }),
          [],
          [],
          ["1"],
        ),
        hits("1"),
        "substring",
      ), // leak only, not scored
    ];
    const s = summarize(results);
    expect(s.cases).toBe(4);
    expect(s.scored).toBe(3);
    expect(s.hitAt[1]).toBeCloseTo(1 / 3);
    expect(s.hitAt[5]).toBeCloseTo(2 / 3);
    expect(s.mrr).toBeCloseTo((1 + 1 / 4) / 3);
    expect(s.leaks).toBe(1);
    expect(Object.keys(summarizeBy(results)).sort()).toEqual([
      "exact",
      "scope-controls",
    ]);
  });

  it("counts known misses that now pass", () => {
    const c = evalCase({ expectedToFail: { reason: "r", until: "trigram" } });
    const s = summarize([
      scoreCase(resolved({ ...c, id: "a" }, ["1"]), hits("1"), "substring"),
      scoreCase(resolved({ ...c, id: "b" }, ["9"]), hits("1"), "substring"),
    ]);
    expect(s.xfail).toEqual({ stillFailing: 1, nowPassing: 1 });
  });
});

describe("search eval cases", () => {
  it("accepts a well-formed case", () => {
    expect(caseErrors(evalCase(), "exact")).toEqual([]);
  });

  it("refuses a Relica UID given as a library ref", () => {
    const c = evalCase({ expect: [{ uid: "1000006647", name: "car" }] });
    expect(caseErrors(c).join()).toMatch(/Relica-minted/);
  });

  it("needs a Relica ref to carry its kind and pin", () => {
    const c = evalCase({
      expect: [{ name: "car", kind: "vehicle", pin: "12" }],
    });
    expect(caseErrors(c).join()).toMatch(/pin/);
  });

  it("refuses a filter that search:general would refuse", () => {
    const c = evalCase({ filter: { type: "nope", uid: "1" } as never });
    expect(caseErrors(c).join()).toMatch(/SearchFilterSchema/);
  });

  // Set 1 was frozen with UIDs as JSON numbers, and a frozen set is never
  // edited: its numbers are read as UID text at the one place a file is read.
  it("reads a frozen file's number UIDs as text, once", () => {
    const onFile = {
      ...evalCase(),
      expect: [{ uid: 670024, name: "car" }],
      acceptable: [{ name: "car", kind: "vehicle", pin: 1000006647 }],
      forbid: [{ uid: 1000003760, name: "vase" }],
      valuesOf: { uid: 550003, name: "colour" },
      filter: { type: "constraint", uid: 730044, exclude: [970002] },
    };
    const c = caseFromFile(onFile);
    expect(c.expect).toEqual([{ uid: "670024", name: "car" }]);
    expect(c.acceptable).toEqual([
      { name: "car", kind: "vehicle", pin: "1000006647" },
    ]);
    expect(c.forbid).toEqual([{ uid: "1000003760", name: "vase" }]);
    expect(c.valuesOf).toEqual({ uid: "550003", name: "colour" });
    expect(c.filter).toEqual({
      type: "constraint",
      uid: "730044",
      exclude: ["970002"],
    });
    // the file's own object is left as it was (the manifest hashes the file)
    expect(onFile.expect[0].uid).toBe(670024);
  });

  it("leaves a case already written with text UIDs as it is", () => {
    const c = evalCase({
      expect: [{ uid: "#34E-1", name: "3.4" }],
      valuesOf: { name: "car", kind: "vehicle", pin: "1000006647" },
    });
    expect(caseFromFile(c)).toEqual(c);
    expect(caseErrors(caseFromFile(c))).toEqual([]);
  });

  it("still refuses a file whose uid is no UID", () => {
    for (const uid of [0, -5, 1.5, "007", "car", null]) {
      const c = caseFromFile({ ...evalCase(), expect: [{ uid, name: "x" }] });
      expect(caseErrors(c).join()).toMatch(/a library ref needs a uid/);
    }
  });

  it("refuses a case in the wrong bucket file", () => {
    expect(caseErrors(evalCase(), "typos").join()).toMatch(/typos file/);
  });

  it("holds out 30% of a bucket, the same ids every time", () => {
    const ids = Array.from({ length: 15 }, (_, i) => `typos-${i}`);
    const held = holdoutIds(ids);
    expect(held.size).toBe(5);
    expect([...holdoutIds([...ids].reverse())].sort()).toEqual(
      [...held].sort(),
    );
    expect(holdoutIds(["only"]).size).toBe(0);
  });
});
