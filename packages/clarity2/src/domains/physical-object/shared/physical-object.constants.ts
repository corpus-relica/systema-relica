/**
 * Physical Object Domain Constants
 * Contains all UIDs and magic numbers used in physical object operations
 */

// Core relation UIDs for physical objects
export const PHYSICAL_OBJECT_RELATION_UIDS = {
  // Base relations
  ASPECT_UID: 1727, // "has as aspect" (individual)
  CAN_HAVE_ASPECT_UID: 2069, // "can have as aspect a" (kind)
  INVOLVEMENT_UID: 4648, // "can involve a" (kind)
  IS_INVOLVED_IN_UID: 4767, // "is involved in" (individual)
  IS_PART_OF_UID: 1190, // "is part of"
  CONNECTION_UID: 1487, // "connection relation" (individual)
  CAN_BE_CONNECTED_UID: 1407, // "can be connected to a" (kind)

  // Kind-specific relation UIDs (used by reader for querying)
  QUAL_ASP_REL_TYPE_UID: 2070, // "by definition being a possessor of a qualitative aspect"
  QUANT_ASP_REL_TYPE_UID: 5848, // "by definition being possessor of a qualitative intrinsic aspect"
  INTRN_ASP_REL_TYPE_UID: 5738, // "by definition being possessor of an intrinsic aspect"
  CAN_HAVE_ROLE_REL_TYPE_UID: 4714, // "can have a role as a"

  // Definition and naming relations
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  SYNONYM_UID: 1981, // "is a synonym of"
  CODE_UID: 1983, // "is a code for"
  ABBREVIATION_UID: 1982, // "is an abbreviation of"
  INVERSE_UID: 1986, // "is an inverse of"

  // Composition relations
  POSSIBLE_PART_UID: 5519, // "is by definition a possible part of a"
  CONCEPTUAL_COMPOSITION_UID: 1261, // "can have as part a"

  // Function relations
  INTENDED_FUNCTION_UID: 5536, // "has by definition as intended function a"

  // Intrinsic aspect relations
  HAS_INTRINSIC_ASPECT_UID: 5848, // "has by definition as intrinsic aspect a"
  IS_INTRINSIC_ASPECT_UID: 5848, // "is by definition an intrinsic aspect of a"
  DISTINGUISHING_ASPECT_UID: 5652, // "has subtypes that have as discriminating aspect a"
  IS_INTRINSIC_UID: 5817, // "is by definition an intrinsic"
  QUALIFIED_AS_UID: 5283, // "is by definition qualified as"
  QUALITATIVE_SUBTYPE_UID: 1726, // "is a qualitative subtype of"

  // Additional aspect and classification relations
  CLASSIFICATION_UID: 1225, // "is classified as a"
  POSSIBLE_ASPECT_UID: 1727, // "can have as aspect a"
  REQUIRED_ASPECT_UID: 4931, // "shall have as aspect a"
  HAS_ASPECT_UID: 1727, // "has as aspect"
  HAS_FUNCTION_UID: 5526, // "has as function a"
} as const;

// Default metadata values for generated facts
export const PHYSICAL_OBJECT_DEFAULTS = {
  LANGUAGE_UID: "910036",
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
