/**
 * Physical Object Domain Constants
 * Contains all UIDs and magic numbers used in physical object operations
 */

import {
  DEFINING_ASPECT_RELATIONS,
  INTRINSIC_ASPECT_UID,
} from "../../defining-aspect";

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
  QUALIFIED_BY_DEFINITION_UID: 5283, // "by definition being a qualification of an intrinsic aspect" ("is by definition qualified as"), aspect first

  // Naming relations
  SYNONYM_UID: 1981, // "is a synonym of"
  CODE_UID: 1983, // "is a code for"
  ABBREVIATION_UID: 1982, // "is an abbreviation of"
} as const;

/**
 * The definition model of a kind of physical object (#1110): each relation
 * with the DB phrase the Kind of Physical Object form writes, role-1 on the
 * left. See docs/dev/modelling-expressions.md and MDR-002.
 */
export const KIND_DEFINITION_RELATIONS = {
  // 1146 and the defining aspects' relations, shared with Kind of
  // Occurrence (#1114).
  ...DEFINING_ASPECT_RELATIONS,
  PART_BY_DEFINITION: {
    uid: 5519,
    phrase: "is by definition a possible part of a",
  },
  INTENDED_FUNCTION: {
    uid: 5536,
    phrase: "is by definition intended to be suitable for a",
  },
} as const;

/**
 * What an individual physical object is written with (#1117), besides its
 * classification and its aspects (domains/individual.ts and
 * domains/individual-aspect.ts). An involvement is written occurrence
 * first, `occurrence > R > object`, with R under INVOLVEMENT and its first
 * forward phrase; composition is part first. See
 * docs/dev/modelling-expressions.md.
 */
export const INDIVIDUAL_RELATIONS = {
  PART_OF: { uid: 1190, phrase: "is a part of" },
  /** "involvement in an occurrence": the involvement relations' root. */
  INVOLVEMENT: { uid: 4767, phrase: "is involved in" },
  /** "involvement as participant", the involvement a row starts with. */
  PARTICIPANT: { uid: 5644, phrase: "has as participant" },
  /** "involvement as place of occurrence": the occurrence's, not here (#1119). */
  PLACE_OF_OCCURRENCE: { uid: 5083, phrase: "has as place of occurrence" },
} as const;

export { INTRINSIC_ASPECT_UID };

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
