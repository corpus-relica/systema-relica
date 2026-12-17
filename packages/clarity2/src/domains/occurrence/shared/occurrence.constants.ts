/**
 * Occurrence Domain Constants
 * Contains all UIDs and magic numbers used in occurrence operations
 */

// Relation UIDs the readers use.
export const OCCURRENCE_RELATION_UIDS = {
  LOCATION_IN_TIME_UID: "4800", // "location in time"
  INVOLVEMENT_IN_OCCURRENCE_UID: "4767", // "involvement in an occurrence"
} as const;

// What the Individual Occurrence form writes (#1119), with the phrase each
// fact reads with (docs/dev/modelling-expressions.md, "Occurrences"). A
// picked involvement reads with its own first forward phrase.
export const INDIVIDUAL_OCCURRENCE_RELATIONS = {
  /** occurrence > 4872 > period: the period it actually occurs during. */
  PERIOD: { uid: "4872", phrase: "occurs during" },
  /** occurrence > 5083 > place. */
  PLACE: { uid: "5083", phrase: "has as place of occurrence" },
  /** "involvement in an occurrence": the involvement relations' root. */
  INVOLVEMENT: { uid: "4767", phrase: "is involved in" },
  /** "involvement as participant", the involvement a row starts with. */
  PARTICIPANT: { uid: "5644", phrase: "has as participant" },
  /** part > 1254 > whole; 1254 has no phrase of its own, so its name. */
  COMPOSITION: { uid: "1254", phrase: "composition of an occurrence" },
  /** earlier > 1388 > later. */
  SEQUENCE: { uid: "1388", phrase: "occurs before" },
} as const;

// A kind of occurrence's alternative names (#1114): "'x' > rel > kind", the
// name in lh_object_name. Noun forms and active forms are the library's name
// forms for kinds of occurrence ("turn" for "turning", "acceptance testing"
// for "acceptance test").
export const KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS = {
  synonyms: { uid: "1981", phrase: "is a synonym of" },
  abbrevs: { uid: "1982", phrase: "is an abbreviation of" },
  codes: { uid: "1983", phrase: "is a code for" },
  noun_forms: { uid: "1984", phrase: "is a noun form of" },
  active_forms: { uid: "1985", phrase: "is an active form of" },
} as const;

// Model type identifiers
export const OCCURRENCE_MODEL_TYPES = {
  KIND_OF_OCCURRENCE: "kind-of-occurrence",
  INDIVIDUAL_OCCURRENCE: "individual-occurrence",
  OCCURRENCE: "occurrence",
} as const;

// A kind of occurrence's and an individual occurrence's alternative names
// are proposed; Archivist stores the rest as accepted (#1110–#1119).
export const OCCURRENCE_DEFAULTS = {
  APPROVAL_STATUS: "proposed",
} as const;
