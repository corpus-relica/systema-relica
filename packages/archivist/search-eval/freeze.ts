/**
 * Freezing a search eval set (#960): `MANIFEST.json` records a hash of each
 * bucket file's content, and a set whose files no longer match is refused.
 * The hash is over canonical JSON (keys sorted), so reformatting a file
 * doesn't count as a change and editing a case does.
 */
import { createHash } from "crypto";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import {
  Bucket,
  EvalCase,
  caseErrors,
  caseFromFile,
  holdoutIds,
} from "./types";

export const MANIFEST = "MANIFEST.json";

export interface Manifest {
  set: number;
  frozenAt: string;
  /** bucket file name → sha256 of its canonical JSON */
  files: Record<string, string>;
  /** sha256 over the sorted "file:hash" lines */
  setHash: string;
  supersedes?: number;
  note?: string;
}

/** JSON with object keys sorted at every level. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export const hashContent = (json: string) =>
  sha256(canonicalJson(JSON.parse(json)));

export function setHashOf(files: Record<string, string>): string {
  return sha256(
    Object.keys(files)
      .sort()
      .map((f) => `${f}:${files[f]}`)
      .join("\n"),
  );
}

export function bucketFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== MANIFEST)
    .sort();
}

export function hashSet(dir: string): Record<string, string> {
  return Object.fromEntries(
    bucketFiles(dir).map((f) => [
      f,
      hashContent(readFileSync(join(dir, f), "utf8")),
    ]),
  );
}

export function buildManifest(
  dir: string,
  set: number,
  extra: Pick<Manifest, "supersedes" | "note"> = {},
): Manifest {
  const files = hashSet(dir);
  return {
    set,
    frozenAt: new Date().toISOString(),
    files,
    setHash: setHashOf(files),
    ...extra,
  };
}

/** Every way the set's files differ from its manifest; empty when frozen. */
export function manifestMismatches(dir: string, manifest: Manifest): string[] {
  const now = hashSet(dir);
  const problems: string[] = [];
  for (const f of Object.keys(manifest.files))
    if (!(f in now)) problems.push(`${f}: missing`);
    else if (now[f] !== manifest.files[f]) problems.push(`${f}: changed`);
  for (const f of Object.keys(now))
    if (!(f in manifest.files)) problems.push(`${f}: not in the manifest`);
  if (setHashOf(manifest.files) !== manifest.setHash)
    problems.push(`${MANIFEST}: setHash doesn't match its files`);
  return problems;
}

/** The cases of a set, every file and case checked. */
export function loadCases(dir: string): EvalCase[] {
  const cases: EvalCase[] = [];
  const errors: string[] = [];
  for (const f of bucketFiles(dir)) {
    const onFile = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (!Array.isArray(onFile)) {
      errors.push(`${f}: not a list of cases`);
      continue;
    }
    // The one place a set's UIDs are read: numbers on file become UID text.
    const list: EvalCase[] = onFile.map(caseFromFile);
    const bucket = f.replace(/\.json$/, "") as Bucket;
    for (const c of list) errors.push(...caseErrors(c, bucket));
    const held = holdoutIds(list.map((c: EvalCase) => c.id));
    for (const c of list)
      if ((c.split === "holdout") !== held.has(c.id))
        errors.push(
          `${c.id}: split should be ${held.has(c.id) ? "holdout" : "tune"} (holdoutIds)`,
        );
    cases.push(...list);
  }
  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.id)) errors.push(`${c.id}: id used twice`);
    seen.add(c.id);
  }
  if (errors.length)
    throw new Error(`invalid set ${dir}:\n${errors.join("\n")}`);
  return cases;
}
