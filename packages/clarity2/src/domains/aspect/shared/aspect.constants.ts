/**
 * Aspect Domain Constants
 * Contains all UIDs and magic numbers used in aspect operations
 */

// Core relation UIDs for aspects
export const ASPECT_RELATION_UIDS = {
  // Base relations
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  QUALIFICATION_UID: 1726, // "is a qualification of"
  CAN_HAVE_ASPECT_UID: 2069, // "can have as aspect a"

  // Quantification relations
  QUANTIFIED_AS_UID: 5737, // "is by definition quantified on scale as equal to"
} as const;

// Model type identifiers
export const ASPECT_MODEL_TYPES = {
  KIND_OF_ASPECT: "kind-of-aspect",
  INDIVIDUAL_ASPECT: "individual-aspect",
  ASPECT: "aspect",
} as const;

// Temporary UID range for generated entities
export const TEMP_UID_START = 9000000;

// Default values
export const ASPECT_DEFAULTS = {
  COLLECTION_UID: 500001,
  COLLECTION_NAME: "Default Collection",
  LANGUAGE_UID: "910036", // English
  APPROVAL_STATUS: "proposed",
} as const;
