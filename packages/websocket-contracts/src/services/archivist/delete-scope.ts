import { z } from "zod";

// =====================================================
// DELETE SCOPE (#1045)
// =====================================================

/**
 * The caller's authority, resolved by Portal from the authenticated session
 * and forwarded to Archivist (#1045). Never taken from a client payload.
 *
 * - visibleCollections: what the caller can read (default + owned + public).
 * - writableCollections: where the caller may write and delete: their own
 *   default plus the collections they own (#1288).
 * - defaultCollectionId: the caller's default collection, which collection
 *   rules treat specially (nobody deletes their own default). When absent,
 *   every writable collection is treated as the default, which refuses more,
 *   never less: describers from before #1288 meant exactly that.
 * - isAdmin: may delete in any VISIBLE collection, and global (0/NULL) facts.
 *   Admins get no visibility bypass: a fact in an unseen collection still
 *   denies.
 */
export const DeleteScopeSchema = z.object({
  visibleCollections: z.array(z.number()),
  writableCollections: z.array(z.number()),
  defaultCollectionId: z.number().nullable().optional(),
  isAdmin: z.boolean(),
});

export type DeleteScope = z.infer<typeof DeleteScopeSchema>;

/**
 * The single message for every delete denial (#898 opaque-deny): it names no
 * fact, count or collection, so an unseen fact and an unwritable one look the
 * same. Portal matches on it to answer 403 instead of 500.
 */
export const DELETE_DENIED_MESSAGE =
  "Delete denied: your privileges do not permit this deletion";

/**
 * The single message for every collection-update denial (#1072), opaque in
 * the same way as DELETE_DENIED_MESSAGE. Portal matches on it to answer 403.
 */
export const UPDATE_DENIED_MESSAGE =
  "Update denied: your privileges do not permit this change";

/**
 * The single message for every fact-create denial (#1102): a collection the
 * caller may not write to and one they cannot see answer alike. The same
 * caller description decides creates as deletes: a user writes only to their
 * own default collection; an admin to any collection they can see, and
 * global. Portal matches on it to answer 403.
 */
export const CREATE_DENIED_MESSAGE =
  "Write denied: your privileges do not permit adding facts to this collection";

/**
 * The refusal for defining, updating or removing a method when the caller is
 * not an admin (#1326). Method definitions are global (the registry ignores
 * collections), so only admins may write them. Portal checks the session and
 * Archivist checks the caller description; Portal matches on it to answer 403.
 * Portal also answers it to a non-admin's cache rebuild (#1381).
 */
export const ADMIN_REQUIRED_MESSAGE = "Admin access required";

/**
 * Whether `collectionUid` is the caller's own default (#1288). Without a
 * `defaultCollectionId`, every writable collection counts as the default.
 */
export function isCallerDefault(
  scope: DeleteScope,
  collectionUid: number,
): boolean {
  if (scope.defaultCollectionId === undefined) {
    return scope.writableCollections.includes(collectionUid);
  }
  return (
    scope.defaultCollectionId != null &&
    Number(scope.defaultCollectionId) === collectionUid
  );
}
