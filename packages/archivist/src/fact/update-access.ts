import { isDigitUid, Uid } from "@relica/types";
import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { classifyDeleteAccess, DeleteAccess } from "./delete-access";

/**
 * Fact-update authorization (#1051).
 *
 * Portal describes the caller from the session and the rule is decided here,
 * at the mutation, for every update path. It is the delete rule (#1045)
 * applied to the fact's STORED collection: a user edits facts only in the
 * collections they may write to (their default and the ones they own,
 * #1288); an admin in any collection they can see, and global (NULL) facts.
 * An update that MOVES the fact must also be allowed to write the target
 * collection, so only admins make a fact global.
 *
 * A fact in a collection the caller can't see answers like a missing fact
 * ('unseen'), as delete does; a visible fact the caller may not change is
 * one opaque UPDATE_DENIED_MESSAGE.
 *
 * A `null` scope means an internal caller not acting for a user (method
 * definitions, after the handler's admin check); it is never accepted over
 * the wire.
 */

/** Thrown on any denial. The message names no fact or collection. */
export class UpdateDeniedError extends Error {
  constructor() {
    super(UPDATE_DENIED_MESSAGE);
    this.name = "UpdateDeniedError";
  }
}

type Row = Record<string, unknown>;

const has = (object: Row, key: string) =>
  Object.prototype.hasOwnProperty.call(object, key);

/**
 * Whether `changes` puts the fact in another collection. A change that names
 * the stored collection again (a draft round trip, null for a global fact)
 * is no move. UIDs are text and compare as text; "no collection" is null.
 */
export function movesCollection(before: Row, changes: Row): boolean {
  if (!has(changes, "collection_uid")) return false;
  return (changes.collection_uid ?? null) !== (before.collection_uid ?? null);
}

/** A collection an update may name: none (null) or a digit UID. */
function isCollectionUid(value: unknown): value is Uid | null | undefined {
  return value == null || (typeof value === "string" && isDigitUid(value));
}

/**
 * Classify an update of the stored row `before` by `changes`. The stored
 * collection decides first; a move must also be allowed into the target,
 * and a target that isn't a collection UID is refused.
 */
export function classifyUpdateAccess(
  before: Row,
  changes: Row,
  scope: DeleteScope | null,
): DeleteAccess {
  const stored = classifyDeleteAccess(
    before.collection_uid as Uid | null,
    scope,
  );
  if (stored !== "allowed") return stored;
  if (!movesCollection(before, changes)) return "allowed";
  const target = changes.collection_uid;
  if (!isCollectionUid(target)) return "forbidden";
  return classifyDeleteAccess(target, scope) === "allowed"
    ? "allowed"
    : "forbidden";
}

/** Columns an update never sets from the caller's payload. */
const NEVER_SET = new Set([
  "fact_uid", // the key
  "updated_at", // set by the UPDATE itself
  "collection_name", // follows collection_uid (resolved by the writer)
]);

/**
 * The columns an update writes: the keys of `changes` that are real columns
 * of the stored row (`before` is a `SELECT *` row), so a transport field
 * (userId, clientId) or a crafted key never reaches the SQL; `collection_uid`
 * only when it moves the fact, global stored as NULL like creates.
 */
export function columnsToWrite(before: Row, changes: Row): Row {
  const set: Row = {};
  for (const key of Object.keys(changes)) {
    if (!has(before, key) || NEVER_SET.has(key)) continue;
    if (key === "collection_uid") continue;
    set[key] = changes[key];
  }
  if (movesCollection(before, changes)) {
    set.collection_uid = changes.collection_uid ?? null;
  }
  return set;
}
