/**
 * Relation Domain Constants
 * Contains all UIDs and magic numbers used in relation operations
 */

// The facts the Kind of Relation form writes (#1113,
// docs/dev/modelling-expressions.md). The new relation is always on the LH.
export const KIND_OF_RELATION_RELATIONS = {
  SPECIALIZATION: { uid: "1146", phrase: "is a specialization of" },
  // relation > 4731/4733 > role: a role the relation narrows on that side.
  REQUIRES_ROLE_1: { uid: "4731", phrase: "requires a role-1 as a" },
  REQUIRES_ROLE_2: { uid: "4733", phrase: "requires a role-2 as a" },
} as const;

// How a fact with the relation reads: "'phrase' > rel > relation", the
// phrase in lh_object_name, as the library stores them. These are the
// relation's alternative names: a synonym is a forward phrase.
export const RELATION_PHRASE_RELATIONS = {
  forward: { uid: "1981", phrase: "is a synonym of" },
  inverse: { uid: "1986", phrase: "is an inverse of" },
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
