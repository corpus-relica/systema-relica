/**
 * The SQL twins of the UID predicates (#27): each takes a column
 * expression or a parameter (`"f.fact_uid"`, `"$1"`) and returns a boolean
 * SQL fragment, built from the same regular expressions as the TypeScript
 * predicate, so the two can't drift. Archivist and Prism both use them;
 * they need text UID columns (#29), since `~` and `length()` don't apply
 * to bigint.
 *
 * `col` is code, never user input: a value goes in a parameter. A `col`
 * containing a quote, `;` or a comment marker is refused.
 *
 * Only plain text building here, no database client: Viewfinder loads this
 * package too.
 */
import { DIGIT_UID, MAX_DIGIT_UID, NUMBER_UID } from "./uid";
import { TEMP_UID } from "./temp-uids";
import {
  DATE_UID,
  MINTED_ENTITY_UID,
  MINTED_FACT_UID,
  NON_LIBRARY_COLLECTION_UID,
} from "./uid-predicates";

/** Every pattern a twin uses, by name; a test checks they stay in the subset JavaScript and Postgres read alike. */
export const UID_SQL_PATTERNS = {
  DIGIT_UID,
  NUMBER_UID,
  TEMP_UID,
  DATE_UID,
  MINTED_ENTITY_UID,
  MINTED_FACT_UID,
  NON_LIBRARY_COLLECTION_UID,
} as const;

const column = (col: string): string => {
  if (!col.trim() || /['";]|--|\/\*/.test(col)) {
    throw new Error(`Not a column expression for a UID twin: ${col}`);
  }
  return col;
};

const matches = (col: string, pattern: RegExp): string =>
  `${column(col)} ~ '${pattern.source}'`;

/** `isDigitUid`: digits, no leading zero, at most 9007199254740991. */
export const isDigitUidSql = (col: string): string =>
  `(${matches(col, DIGIT_UID)} AND (length(${col}) < ${MAX_DIGIT_UID.length} OR ${col} COLLATE "C" <= '${MAX_DIGIT_UID}'))`;

/** `isNumberUid`: the shape of a `#` number. */
export const isNumberUidSql = (col: string): string =>
  `(${matches(col, NUMBER_UID)})`;

/** `isUid`: a digit UID or a `#` number. */
export const isUidSql = (col: string): string =>
  `(${isDigitUidSql(col)} OR ${isNumberUidSql(col)})`;

/** `isTempUid`: "1" to "99". */
export const isTempUidSql = (col: string): string =>
  `(${matches(col, TEMP_UID)})`;

/** `isStoredUid`: a UID that isn't temporary. */
export const isStoredUidSql = (col: string): string =>
  `(${isUidSql(col)} AND NOT ${isTempUidSql(col)})`;

/** The first and last date UIDs, as text: what `DATE_UID` matches lies between. */
export const DATE_UID_RANGE = { first: "15000000", last: "29999999" } as const;

/**
 * `isDateUid`: 15000000 to 29999999 by shape. Whether it is a real day
 * (`isDayUid`) is checked in TypeScript only.
 *
 * The length and the range come first and the pattern last (#35): every
 * fragment is one expression, so Postgres stops at the first false test,
 * and a regular expression on every row was most of a date-rule scan's
 * time (the embeddings count: 42 ms with the pattern alone, 28 ms like
 * this, 20 ms on bigint, on Gellish 2020). The pattern keeps the answer
 * exactly `isDateUid`'s, whatever the column holds.
 */
export const isDateUidSql = (col: string): string =>
  `(length(${column(col)}) = 8 AND ${col} COLLATE "C" BETWEEN '${DATE_UID_RANGE.first}' AND '${DATE_UID_RANGE.last}' AND ${matches(col, DATE_UID)})`;

/** `isMintedEntityUid`: 1000000000 to 1999999999. */
export const isMintedEntityUidSql = (col: string): string =>
  `(${matches(col, MINTED_ENTITY_UID)})`;

/** `isMintedFactUid`: 2000000000 to 2999999999. */
export const isMintedFactUidSql = (col: string): string =>
  `(${matches(col, MINTED_FACT_UID)})`;

/**
 * `isLibraryCollection`: null (a global fact), or anything but a digit UID
 * of ten digits or more.
 */
export const isLibraryCollectionSql = (col: string): string =>
  `(${column(col)} IS NULL OR NOT (${isDigitUidSql(col)} AND ${matches(col, NON_LIBRARY_COLLECTION_UID)}))`;

export interface UidOrderOptions {
  /** The column never holds a `#` number (fact, collection, relation UIDs): leave out the first term. */
  digitsOnly?: boolean;
  /** Highest first. Applies to every term. */
  descending?: boolean;
}

/**
 * The `ORDER BY` terms for "lowest UID first", the twin of `compareUids`:
 * digit UIDs in numeric order (shorter first, then character by
 * character), `#` numbers after them. `COLLATE "C"` matters: the
 * database's default collation ignores `#` when sorting. Add `NULLS LAST`
 * or the like after it as needed; it ends with the column itself.
 */
export const uidOrderSql = (
  col: string,
  { digitsOnly = false, descending = false }: UidOrderOptions = {},
): string => {
  const dir = descending ? " DESC" : "";
  const terms = [
    ...(digitsOnly ? [] : [`(left(${column(col)}, 1) = '#')${dir}`]),
    `length(${column(col)})${dir}`,
    `${col} COLLATE "C"${dir}`,
  ];
  return terms.join(", ");
};

/**
 * Keyset paging over a column of digit UIDs (fact UIDs: `fact_uid > $1`):
 * the rows after `param` in `uidOrderSql(col, { digitsOnly: true })` order.
 */
export const uidAfterSql = (col: string, param: string): string =>
  `(length(${column(col)}), ${col} COLLATE "C") > (length(${column(param)}), ${param} COLLATE "C")`;
