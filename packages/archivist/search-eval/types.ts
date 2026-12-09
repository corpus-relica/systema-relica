/**
 * The search eval set's case format (#960). One JSON file per bucket under
 * `sets/<n>/`, each an array of cases; see README.md.
 */
import { createHash } from "crypto";
import { SearchFilter, SearchFilterSchema } from "@relica/websocket-contracts";
import { isMintedEntityUid, isUid, Uid } from "@relica/types";

export const BUCKETS = [
  "exact",
  "typos",
  "prefixes",
  "synonyms",
  "relation-readings",
  "abbrev-codes",
  "translations",
  "paraphrases",
  "definition-only",
  "homonyms",
  "noise",
  "values",
  "own",
  "scope-controls",
  "agent",
] as const;
export type Bucket = (typeof BUCKETS)[number];

/**
 * The search arc's stages, in order: what an adapter can do. A case that
 * can't pass before a stage says so with `expectedToFail.until`, so a frozen
 * set stays right as adapters are added: substring = today's search:general,
 * trigram = #959 (typos, the whole 1980 naming family), embeddings = #954
 * (meaning, definitions), rerank = #955 (graph signals).
 */
export const STAGES = ["substring", "trigram", "embeddings", "rerank"] as const;
export type Stage = (typeof STAGES)[number];

/** Whether a case expected to fail until `until` still is at `stage`. */
export const beforeStage = (stage: Stage, until: Stage) =>
  STAGES.indexOf(stage) < STAGES.indexOf(until);

/** A library entity, by its stable UID; `name` catches drift. */
export interface LibraryRef {
  uid: Uid;
  name: string;
}

/**
 * A Relica-minted entity, whose UID changes on a reseed: found by its name
 * and the kind it is classified (1225), specialised (1146) or qualified
 * (1726) under. `pin` is
 * its dev UID when the set was frozen.
 */
export interface RelicaRef {
  name: string;
  kind: string;
  pin: Uid;
}

export type Ref = LibraryRef | RelicaRef;

export const isRelicaRef = (ref: Ref): ref is RelicaRef => "kind" in ref;

export interface EvalCase {
  id: string;
  bucket: Bucket;
  /** 30% of each bucket is `holdout` (holdoutIds): never looked at while tuning. */
  split: "tune" | "holdout";
  query: string;
  /** Passed to the endpoint as is (`search:general`'s typed filter). */
  filter?: SearchFilter;
  /** Search only this kind's values (the operator's `valuesOf` decision). */
  valuesOf?: Ref;
  /** The right answers. One of them in the window is a hit. */
  expect: Ref[];
  /** `all`: also report how many of `expect` showed up (homonyms). */
  mode?: "any" | "all";
  /** Also counts, reported apart from `expect`. */
  acceptable?: Ref[];
  /** Must never be returned (another user's private entities). */
  forbid?: Ref[];
  /** A known miss before stage `until`; reported, never a failure. */
  expectedToFail?: { reason: string; until: Stage };
  source: { kind: "synthetic" | "agent-intent" | "agent"; where?: string };
  note?: string;
}

/**
 * The hold-out of one bucket: its ids ranked by sha256, the first 30%
 * (rounded). Deterministic, and even in a small bucket.
 */
export function holdoutIds(ids: string[]): Set<string> {
  const hash = (id: string) => createHash("sha256").update(id).digest("hex");
  const ranked = [...ids].sort((a, b) => (hash(a) < hash(b) ? -1 : 1));
  return new Set(ranked.slice(0, Math.round(ids.length * 0.3)));
}

function refErrors(ref: unknown, where: string): string[] {
  if (!ref || typeof ref !== "object") return [`${where}: not an object`];
  const r = ref as Record<string, unknown>;
  if (typeof r.name !== "string" || r.name === "")
    return [`${where}: needs a name`];
  if ("kind" in r) {
    const errors: string[] = [];
    if (typeof r.kind !== "string" || r.kind === "")
      errors.push(`${where}: a Relica ref needs its kind's name`);
    // A pin is a UID Relica's entity sequence handed out
    if (!isMintedEntityUid(r.pin as Uid))
      errors.push(`${where}: a Relica ref needs its dev UID as pin`);
    return errors;
  }
  if (!isUid(r.uid)) return [`${where}: a library ref needs a uid`];
  if (isMintedEntityUid(r.uid))
    return [`${where}: ${r.uid} is Relica-minted; use {name, kind, pin}`];
  return [];
}

