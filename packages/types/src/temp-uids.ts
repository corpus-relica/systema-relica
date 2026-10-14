/**
 * Temporary UIDs (#1263): in a batch of facts, a UID from 1 to 99 stands
 * for a new thing, and Archivist gives each one a real UID when it writes
 * the batch. Every other UID (0, 100 and up) names a thing that exists, or
 * nothing. One rule for Archivist, Clarity2, Portal and Viewfinder.
 *
 * Imports nothing: Viewfinder loads this package, and a cycle here blanked
 * it once (#1318).
 */

export const MIN_TEMP_UID = 1;
export const MAX_TEMP_UID = 99;

/** Whether `uid` (a number, or a numeric string as it arrives off the wire) is temporary. */
export const isTempUid = (uid: unknown): boolean => {
  if (typeof uid !== "number" && (typeof uid !== "string" || !uid.trim())) {
    return false;
  }
  const n = Number(uid);
  return Number.isInteger(n) && n >= MIN_TEMP_UID && n <= MAX_TEMP_UID;
};
