import type { Uid } from "@relica/types";
import {
  DeleteScope,
  isLibraryCollection,
  libraryReadOnlyMessage,
} from "@relica/websocket-contracts";

/**
 * The library is read-only inside method calls, admins included (#1340).
 *
 * `classifyDeleteAccess` answers "forbidden" (or "unseen") for a library
 * collection when the caller description says `libraryReadOnly`, so every
 * create, delete, update and rename a method reaches refuses it. Where a
 * site denies a row it holds, `libraryDenial` gives the refusal that says
 * why, instead of the opaque denial; the library is public and global facts
 * are readable by everyone, so naming the collection reveals nothing.
 */

/** A method would change the library. Not a denial: Portal answers 422. */
export class LibraryReadOnlyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryReadOnlyError";
  }
}

type StoredRow = {
  collection_uid?: Uid | null;
  collection_name?: unknown;
};

/**
 * The refusal for changing `row` when the library is read-only for this
 * caller and the row is in it, else null (the site's own denial applies).
 * A library collection the caller can't see stays the site's opaque denial.
 */
export function libraryDenial(
  row: StoredRow | null | undefined,
  scope: DeleteScope | null,
  subject: string,
): LibraryReadOnlyError | null {
  if (!row || !scope?.libraryReadOnly) return null;
  if (!isLibraryCollection(row.collection_uid)) return null;
  const uid = row.collection_uid ?? null;
  if (uid !== null && !scope.visibleCollections.includes(uid)) return null;
  const name =
    typeof row.collection_name === "string" && row.collection_name
      ? row.collection_name
      : null;
  return new LibraryReadOnlyError(
    libraryReadOnlyMessage(subject, { uid: row.collection_uid, name }),
  );
}