/**
 * A case as its file holds it, read into the case the runner works with.
 * This is the ONE place a set's UIDs are read (#30): set 1 was frozen with
 * UIDs as JSON numbers (670024), and a frozen set is never edited, so a UID
 * written as a number is read here as its digits ("670024"); a later set may
 * write text. Everything after this compares text with text, as the search
 * endpoints answer it. Anything that isn't a UID is left as it is, for
 * `caseErrors` to report. The manifest hashes the files, not these cases.
 */
export function caseFromFile(raw: unknown): EvalCase {
  if (!raw || typeof raw !== "object") return raw as EvalCase;
  const uidOf = (value: unknown) =>
    typeof value === "number" && Number.isSafeInteger(value)
      ? String(value)
      : value;
  const refOf = (ref: unknown) => {
    if (!ref || typeof ref !== "object") return ref;
    const r = { ...(ref as Record<string, unknown>) };
    if ("uid" in r) r.uid = uidOf(r.uid);
    if ("pin" in r) r.pin = uidOf(r.pin);
    return r;
  };
  const refsOf = (refs: unknown) =>
    Array.isArray(refs) ? refs.map(refOf) : refs;
  const c = { ...(raw as Record<string, unknown>) };
  for (const field of ["expect", "acceptable", "forbid"])
    if (field in c) c[field] = refsOf(c[field]);
  if ("valuesOf" in c) c.valuesOf = refOf(c.valuesOf);
  if (c.filter && typeof c.filter === "object") {
    const filter = { ...(c.filter as Record<string, unknown>) };
    if ("uid" in filter) filter.uid = uidOf(filter.uid);
    if (Array.isArray(filter.exclude))
      filter.exclude = filter.exclude.map(uidOf);
    c.filter = filter;
  }
  return c as unknown as EvalCase;
}

/** Every problem with a case; empty when it is valid. */
export function caseErrors(c: EvalCase, bucket?: Bucket): string[] {
  const id = c?.id || "(no id)";
  const errors: string[] = [];
  if (typeof c?.id !== "string" || c.id === "")
    errors.push("a case needs an id");
  if (!BUCKETS.includes(c?.bucket)) errors.push(`${id}: unknown bucket`);
  if (bucket && c?.bucket !== bucket)
    errors.push(`${id}: bucket ${c?.bucket} in the ${bucket} file`);
  if (c?.split !== "tune" && c?.split !== "holdout")
    errors.push(`${id}: split must be tune or holdout`);
  if (typeof c?.query !== "string" || c.query.trim() === "")
    errors.push(`${id}: needs a query`);
  if (c?.filter && !SearchFilterSchema.safeParse(c.filter).success)
    errors.push(`${id}: filter doesn't match SearchFilterSchema`);
  if (c?.filter && c?.valuesOf)
    errors.push(`${id}: filter and valuesOf exclude each other`);
  if (c?.valuesOf) errors.push(...refErrors(c.valuesOf, `${id} valuesOf`));
  if (!Array.isArray(c?.expect)) errors.push(`${id}: expect must be a list`);
  else if (c.expect.length === 0 && !c.forbid?.length)
    errors.push(`${id}: needs something to expect or forbid`);
  for (const [field, refs] of [
    ["expect", c?.expect],
    ["acceptable", c?.acceptable],
    ["forbid", c?.forbid],
  ] as const)
    (refs ?? []).forEach((r, i) =>
      errors.push(...refErrors(r, `${id} ${field}[${i}]`)),
    );
  if (c?.mode && c.mode !== "any" && c.mode !== "all")
    errors.push(`${id}: mode must be any or all`);
  const kinds = ["synthetic", "agent-intent", "agent"];
  if (!c?.source || !kinds.includes(c.source.kind))
    errors.push(`${id}: source.kind must be one of ${kinds.join(", ")}`);
  if (
    c?.expectedToFail &&
    (typeof c.expectedToFail.reason !== "string" ||
      !STAGES.includes(c.expectedToFail.until))
  )
    errors.push(
      `${id}: expectedToFail needs a reason and a stage (${STAGES.join(", ")})`,
    );
  return errors;
}
