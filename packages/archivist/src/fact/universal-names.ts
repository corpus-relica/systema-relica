import { dayOfUid, isNumberUid, Uid, writtenTextOf } from "@relica/types";

export const ANYTHING: Uid = "730000";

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
