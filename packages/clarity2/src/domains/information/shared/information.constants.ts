/**
 * Information Domain Constants
 *
 * information (970002) ⊂ aspect (790229) but is its own detected quintessential
 * category since #866; dedicated reader since #885.
 */

// Root kind UID for information (documents, notes, datasets, ...)
export const INFORMATION_UID = 970002;

export const INFORMATION_RELATION_UIDS = {
  // 5444 "is made up of" — includer-first: work > 5444 > version slice (#863)
  INCLUDES: 5444,
  // 1393 succession — successor-first: slice > 1393 > olderSlice (#863)
  SUCCESSION: 1393,
  // 4996 "presentation of information on physical object" — carrier-first:
  // carrier > 4996 > information (#865)
  PRESENTATION: 4996,
  // 1727 aspect possession — possessor-first: entity > 1727 > aspect
  POSSESSION: 1727,
} as const;

// Define Kind of Information (#1116): the kind's "about" facts and its
// alternative names. Its specializations and defining aspects use the shared
// relations (kind-definition.ts, defining-aspect.ts).
export const KIND_OF_INFORMATION_RELATIONS = {
  // 5620 by definition being qualitative information about objects of a
  // specified kind, written information first with the inverse phrase, the
  // way the library stores all 1,941 of its facts: "incident report is by
  // definition information about a incident". The roles put the subject
  // first (role-1 4516 conceptually described, role-2 4515 conceptually
  // provided); matching the library keeps one direction until #1146 settles
  // how reads handle it (#1116 D2, revised).
  ABOUT: { uid: 5620, phrase: "is by definition information about a" },
} as const;

// "'x' > rel > kind", the name in lh_object_name.
export const KIND_OF_INFORMATION_ALT_NAME_RELATIONS = {
  synonyms: { uid: 1981, phrase: "is a synonym of" },
  abbrevs: { uid: 1982, phrase: "is an abbreviation of" },
  codes: { uid: 1983, phrase: "is a code for" },
} as const;

// Model type identifiers
export const INFORMATION_MODEL_TYPES = {
  KIND_OF_INFORMATION: "kind-of-information",
  QUALIFY_INFORMATION: "qualify-information",
} as const;

// Default values
export const INFORMATION_DEFAULTS = {
  // Only the alternative names are proposed; Archivist stores the rest as
  // accepted, as for the other kind forms (#1110–#1115).
  APPROVAL_STATUS: "proposed",
} as const;
