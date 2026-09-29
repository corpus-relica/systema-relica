/**
 * Aspect Domain Constants
 * Contains all UIDs and magic numbers used in aspect operations
 */

// Relation UIDs of the untyped path (Individual Aspect, #1118; Qualify
// Information, #1123). The Kind of Aspect form's are KIND_OF_ASPECT_RELATIONS.
export const ASPECT_RELATION_UIDS = {
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  QUANTIFIED_AS_UID: 5737, // "is by definition quantified on scale as equal to"
} as const;

/**
 * What the Kind of Aspect form writes (#1111), with the DB phrase, role-1 on
 * the left. See docs/dev/modelling-expressions.md.
 */
export const KIND_OF_ASPECT_RELATIONS = {
  SPECIALIZATION: { uid: 1146, phrase: "is a specialization of" },
  // A value of the new aspect kind (value > 1726 > aspect kind).
  QUALIFICATION: { uid: 1726, phrase: "is a qualification of" },
} as const;

// Model type identifiers
export const ASPECT_MODEL_TYPES = {
  KIND_OF_ASPECT: "kind-of-aspect",
  INDIVIDUAL_ASPECT: "individual-aspect",
} as const;

// Default values
export const ASPECT_DEFAULTS = {
  COLLECTION_UID: 500001,
  COLLECTION_NAME: "Default Collection",
  APPROVAL_STATUS: "proposed",
} as const;
