import { MAX_TEMP_UID, type Uid, isTempUid, tempUid } from "@relica/types";

/**
 * The writers' temporary UIDs (#31). A temporary UID is the text "1" to
 * "99" (#1263); the writers count with numbers and turn a count into a UID
 * only through `tempUid`, which refuses anything past "99". These helpers
 * are the one place a writer goes between the two.
 */

/** A temporary UID's count: "7" is 7. Anything that isn't one is refused. */
export function tempCounter(uid: Uid): number {
  if (!isTempUid(uid)) {
    throw new RangeError(
      `${JSON.stringify(uid)} isn't a temporary UID ("${tempUid(1)}" to "${MAX_TEMP_UID}")`,
    );
  }
  // eslint-disable-next-line no-restricted-syntax -- uid: checked by isTempUid just above, so "1" to "99" and never a # number
  return Number(uid);
}

/** The temporary UID `n` after `uid`: ("5", 2) is "7"; past "99" throws. */
export const tempAfter = (uid: Uid, n: number): Uid =>
  tempUid(tempCounter(uid) + n);

/** How many temporary UIDs are left after `uid`: "97" leaves 2. */
export const tempsLeftAfter = (uid: Uid): number => {
  const used = tempCounter(uid);
  // eslint-disable-next-line no-restricted-syntax -- uid: two counters (numbers), the highest temp's and this one's
  return MAX_TEMP_UID - used;
};

/**
 * Hands out temporary UIDs one at a time, from the one `offset` after
 * `start` (by default the next one; 0 starts at `start` itself). Past "99"
 * it throws, naming what needed them (`what`, e.g. "The object's aspects
 * and new values"), and only when one is asked for.
 */
export function tempTaker(start: Uid, what: string, offset = 1): () => Uid {
  let next = tempCounter(start) + offset;
  return () => {
    // eslint-disable-next-line no-restricted-syntax -- uid: next is a counter (a number), checked against the counter's bound
    if (next > MAX_TEMP_UID) {
      throw new Error(
        `${what} need temporary UIDs up to ${MAX_TEMP_UID}; there are too many.`,
      );
    }
    return tempUid(next++);
  };
}
