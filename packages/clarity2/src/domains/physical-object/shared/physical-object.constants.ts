/**
 * Physical Object Domain Constants
 * Contains all UIDs and magic numbers used in physical object operations
 */

// Core relation UIDs for physical objects
export const PHYSICAL_OBJECT_RELATION_UIDS = {
  // Base relations
  ASPECT_UID: 1727, // "has as aspect"
  INVOLVEMENT_UID: 4648, // "involvement in an occurrence"
  IS_PART_OF_UID: 1190, // "is part of"
  CONNECTION_UID: 1487, // "connection relation"

  // Kind-specific relation UIDs
  QUAL_ASP_REL_TYPE_UID: 2070, // "by definition being a possessor of a qualitative aspect"
  QUANT_ASP_REL_TYPE_UID: 5848, // "by definition being possessor of a qualitative intrinsic aspect"
  INTRN_ASP_REL_TYPE_UID: 5738, // "by definition being possessor of an intrinsic aspect"
  CAN_HAVE_ROLE_REL_TYPE_UID: 4714, // "by definition being able to have a role"

  // Definition and naming relations
  SPECIALIZATION_UID: 1146, // "is a specialization of"
  SYNONYM_UID: 1981, // "is a synonym of"
  CODE_UID: 1983, // "is a code for"
  ABBREVIATION_UID: 1982, // "is an abbreviation for"
  INVERSE_UID: 1986, // "is an inverse for a term for an object"

  // Composition relations
  POSSIBLE_PART_UID: 5519, // "is by definition a possible part of a"

  // Function relations
  INTENDED_FUNCTION_UID: 5544, // "has by definition as intended function a"

  // Intrinsic aspect relations
  HAS_INTRINSIC_ASPECT_UID: 5848, // "has by definition as intrinsic aspect a"
  IS_INTRINSIC_ASPECT_UID: 5848, // "is by definition an intrinsic aspect of a"
  DISTINGUISHING_ASPECT_UID: 5652, // "has subtypes that have as distinguishing aspect a"
  IS_INTRINSIC_UID: 5817, // "is by definition an intrinsic"
  QUALIFIED_AS_UID: 5283, // "is by definition qualified as"
  QUALITATIVE_SUBTYPE_UID: 1726, // "is a qualitative subtype of"

  // Additional aspect and classification relations
  CLASSIFICATION_UID: 1225, // "is classified as a"
  POSSIBLE_ASPECT_UID: 1727, // "can have as aspect a"
  REQUIRED_ASPECT_UID: 4931, // "shall have as aspect a"
  HAS_ASPECT_UID: 1727, // "has as aspect"
  HAS_FUNCTION_UID: 5526, // "has as function a"

  IS_BY_DEFINITION_UID: 2070,
} as const;

// Model type identifiers
export const PHYSICAL_OBJECT_MODEL_TYPES = {
  KIND_OF_PHYSICAL_OBJECT: "kind-of-physical-object",
  INDIVIDUAL_PHYSICAL_OBJECT: "individual-physical-object",
  PHYSICAL_OBJECT: "physical-object",
} as const;

// Temporary UID range for generated entities
export const TEMP_UID_START = 9000000;
