import { WebSocketErrors } from "@relica/websocket-contracts/server";

/**
 * The refusal of an export that asks for a collection outside the caller's
 * scope (#1381). It doesn't say which one, or whether it exists.
 */
export const EXPORT_HIDDEN_COLLECTION_MESSAGE =
  "An export can only read your own collections, and one of those asked for isn't";

/**
 * The collections an export reads (#1381): the caller's whole scope when the
 * request names none, otherwise the ones it names, every one of which must be
 * in the caller's scope. Never an empty list: Prism and Archivist read the
 * scope from it, and the preview count once read an empty list as every fact.
 *
 * @param requested the request's `criteria.collections`, as the client sent it
 * @param visible the session's visible collections (never empty)
 */
export function scopeExportCollections(
  requested: unknown,
  visible: number[],
): number[] {
  if (visible.length === 0) {
    throw WebSocketErrors.forbidden(
      "No visible collections resolved for this session",
    );
  }
  if (requested == null) {
    return [...visible];
  }
  if (!Array.isArray(requested)) {
    throw WebSocketErrors.badRequest("criteria.collections must be a list");
  }
  if (requested.length === 0) {
    return [...visible];
  }

  const asked = requested.map((uid) => Number(uid));
  if (asked.some((uid) => !visible.includes(uid))) {
    throw WebSocketErrors.forbidden(EXPORT_HIDDEN_COLLECTION_MESSAGE);
  }
  return [...new Set(asked)];
}
