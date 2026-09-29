/**
 * Physical Object Domain Constants
 * Contains all UIDs and magic numbers used in physical object operations
 */

// Relation UIDs the individual writer and the readers use. The kind's
// definition model is KIND_DEFINITION_RELATIONS below (#1110).
export const PHYSICAL_OBJECT_RELATION_UIDS = {
  // Individual relations
  IS_INVOLVED_IN_UID: 4767, // "involvement in an occurrence" ("is involved in")
  IS_PART_OF_UID: 1190, // "assembly relation of a part in a whole individual physical object" ("is a part of")
  CONNECTION_UID: 1487, // "connection relation" (individual)
  CLASSIFICATION_UID: 1225, // "is classified as a"
  HAS_ASPECT_UID: 1727, // "possession of an aspect by an individual thing" ("has as aspect")

  // Kind relations the reader queries
  QUAL_ASP_REL_TYPE_UID: 2070, // "by definition being a possessor of a qualitative aspect"
  QUANT_ASP_REL_TYPE_UID: 5848, // "by definition being possessor of a qualitative intrinsic aspect"
  INTRN_ASP_REL_TYPE_UID: 5738, // "by definition being possessor of an intrinsic aspect"
  CAN_HAVE_ROLE_REL_TYPE_UID: 4714, // "conceptual playing of a role" ("can have a role as a")

  // Naming relations
  SYNONYM_UID: 1981, // "is a synonym of"
  CODE_UID: 1983, // "is a code for"
  ABBREVIATION_UID: 1982, // "is an abbreviation of"
  INVERSE_UID: 1986, // "is an inverse of"
} as const;

/**
 * The definition model of a kind of physical object (#1110): each relation
 * with the DB phrase the Kind of Physical Object form writes, role-1 on the
 * left. See docs/dev/modelling-expressions.md and MDR-002.
 */
export const KIND_DEFINITION_RELATIONS = {
  SPECIALIZATION: { uid: 1146, phrase: "is a specialization of" },
  // A value the form adds to an aspect kind (value > 1726 > aspect kind).
  QUALIFICATION: { uid: 1726, phrase: "is a qualification of" },
  DISCRIMINATING_ASPECT: {
    uid: 5652,
    phrase: "has subtypes that have as discriminating aspect a",
  },
  INTRINSIC_ASPECT: {
    uid: 5738,
    phrase: "has by definition as possible intrinsic aspect a",
  },
  ROLE_BY_DEFINITION: {
    uid: 5343,
    phrase: "can by definition have a role as a",
  },
  // Written possessed-aspect first, as the method and the library do.
  QUALIFIED_BY_DEFINITION: {
    uid: 5283,
    phrase: "is by definition qualified as",
  },
  PART_BY_DEFINITION: {
    uid: 5519,
    phrase: "is by definition a possible part of a",
  },
  INTENDED_FUNCTION: {
    uid: 5536,
    phrase: "is by definition intended to be suitable for a",
  },
} as const;

/** "intrinsic aspect" (⊂ role): the supertype of a kind's possessed aspects. */
export const INTRINSIC_ASPECT_UID = 4289;

// Default metadata values for generated facts
export const PHYSICAL_OBJECT_DEFAULTS = {
  APPROVAL_STATUS: "proposed",
} as const;

// Model type identifiers
export const PHYSICAL_OBJECT_MODEL_TYPES = {
  KIND_OF_PHYSICAL_OBJECT: "kind-of-physical-object",
  INDIVIDUAL_PHYSICAL_OBJECT: "individual-physical-object",
  PHYSICAL_OBJECT: "physical-object",
} as const;

// Temporary UID range for generated entities
export const TEMP_UID_START = 9000000;
