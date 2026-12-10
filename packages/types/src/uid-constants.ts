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

/** 1225 "is classified as a" (an individual's kind). */
export const CLASSIFICATION: Uid = "1225";

/** 1726 "is a qualification of" (a value's kind). */
export const QUALIFICATION: Uid = "1726";

/** 1727 "has aspect" (an individual possesses an aspect). */
export const POSSESSION_OF_ASPECT: Uid = "1727";

/** 5020 "is qualified as" (an aspect's quality). */
export const QUALITATIVE_VALUE: Uid = "5020";

/** 5025 "is quantified as" (an aspect's number, with a unit). */
export const QUANTITATIVE_VALUE: Uid = "5025";

/**
 * The role relations of the Gellish 2020 library (#16). A relation names the
 * role each side plays with 5944 (role 1) and 5945 (role 2), stored
 * `relation > 59xx > role`. A kind that can play a role is granted it with
 * 5343 or one of its subtypes (5817 intrinsic, 5847 located, 5849 usage),
 * read from the taxonomy cache: the library stores every one role first
 * (`guarded > 5343 "is by definition a role of a" > anything`), Relica player
 * first with the base phrase, so a reader decides the sides by the phrase.
 * 2012's 4731, 4733 and 4714 mean something else in 2020.
 */
export const REQUIRES_ROLE_1: Uid = "5944";
export const REQUIRES_ROLE_2: Uid = "5945";
export const ROLE_GRANT: Uid = "5343";

/** The roots of the quintessential categories. */
export const PHYSICAL_OBJECT: Uid = "730044";
export const ASPECT: Uid = "790229";
export const ROLE: Uid = "160170";
export const INFORMATION: Uid = "970002";
export const OCCURRENCE: Uid = "193671";
export const STATE: Uid = "790123";
export const RELATION: Uid = "2850";

/** 910036 English, the language of a fact written without one. */
export const ENGLISH: Uid = "910036";

/**
 * The kinds of a number (#28, MDR-003): a number's kind follows from how it
 * is written, so from its `#` UID alone (`numberKindOf`, number-uids.ts).
 */
export const NUMBER_KINDS = {
  /** 920245 natural number: a positive integer. */
  natural: "920245",
  /** 920005 whole number ("integer number" in 2012): zero or a negative integer. */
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
