/**
 * Occurrence Domain Constants
 * Contains all UIDs and magic numbers used in occurrence operations
 */

// Relation UIDs the Individual Occurrence form and the readers use. A kind is
// written with the shared defining-aspect relations, DEFINING_INVOLVEMENTS
// (@relica/types) and the alternative names below (#1114).
export const OCCURRENCE_RELATION_UIDS = {
  LOCATION_IN_TIME_UID: 4800, // "location in time"
  INVOLVEMENT_IN_OCCURRENCE_UID: 4767, // "involvement in an occurrence"
  PERIOD_OF_OCCURRENCE_UID: 4872, // "occurrence during period": occurrence > 4872 > period
  PLACE_OF_OCCURRENCE_UID: 5083, // "involvement as place of occurrence": occurrence > 5083 > place
} as const;

// A kind of occurrence's alternative names (#1114): "'x' > rel > kind", the
// name in lh_object_name. Noun forms and active forms are the library's name
// forms for kinds of occurrence ("turn" for "turning", "acceptance testing"
// for "acceptance test").
export const KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS = {
  synonyms: { uid: 1981, phrase: "is a synonym of" },
  abbrevs: { uid: 1982, phrase: "is an abbreviation of" },
  codes: { uid: 1983, phrase: "is a code for" },
  noun_forms: { uid: 1984, phrase: "is a noun form of" },
  active_forms: { uid: 1985, phrase: "is an active form of" },
} as const;

// Model type identifiers
export const OCCURRENCE_MODEL_TYPES = {
  KIND_OF_OCCURRENCE: "kind-of-occurrence",
  INDIVIDUAL_OCCURRENCE: "individual-occurrence",
  OCCURRENCE: "occurrence",
} as const;

// Default values. The collection fallback is the Individual Occurrence
// form's (#1119); a kind is written to the payload's collection.
export const OCCURRENCE_DEFAULTS = {
  COLLECTION_UID: 500001,
  COLLECTION_NAME: "Generated Occurrences",
  // Kind of Occurrence marks only its alternative names proposed; Archivist
  // stores the rest as accepted (#1110–#1114). The Individual Occurrence
  // form marks every fact (#1119).
  APPROVAL_STATUS: "proposed",
  START_UID: 9000000, // High number for new entities
} as const;
