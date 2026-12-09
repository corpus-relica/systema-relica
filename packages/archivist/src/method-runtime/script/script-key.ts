import { createHash } from "crypto";
import type { MethodScriptStep } from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

/**
 * The key of a method script's run (#1276): what a reviewer saw in the dry
 * run, so a commit writes only that. Like a modelling session's preview key
 * (ADR-028), it is a hash: of the script, the collection it writes into, the
 * facts it makes and the facts it deletes.
 *
 * Every run mints new UIDs (a dry run's are burned, #926), so the facts are
 * compared with the run's own UIDs replaced by their order of appearance:
 * each entity UID minted in the run becomes `new#1`, `new#2`…, each fact UID
 * it made `fact#1`…, wherever they appear. Everything else must match: a
 * point someone else interned since the dry run, a thing renamed (the facts
 * carry its name), or a method edited since all change the key.
 */

/** Columns that record when a row was written, never what it says. */
const WHEN_WRITTEN = new Set([
  "fact_uid",
  "created_at",
  "updated_at",
  "effective_from",
  "latest_update",
]);

/** The columns that hold an entity or a fact UID. */
const UID_COLUMNS = new Set([
  "language_uid",
  "lh_context_uid",
  "lh_object_uid",
  "lh_role_uid",
  "rel_type_uid",
  "rh_object_uid",
  "rh_role_uid",
  "uom_uid",
  "successor_uid",
  "collection_uid",
  "validity_context_uid",
  // Gellish columns 13 and 6 (#1453): people's entity UIDs
  "creator_uid",
  "author_uid",
]);

export interface ScriptKeyInput {
  steps: MethodScriptStep[];
  collectionUid?: Uid | null;
  /** The net created rows. */
  created: Record<string, unknown>[];
  /** Facts that existed before the run and that it deletes. */
  deletedFactUids: Uid[];
  /** Entity UIDs minted during the run. */
  mintedEntityUids: Iterable<Uid>;
  /** Every fact UID the run made, kept or later deleted. */
  createdFactUids: Iterable<Uid>;
}

/** JSON with object keys sorted, so equal values give equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The created rows with the run's own UIDs replaced by their order. */
export function normalisedRows(
  created: Record<string, unknown>[],
  mintedEntityUids: Iterable<Uid>,
  createdFactUids: Iterable<Uid>,
): Record<string, unknown>[] {
  const minted = new Set([...mintedEntityUids].map(Number));
  const made = new Set([...createdFactUids].map(Number));
  const names = new Map<Uid, string>();
  let entities = 0;
  let facts = 0;
  const nameOf = (uid: Uid): string | number => {
    const known = names.get(uid);
    if (known) return known;
    let name: string | undefined;
    if (minted.has(uid)) name = `new#${++entities}`;
    else if (made.has(uid)) name = `fact#${++facts}`;
    if (!name) return uid;
    names.set(uid, name);
    return name;
  };

  return [...created]
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))
    .map((row) => {
      const out: Record<string, unknown> = {};
      for (const column of Object.keys(row).sort()) {
        if (WHEN_WRITTEN.has(column)) continue;
        const value = row[column];
        out[column] =
          UID_COLUMNS.has(column) && value !== null && value !== undefined
            ? nameOf(value)
            : value;
      }
      return out;
    });
}

export function scriptKey(input: ScriptKeyInput): string {
  const text = canonicalJson({
    steps: input.steps,
    collectionUid: input.collectionUid ?? null,
    created: normalisedRows(
      input.created,
      input.mintedEntityUids,
      input.createdFactUids,
    ),
    deleted: [...input.deletedFactUids].map(Number).sort((a, b) => a - b),
  });
  return createHash("sha256").update(text).digest("hex");
}
