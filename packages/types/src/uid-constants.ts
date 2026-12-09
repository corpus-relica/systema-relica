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
