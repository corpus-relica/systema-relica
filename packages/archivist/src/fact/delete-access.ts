import type { Uid } from "@relica/types";
import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
  DeleteScopeSchema,
  isLibraryCollection,
} from "@relica/websocket-contracts";

/**
 * Delete authorization (#1045).
 *
 * The caller's scope arrives from Portal (session-derived, never from the
 * client). Enforcement runs here, at the mutation, so the enumeration of what
 * a delete would touch can stay unscoped and internal (#898: validate
 * globally, deny opaquely).
 *
 * A `null` scope means an internal caller that is not acting for a user
 * (e.g. method-definition removal); it is never accepted over the wire.
 */

export type DeleteAccess = "allowed" | "unseen" | "forbidden";

/** Thrown on any denial. The message names no fact, count or collection. */
export class DeleteDeniedError extends Error {
  constructor() {
    super(DELETE_DENIED_MESSAGE);
    this.name = "DeleteDeniedError";
  }
}

/**
 * Classify one fact's STORED collection against the caller's scope.
 *
 * - global (NULL): admins only
 * - not visible: 'unseen' (admins get no visibility bypass)
 * - visible: admins, or the caller's writable collections
 * - the library (a collection below 1B, or global) when the caller is a
 *   method call (`libraryReadOnly`, #1340): 'forbidden' for everyone, admins
 *   included ('unseen' still wins); `libraryDenial` says why
 */
export function classifyDeleteAccess(
  collectionUid: Uid | null | undefined,
  scope: DeleteScope | null,
): DeleteAccess {
  if (scope === null) return "allowed";

  // A UID is text; a fact with no collection (NULL) is global.
  const collection = collectionUid ?? null;
  if (scope.libraryReadOnly && isLibraryCollection(collection)) {
    return collection !== null && !scope.visibleCollections.includes(collection)
      ? "unseen"
      : "forbidden";
  }
  if (collection === null) return scope.isAdmin ? "allowed" : "forbidden";

  if (!scope.visibleCollections.includes(collection)) return "unseen";
  if (scope.isAdmin || scope.writableCollections.includes(collection)) {
    return "allowed";
  }
  return "forbidden";
}

/**
 * Read the scope off a WebSocket payload. Every wire delete must carry one;
 * a missing or malformed scope is rejected rather than treated as unscoped.
 */
export function requireDeleteScope(payload: any): DeleteScope {
  const parsed = DeleteScopeSchema.safeParse(payload?.deleteScope);
  if (!parsed.success) {
    throw new Error("deleteScope is required for deletes");
  }
  return parsed.data;
}

/**
 * Read the caller description off a collection-update (#1072) or entity
 * rename (#1074) payload. It has the DeleteScope shape; a missing or
 * malformed one is rejected.
 */
export function requireCallerScope(payload: any): DeleteScope {
  const parsed = DeleteScopeSchema.safeParse(payload?.callerScope);
  if (!parsed.success) {
    throw new Error("callerScope is required");
  }
  return parsed.data;
}
