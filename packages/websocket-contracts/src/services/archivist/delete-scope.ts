import { z } from "zod";

// =====================================================
// DELETE SCOPE (#1045)
// =====================================================

/**
 * The caller's authority for a delete, resolved by Portal from the
 * authenticated session and forwarded to Archivist. Never taken from a
 * client payload.
 *
 * - visibleCollections: what the caller can read (default + public).
 * - writableCollections: where the caller may delete (their own default
 *   collection).
 * - isAdmin: may delete in any VISIBLE collection, and global (0/NULL) facts.
 *   Admins get no visibility bypass: a fact in an unseen collection still
 *   denies.
 */
export const DeleteScopeSchema = z.object({
  visibleCollections: z.array(z.number()),
  writableCollections: z.array(z.number()),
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
