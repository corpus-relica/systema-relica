import { z } from "zod";
import { isLibraryCollection, isUid, uidSchema, type Uid } from "@relica/types";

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
 * - libraryReadOnly: the library (see `isLibraryCollection`) may not be
 *   changed, admins included (#1340). Archivist sets it for every method
 *   call, which is what apps and agents use, so a library change is never a
 *   side effect of an everyday call; admins change the library on purpose
 *   with the library actions.
 */
export const DeleteScopeSchema = z.object({
  visibleCollections: z.array(uidSchema),
  writableCollections: z.array(uidSchema),
  defaultCollectionId: uidSchema.nullable().optional(),
  isAdmin: z.boolean(),
  libraryReadOnly: z.boolean().optional(),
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
 * Whether a fact stored in `collectionUid` is part of the library (#1340):
 * one of the collections setup loads from Gellish (Gellish's own UIDs,
 * fewer than ten digits), or none (a global fact). Every collection Relica
 * makes gets a UID from "1000000000" up. Since #27 the rule is a shape test
 * in `@relica/types` (`isLibraryCollection`, SQL twin
 * `isLibraryCollectionSql`), re-exported here for the callers that always
 * found it in this module.
 */
export { isLibraryCollection };

/**
 * The refusal when a method would change the library (#1340). `subject`
 * says what (a fact, a thing's name or definition); the collection is named
 * because every library collection is public and global facts are readable
 * by everyone, so nothing hidden is revealed.
 */
export function libraryReadOnlyMessage(
  subject: string,
  collection: { uid: Uid | null | undefined; name?: string | null },
): string {
  const where = isUid(collection.uid)
    ? `the library collection ${collection.name ? `"${collection.name}"` : collection.uid}`
    : "the library (a global fact)";
  return `${subject} is in ${where}: methods can't change the library. An admin changes it with the library actions.`;
}

/**
 * A denial that names the visible collection in the way (#1340), for a
 * rename the caller may not make. It starts with UPDATE_DENIED_MESSAGE, so
 * `isDenialMessage` (and Portal's 403) still recognise it.
 */
export function namedUpdateDeniedMessage(
  subject: string,
  collectionName: string,
): string {
  return `${UPDATE_DENIED_MESSAGE}: ${subject} is defined in "${collectionName}", which you can't change.`;
}

/**
 * The refusal of a fact that names a thing the caller can't see. It repeats
 * only the UID that was sent, and is the same whether the thing is hidden, has
 * no definition or doesn't exist. Not a denial (`isDenialMessage`): Portal
 * answers it as 422.
 */
export function unavailableMessage(uid: string): string {
  return `${uid} is unavailable`;
}

/** Whether `message` is `unavailableMessage` of some UID. */
export function isUnavailableMessage(message: unknown): boolean {
  return (
    typeof message === "string" && /^(\d+|#\S+) is unavailable$/.test(message)
  );
}

const DEFINITION_REFUSED = "Definition refused: ";

/**
 * The refusal of an admin's fact that would define an entity against the rules
 * for public entities: `reason` says which rule and names only what the admin
 * sees. Not a denial (`isDenialMessage`): Portal answers it as 422. Anyone else
 * is answered with a denial.
 */
export function definitionRefusedMessage(reason: string): string {
  return `${DEFINITION_REFUSED}${reason}`;
}

/** Whether `message` is a `definitionRefusedMessage`. */
export function isDefinitionRefusedMessage(message: unknown): boolean {
  return typeof message === "string" && message.startsWith(DEFINITION_REFUSED);
}

/**
 * Whether `message` is one of Archivist's denials: the opaque ones, the
 * admin refusal, or an update denial naming a visible collection.
 */
export function isDenialMessage(message: unknown): boolean {
  if (typeof message !== "string") return false;
  return (
    message === DELETE_DENIED_MESSAGE ||
    message === UPDATE_DENIED_MESSAGE ||
    message === CREATE_DENIED_MESSAGE ||
    message === ADMIN_REQUIRED_MESSAGE ||
    message.startsWith(`${UPDATE_DENIED_MESSAGE}: `)
  );
}

/**
 * Whether `collectionUid` is the caller's own default (#1288). Without a
 * `defaultCollectionId`, every writable collection counts as the default.
 */
export function isCallerDefault(
  scope: DeleteScope,
  collectionUid: Uid,
): boolean {
  if (scope.defaultCollectionId === undefined) {
    return scope.writableCollections.includes(collectionUid);
  }
  return (
    scope.defaultCollectionId != null &&
    scope.defaultCollectionId === collectionUid
  );
}
