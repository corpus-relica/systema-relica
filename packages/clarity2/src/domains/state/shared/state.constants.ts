/**
 * State Domain Constants
 * Contains all UIDs used in state operations
 */

// A kind of state's alternative names (#1115): "'x' > rel > kind", the name
// in lh_object_name. Its specializations and defining aspects use the shared
// relations (kind-definition.ts, defining-aspect.ts).
export const KIND_OF_STATE_ALT_NAME_RELATIONS = {
  synonyms: { uid: "1981", phrase: "is a synonym of" },
  abbrevs: { uid: "1982", phrase: "is an abbreviation of" },
  codes: { uid: "1983", phrase: "is a code for" },
} as const;

// Model type identifiers
export const STATE_MODEL_TYPES = {
  KIND_OF_STATE: "kind-of-state",
  INDIVIDUAL_STATE: "individual-state",
} as const;

// An individual state (#1120): `object > 5448 > state`, object first (role-1
// 5450 adopter of state, played by physical objects), read with the
// relation's forward phrase.
export const BEING_IN_STATE = { uid: "5448", phrase: "is in state" } as const;

// Default values
export const STATE_DEFAULTS = {
  // Only the alternative names are proposed; Archivist stores the rest as
  // accepted, as for the other kind forms (#1110–#1114).
  APPROVAL_STATUS: "proposed",
} as const;
