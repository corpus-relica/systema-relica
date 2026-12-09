/**
 * Temporary UIDs (#1263): in a batch of facts, a UID from "1" to "99"
 * stands for a new thing, and Archivist gives each one a real UID when it
 * writes the batch. Every other UID names a thing that exists, or nothing.
 * One rule for Archivist, Clarity2, Portal and Viewfinder.
 *
 * Since #27 the rule is a shape test on the text: "5" is temporary, while
 * "#5" (the number 5, a Gellish 2020 UID), "05", " 5" and the number 5
 * aren't. A UID is text (#26), so a caller still holding a number gets a
 * compile error, and a number at run time answers false.
 *
 * Imports nothing: Viewfinder loads this package, and a cycle here blanked
 * it once (#1318).
 */

/** Counters that hand out temporary UIDs run from MIN_TEMP_UID to MAX_TEMP_UID. */
export const MIN_TEMP_UID = 1;
export const MAX_TEMP_UID = 99;

/** The shape of a temporary UID: "1" to "99", no leading zero. */
export const TEMP_UID = /^[1-9][0-9]?$/;

/** Whether `uid` is a temporary UID, "1" to "99". */
export const isTempUid = (uid: string | null | undefined): boolean =>
  typeof uid === "string" && TEMP_UID.test(uid);

/**
 * The temporary UID for counter value `n` (1 to 99). Counters stay numbers;
 * only what goes into a fact is text. Throws outside the range, since a
 * 100th new thing in one batch would quietly name an existing one.
 */
export const tempUid = (n: number): string => {
  // eslint-disable-next-line no-restricted-syntax -- uid: n is a counter (a number), checked against the counter's bounds
  if (!Number.isInteger(n) || n < MIN_TEMP_UID || n > MAX_TEMP_UID) {
    throw new RangeError(
      `A temporary UID runs from ${MIN_TEMP_UID} to ${MAX_TEMP_UID}, not ${n}`,
    );
  }
  return String(n);
};

/**
 * Modelling-session drafts (#31): a thing a session is still defining has an
 * id of its own, "-1", "-2", … from the session's counter, until commit gives
 * it a temporary UID and Archivist a real one. Negative text marks "not a
 * real UID yet", as the seed loader's negative temps do (#939). It isn't a
 * UID: `uidSchema` and `isUid` refuse it, so a draft can never reach a fact.
 * Test it with `isDraftId`, never by its sign.
 */
export const DRAFT_ID = /^-[1-9][0-9]*$/;

/** Whether `id` is a modelling-session draft's id: "-1", "-2", … */
export const isDraftId = (id: string | null | undefined): boolean =>
  typeof id === "string" && DRAFT_ID.test(id);

/** The draft id for counter value `n` (1, 2, …): "-1", "-2", … */
export const draftId = (n: number): string => {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError(
      `A draft's counter is a whole number from 1, not ${n}`,
    );
  }
  return `-${n}`;
};
