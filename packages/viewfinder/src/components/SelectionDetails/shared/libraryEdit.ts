import {
  isLibraryCollection,
  type LibraryEdit,
} from "@relica/websocket-contracts";
import { isUid, type Uid } from "@relica/types";

/**
 * Changing the library on purpose (#1340): the panel's side.
 *
 * Methods can't change the library, so an admin changes a library thing
 * here: rename it, move a kind under another supertype, or reclassify an
 * individual. Archivist decides; these only decide what the panel offers.
 */

/** The edits a panel offers: a kind can move, an individual be reclassified. */
export type LibraryEditKind = LibraryEdit["kind"];

export const editsFor = (nature: "kind" | "individual"): LibraryEditKind[] =>
  nature === "kind" ? ["rename", "move"] : ["rename", "reclassify"];

export const EDIT_LABEL: Record<LibraryEditKind, string> = {
  rename: "Rename…",
  move: "Move under another supertype…",
  reclassify: "Reclassify…",
};

/**
 * Whether the panel offers the library edits: to admins, for a thing whose
 * definitive fact is in a library collection (its UID below 1B). A global
 * definition isn't offered, since the edits can't write global facts yet:
 * `isLibraryCollection(null)` is true (global facts are library), so the
 * null check comes first.
 */
export function offersLibraryEdits(
  isAdmin: boolean,
  definitiveCollectionUid: unknown,
): boolean {
  return (
    isAdmin &&
    isUid(definitiveCollectionUid) &&
    isLibraryCollection(definitiveCollectionUid)
  );
}

/** What the dialog's fields say so far. */
export interface EditDraft {
  kind: LibraryEditKind;
  name: string;
  fromUid: Uid | null;
  toUid: Uid | null;
  definition: string;
}

/** The edit to preview, once the draft names everything it needs. */
export function editOf(uid: Uid, draft: EditDraft): LibraryEdit | null {
  switch (draft.kind) {
    case "rename": {
      const name = draft.name.trim();
      return name ? { kind: "rename", uid, name } : null;
    }
    case "move":
      if (draft.fromUid === null || draft.toUid === null) return null;
      return {
        kind: "move",
        uid,
        fromUid: draft.fromUid,
        toUid: draft.toUid,
        ...(draft.definition.trim()
          ? { definition: draft.definition.trim() }
          : {}),
      };
    default:
      if (draft.fromUid === null || draft.toUid === null) return null;
      return {
        kind: "reclassify",
        uid,
        fromKindUid: draft.fromUid,
        newKindUid: draft.toUid,
      };
  }
}

/** A fact row as one line: "lh rel rh", and where it is. */
export function factLine(row: Record<string, unknown>): string {
  const where = row.collection_name ? ` (in ${row.collection_name})` : "";
  return `${row.lh_object_name} ${row.rel_type_name} ${row.rh_object_name}${where}`;
}
