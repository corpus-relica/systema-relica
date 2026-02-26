/**
 * Relation Domain Constants
 * Contains all UIDs and magic numbers used in relation operations
 */

// Core relation UIDs for relations
export const RELATION_RELATION_UIDS = {
  // Base relations
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  REQUIRES_ROLE_1_AS_A_UID: 4731, // "requires a role-1 as a"
  REQUIRES_ROLE_2_AS_A_UID: 4733, // "requires a role-2 as a"
  CAN_HAVE_ROLE_AS_A_UID: 4714, // "can have a role as a"
  CAN_BE_REALIZATION_OF_A_UID: 5091, // "can be a realization of a"
} as const;

// Model type identifiers
export const RELATION_MODEL_TYPES = {
  KIND_OF_RELATION: "kind-of-relation",
  INDIVIDUAL_RELATION: "individual-relation",
  RELATION: "relation",
} as const;

// Default values
export const RELATION_DEFAULTS = {
  COLLECTION_UID: 500001,
  COLLECTION_NAME: "Generated Relations",
  LANGUAGE_UID: "910036", // English
  APPROVAL_STATUS: "proposed",
  START_UID: 9000000, // High number for new entities
} as const;
