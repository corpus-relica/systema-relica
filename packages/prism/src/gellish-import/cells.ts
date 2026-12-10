import { canonicalNumberUid, isDigitUid, isNumberUid } from "@relica/types";

/**
 * Converting one cell of a release into what the seed loader reads (#18).
 * Each converter answers the new text and, when it differs from the cell,
 * the kind of change, so the importer can log every change it makes.
 */

export interface Converted {
  value: string;
  /** Set when `value` isn't the cell as written. */
  change?: CellChangeKind;
}

export type CellChangeKind =
  | "uid-thousands-dot"
  | "uid-number-form"
  | "date-iso"
  | "date-unread"
  | "sequence-thousands-dot"
  | "sequence-unread";

/** A cell the importer can't convert: it stops the import, naming the cell. */
export class ImportCellError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportCellError";
  }
}

// isDigitUid and isNumberUid are type guards on Uid (a string), so a
// failed test would narrow the cell to never; these read as plain tests.
const digits = (text: string): boolean => isDigitUid(text);
const numberUid = (text: string): boolean => isNumberUid(text);

// The release is written with Dutch number formatting: 862162 is "862.162"
// and 1910686 "1.910.686". A UID never has a decimal part, so a dotted
// cell in a UID column is always a thousands-grouped integer.
const THOUSANDS_DOTTED = /^[1-9][0-9]{0,2}(\.[0-9]{3})+$/;

/**
 * A UID cell: digits stay, a thousands-dotted integer loses its dots, and
 * a `#` number is written in its one form (MDR-003, `canonicalNumberUid`;
 * `#1E+6` becomes `#1000000`). Anything else stops the import: the
 * corrections table (corrections.ts) fixes known bad cells before this runs.
 */
export function convertUidCell(cell: string): Converted {
  const text = cell.trim();
  if (text === "") return { value: "" };
  if (digits(text)) return { value: text };
  if (THOUSANDS_DOTTED.test(text)) {
    const value = text.replace(/\./g, "");
    if (!digits(value)) {
      throw new ImportCellError(`"${cell}" is not a UID`);
    }
    return { value, change: "uid-thousands-dot" };
  }
  if (text.startsWith("#")) {
    if (numberUid(text)) return { value: text };
    const meant = canonicalNumberUid(text);
    if (meant) return { value: meant, change: "uid-number-form" };
    throw new ImportCellError(
      `"${cell}" is not a number UID: add it to the corrections table`,
    );
  }
  throw new ImportCellError(
    `"${cell}" is not a UID (digits, thousands-dotted digits, or a # number)`,
  );
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  mrt: 3,
  apr: 4,
  may: 5,
  mei: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  okt: 10,
  nov: 11,
  dec: 12,
};

// The seed loader's rule for two-digit years (batch.service.ts dateOrBlank)
const fullYear = (y: string) => {
  const n = Number(y);
  return y.length === 2 ? (n < 50 ? 2000 + n : 1900 + n) : n;
};

const isDay = (year: number, month: number, day: number) => {
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A date cell (start of validity 9, latest change 10) as `YYYY-MM-DD`.
 * The release writes dates as text, with English or Dutch month names
 * (`17-nov-95`, `10 mei 03`, `27/nov/08`, `5/dec./08`), day first with
 * numbers (`16-08-2006`), or ISO. A cell that is no calendar day in any
 * of these shapes is left empty, and logged: two cells hold a sentence.
 */
export function convertDateCell(cell: string): Converted {
  const text = cell.trim();
  if (text === "") return { value: "" };
  let year: number;
  let month: number;
  let day: number;
  let m: RegExpMatchArray | null;
  if ((m = text.match(/^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})$/))) {
    [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else if (
    (m = text
      .toLowerCase()
      .match(/^([0-9]{1,2})[-/ ]([a-z]{3})\.?[-/ ]([0-9]{2}|[0-9]{4})$/))
  ) {
    if (!(m[2] in MONTHS)) return { value: "", change: "date-unread" };
    [year, month, day] = [fullYear(m[3]), MONTHS[m[2]], Number(m[1])];
  } else if (
    (m = text.match(/^([0-9]{1,2})[-/.]([0-9]{1,2})[-/.]([0-9]{2}|[0-9]{4})$/))
  ) {
    [year, month, day] = [fullYear(m[3]), Number(m[2]), Number(m[1])];
  } else {
    return { value: "", change: "date-unread" };
  }
  if (!isDay(year, month, day)) return { value: "", change: "date-unread" };
  const value = `${year}-${pad(month)}-${pad(day)}`;
  return value === text ? { value } : { value, change: "date-iso" };
}

/**
 * A presentation sequence (column 0), an integer column: digits stay, a
 * thousands-dotted number loses its dots (`3.221` is 3221, as the UIDs
 * are written), anything else (`ie`, twice) is left empty and logged.
 */
export function convertSequenceCell(cell: string): Converted {
  const text = cell.trim();
  if (text === "" || /^-?[0-9]+$/.test(text)) return { value: text };
  if (THOUSANDS_DOTTED.test(text)) {
    return { value: text.replace(/\./g, ""), change: "sequence-thousands-dot" };
  }
  return { value: "", change: "sequence-unread" };
}
