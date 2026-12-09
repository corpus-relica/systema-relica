/**
 * A number identified by its written value, the Gellish 2020 way (#28,
 * MDR-003).
 *
 * A number's UID is `#`, a `-` when negative, its digits as written with
 * the decimal point removed and leading zeros dropped, then `E-n` when it
 * is written with n decimals:
 *
 *   "3.4"      #34E-1          "0.5"   #5E-1
 *   "3.40"     #340E-2         "0.0"   #0E-1
 *   "-10.1"    #-101E-1        "0"     #0
 *   "1000000"  #1000000        "-7"    #-7
 *
 * Trailing zeros count: 3.4 and 3.40 are two things, values of different
 * kinds (`numberKindOf`). Text and UID map one to one, so a number is never
 * looked up by name: its UID is computed from what was written.
 *
 * This is the form `uidSchema` accepts (`NUMBER_UID`, uid.ts). Gellish 2020
 * itself departs from it in seven UIDs, the powers of ten from a million up
 * (`#1E+6` … `#1E+24`): `numberPartsOf`, `writtenTextOf` and
 * `canonicalNumberUid` READ those, so an importer can turn them into the
 * one UID (`#1000000`), but they aren't UIDs here.
 *
 * Imports only `./uid` and `./uid-constants` (see uid.ts on cycles).
 */
import type { Uid } from "./uid";
import { NUMBER_KINDS } from "./uid-constants";

/** The most digits a number's UID holds (leading zeros not counted). */
export const MAX_NUMBER_DIGITS = 40;

/** The most decimals a number can be written with. */
export const MAX_NUMBER_DECIMALS = 99;

/** How Gellish writes a number UID, the seven `E+` powers of ten included. */
const GELLISH_NUMBER = /^#(-?)([0-9]{1,40})(?:E([+-])([0-9]{1,3}))?$/;

/** A number as plain decimal text: "-10.1", "0.50", "42". */
const WRITTEN_NUMBER = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;

const withoutLeadingZeros = (digits: string): string =>
  digits.replace(/^0+(?=[0-9])/, "");

export interface NumberParts {
  /** Below zero. Never true for a zero. */
  negative: boolean;
  /** The digits with no point and no leading zeros ("0" for zero). */
  mantissa: string;
  /** The power of ten: minus the decimals written, 0 for a plain integer. */
  exponent: number;
}

/**
 * The parts of a number UID. Reads the canonical form and Gellish's own
 * looser writing (`#1E+6`, a leading zero); null for anything else.
 */
export const numberPartsOf = (written: string): NumberParts | null => {
  const match = GELLISH_NUMBER.exec(written);
  if (!match) return null;
  const [, sign, digits, expSign, expDigits] = match;
  const mantissa = withoutLeadingZeros(digits);
  const exponent = expSign ? Number(`${expSign}${expDigits}`) : 0;
  return {
    negative: sign === "-" && mantissa !== "0",
    mantissa,
    exponent: exponent === 0 ? 0 : exponent,
  };
};

/**
 * The UID of a number from its written text: "3.40" → `#340E-2`.
 *
 * The text must be plain decimal text that is its own canonical writing, or
 * the answer is null. Nothing is trimmed, rounded or tidied: no spaces, no
 * `+`, no grouping ("1,000"), no fractions ("3 2/8"), no exponent ("1e6"),
 * no bare point (".5", "5."), no leading zeros ("007", "03.4"), no negative
 * zero ("-0", "-0.0"), at most 40 digits and 99 decimals. So for every
 * accepted text, `writtenTextOf(numberUidOf(text)) === text`.
 */
export const numberUidOf = (text: string): Uid | null => {
  if (typeof text !== "string") return null;
  const match = WRITTEN_NUMBER.exec(text);
  if (!match) return null;
  const [, sign, whole, decimals = ""] = match;
  const mantissa = withoutLeadingZeros(`${whole}${decimals}`);
  if (sign === "-" && mantissa === "0") return null;
  if (mantissa.length > MAX_NUMBER_DIGITS) return null;
  if (decimals.length > MAX_NUMBER_DECIMALS) return null;
  const exponent = decimals.length ? `E-${decimals.length}` : "";
  return `#${sign}${mantissa}${exponent}`;
};

/**
 * How to write a number that `numberUidOf` refused, for the commonest slips;
 * the general rule otherwise. A number's UID is its written value (MDR-003),
 * so nothing is tidied here: "5" and "5.0" are different numbers, and only
 * the person or caller knows which was meant. One wording for the methods
 * (Archivist's `numberOf`) and the forms (Clarity2, #31).
 */
