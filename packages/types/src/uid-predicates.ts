/**
 * What a UID's shape says about it (#27). Before text UIDs (#26) these
 * rules were written as number ranges (`uid < 1e9`, `uid BETWEEN 15000000
 * AND 30000000`, `ORDER BY uid`). On text a range doesn't fail, it quietly
 * answers false or sorts differently ("1000000000" sorts before "730000"),
 * so every such rule goes through one of these predicates, or its SQL twin
 * in `uid-sql.ts`, and nothing else compares UIDs by size.
 *
 * Each predicate tests the shape first and takes text only: a number, or
 * text that isn't the right shape, answers false. `#5` (the number 5) isn't
 * temporary UID 5, and isn't a date or a minted thing: the shapes differ.
 *
 * Imports only `./uid` and `./temp-uids`, which import only zod and
 * nothing: Viewfinder loads this package, and a cycle here blanked it once
 * (#1318).
 */
import { isDigitUid, isNumberUidShape, isUid, type Uid } from "./uid";
import { isTempUid } from "./temp-uids";

export {
  isTempUid,
  tempUid,
  TEMP_UID,
  MIN_TEMP_UID,
  MAX_TEMP_UID,
  DRAFT_ID,
  isDraftId,
  draftId,
} from "./temp-uids";

type MaybeUid = Uid | null | undefined;

/**
 * A date UID's shape: eight digits from 15000000 to 29999999, the years
 * 1500 to 2999 (#1125). A day is `YYYYMMDD`; the library also has months
 * (`YYYYMM00`) and years (`YYYY0000`) in this range, which are dates here
 * but not days.
 */
export const DATE_UID = /^(1[5-9]|2[0-9])[0-9]{6}$/;

/** The years a date UID can have. */
export const DATE_YEARS = { min: 1500, max: 2999 } as const;

/** UIDs Relica's entity sequence hands out: 1000000000 to 1999999999. */
export const MINTED_ENTITY_UID = /^1[0-9]{9}$/;

/** UIDs Relica's fact sequence hands out: 2000000000 to 2999999999. */
export const MINTED_FACT_UID = /^2[0-9]{9}$/;

/**
 * A collection UID that is NOT the library's: a digit UID of ten digits or
 * more (1000000000 up), which Relica hands out. Gellish's own collections,
 * which setup loads, have fewer digits.
 */
export const NON_LIBRARY_COLLECTION_UID = /^[1-9][0-9]{9,15}$/;

/** Whether `uid` is a UID that isn't temporary: it names a stored thing, or nothing. */
export const isStoredUid = (uid: MaybeUid): boolean =>
  isUid(uid) && !isTempUid(uid);

/**
 * Whether `uid` is a Gellish 2020 number UID in its canonical form
 * (`#34E-1` is 3.4; `#1E+6` and `#007` aren't UIDs). Its written text, kind
 * and value order are in `number-uids.ts` (#28).
 */
export const isNumberUid = (uid: MaybeUid): boolean => isNumberUidShape(uid);

/**
 * Whether `uid` is in the date range by shape, 15000000 to 29999999: a
 * day, or one of the library's months and years. Whether it is a real day
 * is `isDayUid`.
 */
export const isDateUid = (uid: MaybeUid): boolean =>
  typeof uid === "string" && DATE_UID.test(uid);

/** A date UID read as a calendar day. */
export interface DayOfUid {
  year: number;
  month: number;
  day: number;
}

/** The calendar day `uid` names (`20261001` → 2026, 10, 1), or null when it names none. */
export const dayOfUid = (uid: MaybeUid): DayOfUid | null => {
  if (!isDateUid(uid)) return null;
  const text = uid as string;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  if (month < 1 || month > 12 || day < 1) return null;
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  return { year, month, day };
};

/** Whether `uid` names a real calendar day (`20261001`, not `20261340` or a month `20260100`). */
export const isDayUid = (uid: MaybeUid): boolean => dayOfUid(uid) !== null;

/**
 * The UID of a calendar day, `YYYYMMDD` (#1125), or null when there is no
 * such day or its year is outside DATE_YEARS.
 */
export const dayUidOf = (
  year: number,
  month: number,
  day: number,
): Uid | null => {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < DATE_YEARS.min ||
    year > DATE_YEARS.max
  ) {
    return null;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  const uid = `${year}${pad(month)}${pad(day)}`;
  return isDayUid(uid) ? uid : null;
};

/**
 * Whether a fact in collection `collectionUid` belongs to the library
 * (#1340): one of the collections setup loads from Gellish, which have
 * Gellish's own UIDs (fewer than ten digits), or none (null: a global
 * fact). Every collection Relica makes gets a UID from 1000000000 up.
 * Anything that isn't a digit UID counts as library, which refuses more,
 * never less.
 */
export const isLibraryCollection = (collectionUid: MaybeUid): boolean =>
  !(
    typeof collectionUid === "string" &&
    isDigitUid(collectionUid) &&
    NON_LIBRARY_COLLECTION_UID.test(collectionUid)
  );

/** Whether `uid` is one Relica's entity sequence hands out (1000000000–1999999999). */
export const isMintedEntityUid = (uid: MaybeUid): boolean =>
  typeof uid === "string" && MINTED_ENTITY_UID.test(uid);

/** Whether `uid` is one Relica's fact sequence hands out (2000000000–2999999999). */
export const isMintedFactUid = (uid: MaybeUid): boolean =>
  typeof uid === "string" && MINTED_FACT_UID.test(uid);

/**
 * What a UID's shape says it is:
 * - `temp`: "1" to "99", a new thing in a batch;
 * - `number`: a `#` number, a value (#28 reads its kind);
 * - `minted-fact`, `minted-entity`: handed out by Relica's sequences;
 * - `other`: any other digit UID (Gellish's library, a date, …);
 * - null: not a UID.
 */
export type UidClass =
  | "temp"
  | "number"
  | "minted-entity"
  | "minted-fact"
  | "other";

export const uidClassOf = (uid: MaybeUid): UidClass | null => {
  if (!isUid(uid)) return null;
  if (isTempUid(uid)) return "temp";
  if (isNumberUidShape(uid)) return "number";
  if (isMintedFactUid(uid)) return "minted-fact";
  if (isMintedEntityUid(uid)) return "minted-entity";
  return "other";
};

/**
 * "Lowest UID first" for text UIDs: digit UIDs in numeric order (shorter
 * first, then character by character, which is numeric order since a digit
 * UID has no leading zero), then `#` numbers after every digit UID, in the
 * same length-then-character order (stable, but not numeric: for a number's
 * value order use `compareNumberUids`, #28). The SQL twin is `uidOrderSql`.
 */
export const compareUids = (a: Uid, b: Uid): number => {
  const hashA = a.startsWith("#") ? 1 : 0;
  const hashB = b.startsWith("#") ? 1 : 0;
  if (hashA !== hashB) return hashA - hashB;
  if (a.length !== b.length) return a.length - b.length;
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

/** The lowest of `uids` by `compareUids`, or undefined for none. */
export const lowestUid = (uids: readonly Uid[]): Uid | undefined =>
  uids.reduce<Uid | undefined>(
    (lowest, uid) =>
      lowest === undefined || compareUids(uid, lowest) < 0 ? uid : lowest,
    undefined,
  );
