/**
 * Entity names for the writers, looked up in the caller's collections (#1103).
 *
 * A UID the caller can't see, or one that doesn't exist, fails the preview
 * with one message that says neither, instead of an "Entity N" placeholder
 * that Archivist later rejects.
 */

import { Uid, isStoredUid } from "@relica/types";

export class UnresolvedEntityError extends Error {
  constructor(readonly uids: Uid[]) {
    super(
      uids.length === 1
        ? `Can't use entity ${uids[0]}: it doesn't exist or isn't visible to you`
        : `Can't use entities ${uids.join(", ")}: they don't exist or aren't visible to you`,
    );
    this.name = "UnresolvedEntityError";
  }
}

interface DefinitiveFactsSource {
  getDefinitiveFactsBatch(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<{ uid: Uid; facts: { lh_object_name?: string }[] }[]>;
}

// Temporary UIDs ("1"–"99", #1263) stand for entities the model itself is
// creating; they have no stored name. Anything that isn't UID text (a
// number, an empty pick) isn't looked up either (#31).
const isStored = (uid: unknown): uid is Uid =>
  typeof uid === "string" && isStoredUid(uid);

/**
 * Names for the stored entities among `uids`, in the caller's collections.
 * Throws when the scope is missing (never looks up with none) and when any
 * UID has no name; an Archivist error propagates.
 */
export async function resolveEntityNames(
  archivist: DefinitiveFactsSource,
  uids: unknown[],
  visibleCollections: Uid[] | undefined,
): Promise<Map<Uid, string>> {
  if (!Array.isArray(visibleCollections) || visibleCollections.length === 0) {
    throw new Error("Name lookup needs the caller's visible collections");
  }

  const lookup = [...new Set(uids.filter(isStored))];
  const names = new Map<Uid, string>();
  if (lookup.length === 0) {
    return names;
  }

  const results = await archivist.getDefinitiveFactsBatch(
    lookup,
    visibleCollections,
  );
  for (const result of Array.isArray(results) ? results : []) {
    const name = result.facts
      ?.map((fact) => fact.lh_object_name?.trim())
      .find((candidate) => candidate);
    if (name) {
      names.set(result.uid, name);
    }
  }

  const unresolved = lookup.filter((uid) => !names.has(uid));
  if (unresolved.length > 0) {
    throw new UnresolvedEntityError(unresolved);
  }
  return names;
}
