/**
 * Occurrence Domain Constants
 * Contains all UIDs and magic numbers used in occurrence operations
 */

// Core relation UIDs for occurrences
export const OCCURRENCE_RELATION_UIDS = {
  // Base relations
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  REQUIRES_ROLE_1_AS_A_UID: 4731, // "requires a role-1 as a"
  REQUIRES_ROLE_2_AS_A_UID: 4733, // "requires a role-2 as a"
  CAN_BY_DEFINITION_HAVE_ROLE_AS_A_UID: 5343, // "can by definition have a role as a"
  LOCATION_IN_TIME_UID: 4800, // "location in time"
  INVOLVEMENT_IN_OCCURRENCE_UID: 4767, // "involvement in an occurrence"
  OCCURS_DURING_UID: 1741, // "occurs during" or similar temporal relation
  TAKES_PLACE_IN_UID: 1260, // "takes place in" or similar spatial relation
} as const;

// Model type identifiers
export const OCCURRENCE_MODEL_TYPES = {
  KIND_OF_OCCURRENCE: "kind-of-occurrence",
  INDIVIDUAL_OCCURRENCE: "individual-occurrence",
  OCCURRENCE: "occurrence",
} as const;

// Default values
export const OCCURRENCE_DEFAULTS = {
  COLLECTION_UID: 500001,
  COLLECTION_NAME: "Generated Occurrences",
  LANGUAGE_UID: "910036", // English
  APPROVAL_STATUS: "proposed",
  START_UID: 9000000, // High number for new entities
} as const;
