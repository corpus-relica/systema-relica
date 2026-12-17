import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildManifest,
  canonicalJson,
  hashContent,
  loadCases,
  manifestMismatches,
} from "../../search-eval/freeze";

/** #960: freezing a search eval set (search-eval/freeze.ts). */
const aCase = (id: string, query = "car") => ({
  id,
  bucket: "exact",
  split: "tune",
  query,
  expect: [{ uid: "670024", name: "car" }],
  source: { kind: "synthetic" },
});

describe("search eval freezing", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "search-eval-"));
    writeFileSync(join(dir, "exact.json"), JSON.stringify([aCase("a")]));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("sorts keys, so the hash ignores formatting and key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(
      '{"a":[{"c":3,"d":2}],"b":1}',
    );
    expect(hashContent('{"a":1,"b":2}')).toBe(
      hashContent('{\n "b": 2, "a": 1}'),
    );
  });

  it("a fresh manifest matches its set", () => {
    expect(manifestMismatches(dir, buildManifest(dir, 1))).toEqual([]);
  });

  it("catches an edited, added or removed file", () => {
    const manifest = buildManifest(dir, 1);
    writeFileSync(join(dir, "exact.json"), JSON.stringify([aCase("a", "cat")]));
    writeFileSync(join(dir, "typos.json"), "[]");
    expect(manifestMismatches(dir, manifest)).toEqual([
      "exact.json: changed",
      "typos.json: not in the manifest",
    ]);
    rmSync(join(dir, "exact.json"));
    expect(manifestMismatches(dir, manifest)).toContain("exact.json: missing");
  });

  it("catches a manifest whose setHash was not updated", () => {
    const manifest = buildManifest(dir, 1);
    manifest.files["exact.json"] = "x";
    expect(manifestMismatches(dir, manifest)).toContain(
      "MANIFEST.json: setHash doesn't match its files",
    );
  });

  it("refuses a hold-out that does not follow holdoutIds", () => {
    const cases = ["a", "b", "c", "d"].map((id) => aCase(id));
    writeFileSync(join(dir, "exact.json"), JSON.stringify(cases));
    expect(() => loadCases(dir)).toThrow(/split should be holdout/);
  });

  it("loads valid cases and refuses a duplicate id", () => {
    expect(loadCases(dir).map((c) => c.id)).toEqual(["a"]);
    writeFileSync(
      join(dir, "exact.json"),
      JSON.stringify([aCase("a"), aCase("a")]),
    );
    expect(() => loadCases(dir)).toThrow(/a: id used twice/);
  });
});
