import { MethodAuthor } from "./method-runtime.types";

/**
 * Why a wire method call was refused (#1454): it named no caller. Portal
 * sets `author` (the session's username) and `authorUid` (its person UID, or
 * null) on every method and library call it sends; a payload without them
 * would write its facts as "system", which only in-process callers may do.
 */
export const METHOD_CALLER_REQUIRED_MESSAGE =
  "method calls need the caller's author (Portal sets it)";

/**
 * The caller a wire payload names, or an error (#1454, decision P2): the
 * same rule as `requireCallerScope` for creates, so no wire call falls back
 * to "system". `author` must be a non-empty string and `authorUid` a finite
 * number, null or absent (absent reads as null).
 */
export function callerOf(data: unknown): MethodAuthor {
  const payload = (data ?? {}) as { author?: unknown; authorUid?: unknown };
  const { author, authorUid } = payload;
  if (typeof author !== "string" || author.trim() === "") {
    throw new Error(METHOD_CALLER_REQUIRED_MESSAGE);
  }
  if (authorUid === undefined || authorUid === null) {
    return { username: author, personUid: null };
  }
  const personUid = Number(authorUid);
  if (!Number.isFinite(personUid)) {
    throw new Error(METHOD_CALLER_REQUIRED_MESSAGE);
  }
  return { username: author, personUid };
}
