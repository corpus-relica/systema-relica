import { isDigitUid, type Uid } from "@relica/types";

/**
 * A stable number made from a UID, for layout jitter and offsets that must be
 * the same on every run (#33). A UID is text, and a `#` number such as
 * "#34E-1" multiplied or parsed as a number is NaN, which puts a node nowhere.
 *
 * A digit UID gives its own value, so graphs of digit UIDs keep the layout
 * they always had; any other UID gives a 32-bit FNV-1a hash of its text.
 * Always finite and at least 0.
 */
export function uidSeed(uid: Uid): number {
  // Held apart from `uid`, which the digit check narrows away below.
  const text: string = uid;
  if (isDigitUid(uid))
    // eslint-disable-next-line no-restricted-syntax -- uid: a jitter seed, never compared or sent; a digit UID is at most 2^53 - 1, exact as a number
    return Number(uid);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A stable fraction in [0, 1) made from a UID (`uidSeed`'s golden-ratio slice). */
export const uidFraction = (uid: Uid): number => {
  const scaled = uidSeed(uid) * 0.6180339887498949;
  return scaled - Math.floor(scaled);
};
