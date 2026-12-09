/**
 * Role Domain Constants
 * Contains all UIDs and magic numbers used in role operations
 */

// The facts the Kind of Role form writes (#1112,
// docs/dev/modelling-expressions.md). The new role is always on the RH.
export const KIND_OF_ROLE_RELATIONS = {
  SPECIALIZATION: { uid: "1146", phrase: "is a specialization of" },
  // player > 5343 > role: the kind that by definition plays the role.
  PLAYER: { uid: "5343", phrase: "can by definition have a role as a" },
  // possessor > 5738 > role: for a role of an aspect ("pipe diameter").
  POSSESSOR: {
    uid: "5738",
    phrase: "has by definition as possible intrinsic aspect a",
  },
  // relation > 4731/4733 > role: a relation that requires the role.
  REQUIRES_ROLE_1: { uid: "4731", phrase: "requires a role-1 as a" },
  REQUIRES_ROLE_2: { uid: "4733", phrase: "requires a role-2 as a" },
} as const;

// Alternative names: "'x' > rel > role", the name in lh_object_name.
export const ROLE_ALT_NAME_RELATIONS = {
  synonyms: { uid: "1981", phrase: "is a synonym of" },
  abbrevs: { uid: "1982", phrase: "is an abbreviation of" },
  codes: { uid: "1983", phrase: "is a code for" },
} as const;

// Model type identifiers
export const ROLE_MODEL_TYPES = {
  KIND_OF_ROLE: "kind-of-role",
} as const;

// Default values
export const ROLE_DEFAULTS = {
  // Only the alternative names are proposed; Archivist stores the rest as
  // accepted, as for the other kind forms (#1110, #1111).
  APPROVAL_STATUS: "proposed",
} as const;
