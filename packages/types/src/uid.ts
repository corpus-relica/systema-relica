/**
 * Relica's identifiers (#26, decided in #14): every UID is text.
 *
 * A UID is either
 * - a digit UID: what Relica and Gellish have always used, e.g. "730000"
 *   (temporary UIDs "1" to "99" are digit UIDs too, #1263); or
 * - a `#` number: Gellish 2020 identifies a number by its value, e.g.
 *   "#34E-1" is 3.4 and "#1E+6" is a million.
 *
 * There are no other forms: no `prefix:` UIDs (2020's `logic:N` rules file
 * isn't loaded). `uidSchema` takes text only, never a number, so a caller
 * still sending numbers is refused instead of quietly converted. Checking a
 * `#` number's canonical form is #28's; this only checks its shape.
 *
 * Imports only zod: Viewfinder loads this package, and a cycle here blanked
 * it once (#1318).
 */
import { z } from "zod";

/** A UID: digits ("730000") or a `#` number ("#34E-1"). Never a number. */
export type Uid = string;

/** The largest digit UID, the old safe-integer bound (2^53 - 1). */
export const MAX_DIGIT_UID = "9007199254740991";

/**
 * The two shapes. Exported for the predicates (`uid-predicates.ts`) and
 * their SQL twins (`uid-sql.ts`), which reuse these patterns as written:
 * keep them to what JavaScript and Postgres read alike (no `\d`, `\w`,
 * lookaround or named groups; a test checks).
 */
export const DIGIT_UID = /^[1-9][0-9]{0,15}$/;
export const NUMBER_UID = /^#-?[0-9]{1,40}(?:E[+-][0-9]{1,3})?$/;

/** Whether `value` is a digit UID: no leading zero, at most MAX_DIGIT_UID. */
export const isDigitUid = (value: unknown): value is Uid =>
  typeof value === "string" &&
  DIGIT_UID.test(value) &&
  (value.length < MAX_DIGIT_UID.length ||
    // eslint-disable-next-line no-restricted-syntax -- uid: two digit strings of the same length, so text order is numeric order
    value <= MAX_DIGIT_UID);

/** Whether `value` has the shape of a `#` number UID. */
export const isNumberUidShape = (value: unknown): value is Uid =>
  typeof value === "string" && NUMBER_UID.test(value);

/** Whether `value` is a UID: a digit UID or a `#` number. */
export const isUid = (value: unknown): value is Uid =>
  isDigitUid(value) || isNumberUidShape(value);

/** A UID on the wire: text only, a digit UID or a `#` number. */
export const uidSchema = z.string().refine(isUid, {
  message: 'A UID is digits ("730000") or # and a number ("#34E-1")',
});
