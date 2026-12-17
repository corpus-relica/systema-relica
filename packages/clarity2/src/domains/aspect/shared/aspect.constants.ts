/**
 * Aspect Domain Constants
 * Contains all UIDs and magic numbers used in aspect operations
 */

/**
 * What the Kind of Aspect form writes (#1111), with the DB phrase, role-1 on
 * the left. See docs/dev/modelling-expressions.md. An aspect of an
 * individual's relations are in domains/individual-aspect.ts (#1118).
 */
export const KIND_OF_ASPECT_RELATIONS = {
  SPECIALIZATION: { uid: "1146", phrase: "is a specialization of" },
  // Its values (value > 1726 > aspect kind) are written by qualification.ts.
} as const;

// Model type identifiers
export const ASPECT_MODEL_TYPES = {
  KIND_OF_ASPECT: "kind-of-aspect",
  INDIVIDUAL_ASPECT: "individual-aspect",
  QUALIFY_ASPECT: "qualify-aspect",
} as const;

// Default values
export const ASPECT_DEFAULTS = {
  APPROVAL_STATUS: "proposed",
} as const;
