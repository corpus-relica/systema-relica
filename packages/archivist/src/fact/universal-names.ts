import {
  dayOfUid,
  isDayUid,
  isNumberUid,
  numberKindOf,
  Uid,
  writtenTextOf,
} from "@relica/types";

export const ANYTHING: Uid = "730000";
export const DATE: Uid = "550571";

const twoDigits = (n: number) => String(n).padStart(2, "0");

/**
 * Answers the name a thing has for everyone by its UID alone: "anything", a
 * number's written text, a calendar day as MM/DD/YYYY. Answers null for any
 * other thing.
 */
export function universalNameOf(uid: Uid): string | null {
  if (uid === ANYTHING) return "anything";
  if (isNumberUid(uid)) return writtenTextOf(uid) ?? null;
  const day = dayOfUid(uid);
  if (!day) return null;
  return `${twoDigits(day.month)}/${twoDigits(day.day)}/${day.year}`;
}

/**
 * Whether this is the one definition a number or a day has for everyone: a
 * number as a value of the kind its UID gives, a day classified as a date.
 */
export function isCanonicalDefinition(lh: Uid, rel: Uid, rh: Uid): boolean {
  if (isNumberUid(lh)) return rel === "1726" && rh === numberKindOf(lh);
  return isDayUid(lh) && rel === "1225" && rh === DATE;
}