export const howToWriteNumber = (text: string): string => {
  const unsigned = text.replace(/^[+-]/, "");
  const sign = text.startsWith("-") ? "-" : "";
  if (/^\+[0-9.]/.test(text)) return `leave out the "+": "${unsigned}"`;
  if (/^\.[0-9]+$/.test(unsigned)) return `write it "${sign}0${unsigned}"`;
  if (/^[0-9]+\.$/.test(unsigned)) {
    const whole = unsigned.slice(0, -1);
    return `write it "${sign}${whole}" or "${sign}${whole}.0" (two different numbers)`;
  }
  if (/^-0+(\.0+)?$/.test(text)) {
    return `zero has no sign: write it "${unsigned}"`;
  }
  if (/^0[0-9]+(\.[0-9]+)?$/.test(unsigned)) {
    return `leave out the leading zeros: "${sign}${unsigned.replace(/^0+(?=[0-9])/, "")}"`;
  }
  if (/^[0-9]+(\.[0-9]+)?$/.test(unsigned)) {
    return `a number has at most ${MAX_NUMBER_DIGITS} digits and ${MAX_NUMBER_DECIMALS} decimals`;
  }
  return "write plain digits with an optional - in front and one decimal point, like 3.4, -10.1 or 0.5 (no grouping, no exponent, no unit)";
};

/**
 * A number UID as plain decimal text: `#340E-2` → "3.40". Reads Gellish's
 * own writing too (`#1E+6` → "1000000"); null when it isn't a number UID.
 */
export const writtenTextOf = (written: string): string | null => {
  const parts = numberPartsOf(written);
  if (!parts) return null;
  const { negative, mantissa, exponent } = parts;
  let text: string;
  if (exponent >= 0) {
    text = mantissa === "0" ? "0" : mantissa + "0".repeat(exponent);
  } else {
    const decimals = -exponent;
    const padded = mantissa.padStart(decimals + 1, "0");
    text = `${padded.slice(0, -decimals)}.${padded.slice(-decimals)}`;
  }
  return `${negative ? "-" : ""}${text}`;
};

/**
 * The one UID of a number however Gellish wrote it: `#1E+6` → `#1000000`,
 * `#34E-1` → itself. Null when it isn't a number UID, or the number has no
 * canonical UID (over 40 digits or 99 decimals).
 */
export const canonicalNumberUid = (written: string): Uid | null => {
  const text = writtenTextOf(written);
  return text === null ? null : numberUidOf(text);
};

/** The decimals a number UID is written with (0 for an integer); null when it isn't one. */
export const decimalsOf = (written: string): number | null => {
  const parts = numberPartsOf(written);
  return parts ? Math.max(0, -parts.exponent) : null;
};

/**
 * The kind of a number, from its UID alone, as Gellish 2020 classifies
 * every one of its numbers: a positive integer is a natural number
 * (920245), zero or a negative integer an integer number (920005), one to
 * four decimals a rational number with that many decimals (928233 to
 * 928236), more a rational number (920008). Null when it isn't a number
 * UID.
 *
 * Takes the number's UID. The binding function of the same name that
 * method bodies call (Archivist) takes the written text.
 */
export const numberKindOf = (written: string): Uid | null => {
  const parts = numberPartsOf(written);
  if (!parts) return null;
  if (parts.exponent >= 0) {
    return parts.negative || parts.mantissa === "0"
      ? NUMBER_KINDS.integer
      : NUMBER_KINDS.natural;
  }
  const byDecimals: Record<number, Uid | undefined> = NUMBER_KINDS.decimals;
  return byDecimals[-parts.exponent] ?? NUMBER_KINDS.rational;
};

/** A number's value as an integer scaled to `exponent` (which is at most its own). */
const scaledTo = (parts: NumberParts, exponent: number): bigint => {
  const scaled =
    BigInt(parts.mantissa) * 10n ** BigInt(parts.exponent - exponent);
  return parts.negative ? -scaled : scaled;
};

/**
 * Two number UIDs by VALUE, exactly (no floats): `#-5` < `#0` < `#34E-1` <
 * `#10`. Numbers equal in value are different things (`#34E-1` is 3.4,
 * `#340E-2` is 3.40): the one written with fewer decimals comes first.
 *
 * Not the order of `compareUids`, which is the stable "lowest UID first"
 * and puts `#` numbers last by length. Throws when either isn't a number
 * UID, since a wrong order would otherwise go unnoticed.
 */
export const compareNumberUids = (a: Uid, b: Uid): number => {
  const partsA = numberPartsOf(a);
  const partsB = numberPartsOf(b);
  if (!partsA || !partsB) {
    throw new Error(
      `compareNumberUids: ${partsA ? b : a} isn't a number UID (# and a number, like #34E-1)`,
    );
  }
  const exponent = Math.min(partsA.exponent, partsB.exponent);
  const valueA = scaledTo(partsA, exponent);
  const valueB = scaledTo(partsB, exponent);
  if (valueA !== valueB) return valueA < valueB ? -1 : 1;
  return partsB.exponent - partsA.exponent;
};
