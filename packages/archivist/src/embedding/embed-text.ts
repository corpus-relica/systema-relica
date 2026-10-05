import { createHash } from "crypto";

/** Longest text embedded (the #961 bake-off's cap; NOUS cuts at 8,000). */
export const EMBED_TEXT_MAX = 2000;

/** At most this many other names go into a text. */
export const EMBED_OTHER_NAMES_MAX = 8;

/**
 * What a thing's embed text is made of, as `embedTextPartsQuery` reads it from
 * the facts its text may use (public and global collections, or the thing's
 * own collections when it has no public defining fact).
 */
export interface EmbedTextParts {
  /** The name on its lowest-UID defining fact (1146, 1225 or 1726). */
  name: string | null;
  /** Its names from the 1980 family (synonyms, codes, symbols …), lowest fact UID first. */
  names: string[];
  /** A filled `full_definition`: 1146 before 1225 before 1726, then lowest fact UID. */
  definition: string | null;
  /** The other side of each defining fact (supertype, kind, a value's kind), lowest fact UID first. */
  parents: string[];
}

/**
 * The text a thing is embedded from (#963), as the #961 bake-off scored it:
 * `name (other names): full definition`, or `name (other names): is a
 * <parents>` when there is no definition, e.g. "automobile (motorcar): is a
 * car intended to transport passengers". A full definition already names the
 * supertype ("is a car …"), so it isn't added again. Deterministic: the same
 * parts always give the same text, so its hash says when to re-embed.
 * Empty when the thing has no name at all: such a thing is not embedded.
 */
export function composeEmbedText(parts: EmbedTextParts): string {
  const name = (parts.name ?? "").trim();
  const others = distinct(parts.names, [name]).slice(0, EMBED_OTHER_NAMES_MAX);
  const head = name || others.shift() || "";
  if (!head) return "";

  let text = head;
  if (others.length) text += ` (${others.join(", ")})`;
  const definition = (parts.definition ?? "").trim();
  const parents = distinct(parts.parents, []);
  if (definition) text += `: ${definition}`;
  else if (parents.length) text += `: is a ${parents.join(", ")}`;
  return text.slice(0, EMBED_TEXT_MAX);
}

/** The hash stored with a row: sha256 of its text, hex. */
export function hashEmbedText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Trimmed, non-empty, first occurrence kept, case-insensitively, minus `without`. */
function distinct(values: string[], without: string[]): string[] {
  const seen = new Set(without.filter(Boolean).map((v) => v.toLowerCase()));
  const kept: string[] = [];
  for (const raw of values ?? []) {
    const value = (raw ?? "").trim();
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    kept.push(value);
  }
  return kept;
}
