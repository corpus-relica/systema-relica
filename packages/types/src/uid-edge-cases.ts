/**
 * The edge cases every UID predicate is pinned on (#27), with what each
 * predicate must answer. One table for the jest tests and for
 * `scripts/uid-predicates.check.js`, which runs the SQL twins over it in
 * Postgres, so the TypeScript predicates and their SQL twins can't drift.
 * Not exported from the package index: it is test data.
 */
import type { UidClass } from "./uid-predicates";

export interface UidEdgeCase {
  uid: string;
  temp: boolean;
  stored: boolean;
  number: boolean;
  date: boolean;
  day: boolean;
  library: boolean;
  mintedEntity: boolean;
  mintedFact: boolean;
  class: UidClass | null;
}

const no = {
  temp: false,
  stored: false,
  number: false,
  date: false,
  day: false,
  library: true,
  mintedEntity: false,
  mintedFact: false,
  class: null,
} as const;

/** A stored digit UID that is none of the special classes. */
const other = { ...no, stored: true, class: "other" } as const;

export const UID_EDGE_CASES: readonly UidEdgeCase[] = [
  // Not UIDs: no shape answers yes; as a collection they count as library.
  { uid: "0", ...no },
  { uid: "007", ...no },
  { uid: " 5", ...no },
  { uid: "5 ", ...no },
  { uid: "5.0", ...no },
  { uid: "-5", ...no },
  { uid: "", ...no },
  { uid: "logic:1", ...no },
  { uid: "#", ...no },
  // # numbers that aren't in the canonical form (#28): not UIDs either.
  { uid: "#007", ...no },
  { uid: "#-0", ...no },
  { uid: "#-0E-1", ...no },
  { uid: "#1E+6", ...no },
  { uid: "#3E-01", ...no },
  { uid: "#34E-0", ...no },
  { uid: "#34E-100", ...no },
  { uid: "#3.4", ...no },
  { uid: "#34e-1", ...no },
  { uid: "9007199254740992", ...no },

  // Temporary UIDs, "1" to "99".
  { uid: "1", ...no, temp: true, class: "temp" },
  { uid: "99", ...no, temp: true, class: "temp" },
  { uid: "100", ...other },

  // # numbers: a value, never temporary, a date or minted.
  { uid: "#5", ...no, stored: true, number: true, class: "number" },
  { uid: "#0", ...no, stored: true, number: true, class: "number" },
  { uid: "#-101", ...no, stored: true, number: true, class: "number" },
  { uid: "#34E-1", ...no, stored: true, number: true, class: "number" },
  { uid: "#340E-2", ...no, stored: true, number: true, class: "number" },
  { uid: "#-5E-1", ...no, stored: true, number: true, class: "number" },
  { uid: "#0E-1", ...no, stored: true, number: true, class: "number" },
  { uid: "#1E-99", ...no, stored: true, number: true, class: "number" },
  { uid: "#1000000", ...no, stored: true, number: true, class: "number" },

  // Library collections: fewer than ten digits.
  { uid: "730000", ...other },
  { uid: "999999999", ...other },

  // Relica's sequences.
  {
    uid: "1000000000",
    ...other,
    library: false,
    mintedEntity: true,
    class: "minted-entity",
  },
  {
    uid: "1999999999",
    ...other,
    library: false,
    mintedEntity: true,
    class: "minted-entity",
  },
  {
    uid: "2000000000",
    ...other,
    library: false,
    mintedFact: true,
    class: "minted-fact",
  },
  {
    uid: "2999999999",
    ...other,
    library: false,
    mintedFact: true,
    class: "minted-fact",
  },
  { uid: "3000000000", ...other, library: false },
  { uid: "9007199254740991", ...other, library: false },

  // Dates: 15000000 to 29999999 by shape; a day is a real calendar day.
  { uid: "14999999", ...other },
  { uid: "15000000", ...other, date: true },
  { uid: "15000101", ...other, date: true, day: true },
  { uid: "20261001", ...other, date: true, day: true },
  { uid: "20261340", ...other, date: true },
  { uid: "20260100", ...other, date: true },
  { uid: "20260000", ...other, date: true },
  { uid: "20240229", ...other, date: true, day: true },
  { uid: "20230229", ...other, date: true },
  { uid: "29991231", ...other, date: true, day: true },
  { uid: "29999999", ...other, date: true },
  { uid: "30000000", ...other },
];
