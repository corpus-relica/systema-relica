import {
  canonicalNumberUid,
  isDigitUid,
  isNumberUid,
  type Uid,
} from "@relica/types";

/**
 * What a seed file's UID cell is, read by its SHAPE as text (#34), before
 * any arithmetic:
 * - `empty`: no value. In the collection column that is no collection, so
 *   the fact is global (Gellish column 50 is "optional, default null").
 * - `temp`: the seed file's own numbering, 1 to maxTempUid - 1, or any
 *   negative number (the `-(issue × 1000 + n)` convention, #939). `key` is
 *   the cell's text, the key of the file's temp mappings. This is NOT
 *   `isTempUid` (the 1–99 of the modelling forms): seed temps are cell
 *   values in a spreadsheet, numbered before any UID exists.
 * - `uid`: a UID that passes through as written: digits at or above
 *   maxTempUid, or a `#` number in its one canonical form (MDR-003).
 *
 * Anything else is refused (`SeedUidCellError`): `0`, `-0`, a leading zero
 * (`007`), a `#` number not written canonically (`#007`, `#1E+6`), and any
 * other text (`abc`, `12abc`, `1.5`). Gellish gives 0 no meaning, and
 * Relica reads no collection as global, never 0.
 */
export type SeedUidCell =
  | { kind: "empty" }
  | { kind: "temp"; key: string }
  | { kind: "uid"; uid: Uid };

/** A UID cell the loader refuses; the caller adds file, row and column. */
export class SeedUidCellError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedUidCellError";
  }
}

const NEGATIVE_TEMP = /^-[1-9][0-9]*$/;

/**
 * Classify one UID cell. `value` is the cell as the loader read it
 * (formatted text); thousands separators are dropped first, as the loader
 * always has for its number columns.
 */
export function classifySeedUidCell(
  value: string | null | undefined,
  maxTempUid: number,
): SeedUidCell {
  const cell = (value ?? "").replace(/,/g, "").trim();
  if (cell === "") return { kind: "empty" };

  if (cell.startsWith("#")) {
    if (isNumberUid(cell)) return { kind: "uid", uid: cell };
    const meant = canonicalNumberUid(cell);
    throw new SeedUidCellError(
      meant
        ? `"${cell}" is a number not written in its one form: write ${meant}`
        : `"${cell}" is not a number UID (a # number is written like #34E-1)`,
    );
  }

  if (NEGATIVE_TEMP.test(cell)) return { kind: "temp", key: cell };

  if (isDigitUid(cell)) {
    // Only a temp-sized cell is read as a number: compared with the
    // loader's temp ceiling, never used as a UID.
    const n = cell.length <= 15 ? Number(cell) : Infinity;
    // eslint-disable-next-line no-restricted-syntax -- uid: a temp-shaped cell's value against the seed files' own temp ceiling, a count, not a UID
    return n < maxTempUid
      ? { kind: "temp", key: cell }
      : { kind: "uid", uid: cell };
  }

  if (cell === "0" || cell === "-0") {
    throw new SeedUidCellError(
      `"${cell}" is not a UID: leave the cell empty for no collection (global), or give a temp or a UID`,
    );
  }
  throw new SeedUidCellError(
    `"${cell}" is not a UID or a temp (digits with no leading zero, a negative temp, or a # number)`,
  );
}
