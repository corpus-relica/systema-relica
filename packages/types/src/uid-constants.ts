/**
 * UIDs the shared packages name, as text (#26). Each package moves its own
 * constants here as it changes to text UIDs (#30–#34).
 *
 * Imports only the Uid type (see uid.ts).
 */
import type { Uid } from "./uid";

/** 730000 "anything", the root of every taxonomy. */
export const ANYTHING: Uid = "730000";

/** 1146 "is a specialization of" (a kind's supertype). */
export const SPECIALIZATION: Uid = "1146";

/** 910036 English, the language of a fact written without one. */
export const ENGLISH: Uid = "910036";

/**
 * The kinds of a number (#28, MDR-003): a number's kind follows from how it
 * is written, so from its `#` UID alone (`numberKindOf`, number-uids.ts).
 */
export const NUMBER_KINDS = {
  /** 920245 natural number: a positive integer. */
  natural: "920245",
  /** 920005 integer number: zero or a negative integer. */
  integer: "920005",
  /** 928233 to 928236 rational number with one to four decimals. */
  decimals: { 1: "928233", 2: "928234", 3: "928235", 4: "928236" },
  /** 920008 rational number: five decimals or more. */
  rational: "920008",
} as const satisfies {
  natural: Uid;
  integer: Uid;
  decimals: Record<1 | 2 | 3 | 4, Uid>;
  rational: Uid;
};
