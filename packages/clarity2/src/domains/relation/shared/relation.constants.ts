/**
 * Relation Domain Constants
 * Contains all UIDs and magic numbers used in relation operations
 */

// The facts the Kind of Relation form writes (#1113,
// docs/dev/modelling-expressions.md). The new relation is always on the LH.
export const KIND_OF_RELATION_RELATIONS = {
  SPECIALIZATION: { uid: "1146", phrase: "is a specialization of" },
  // relation > 5944/5945 > role (Gellish 2020, #16): a role the relation narrows on that side.
  REQUIRES_ROLE_1: { uid: "5944", phrase: "has by definition as first role a" },
  REQUIRES_ROLE_2: {
    uid: "5945",
    phrase: "has by definition as second role a",
  },
} as const;

// How a fact with the relation reads: "'phrase' > rel > relation", the
// phrase in lh_object_name, as Gellish 2020 stores them (#17): a base phrase
// (6066) reads role 1 first, an inverse phrase (1986) role 2 first. Each is
// written with the phrase the library records for it.
export const RELATION_PHRASE_RELATIONS = {
  forward: { uid: "6066", phrase: "is a base phrase for" },
  inverse: { uid: "1986", phrase: "is an inverse phrase for" },
} as const;

// Model type identifiers
export const RELATION_MODEL_TYPES = {
  KIND_OF_RELATION: "kind-of-relation",
} as const;

// Default values
export const RELATION_DEFAULTS = {
  // Only the phrases are proposed; Archivist stores the rest as accepted, as
  // for the other kind forms' alternative names (#1110–#1112).
  APPROVAL_STATUS: "proposed",
} as const;
