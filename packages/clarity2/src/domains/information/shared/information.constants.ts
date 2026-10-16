/**
 * Information Domain Constants
 *
 * information (970002) ⊂ aspect (790229) but is its own detected quintessential
 * category since #866; dedicated reader since #885.
 */

// Root kind UID for information (documents, notes, datasets, ...)
export const INFORMATION_UID = 970002;

export const INFORMATION_RELATION_UIDS = {
  // 5444 "inclusion of information" — includer-first: whole > 5444 > piece;
  // a piece is a version only when 1393 says so (#1156)
  INCLUDES: 5444,
  // 5630 "inclusion of qualitative information in larger information" —
  // whole > 5630 "includes as information" > piece (role 1 is 1912's
  // conceptual includer): how a piece stored as a value is part of a larger
  // one (Part 4 §7.1.3; #1186)
  INCLUDES_AS_INFORMATION: 5630,
  // 1393 "is a next version of" — version-first: newer > 1393 > older (#863),
  // or edition > 1393 > the work, as the library's editions of standards
  SUCCESSION: 1393,
  // 4996 "presentation of information on physical object" — carrier-first:
  // carrier > 4996 > information (#865)
  PRESENTATION: 4996,
  // 1727 aspect possession — possessor-first: entity > 1727 > aspect; a
  // method definition the kind itself has (kind > 1727 > method, #779)
  POSSESSION: 1727,
  // 1273 "information about an individual thing" — subject-first: subject >
  // 1273 > information; read as its cone (5046, 5870 "is specified by", "is
  // depicted in"), plus 5586 "is associated with information" (#1233)
  ABOUT: 1273,
  ASSOCIATED_WITH: 5586,
  // occurrence > 4786 / 4785 > information: it is an output / input of it
  OUTPUT_OF: 4786,
  INPUT_TO: 4785,
  // kind > 2069 > method: instances of the kind have the method (#779)
  METHOD_FOR_INSTANCES: 2069,
  // information kind > 5620 > kind: by definition information about it,
  // information first as the library stores it (lore)
  ABOUT_KIND: 5620,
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

// The Information form (#1121): a piece of information is a kind of
// information, the Gellish way (Semantic Modeling in Formal English §8.3),
// written `info > 1726 > kind` like Qualify Information's values, plus what
// it is about and what it is presented on.
export const PIECE_OF_INFORMATION_RELATIONS = {
  // 1273 information about an individual thing, subject first: `subject >
  // R > info`, R this or under it; the form picks R (5046 by default) and
  // the fact reads with R's first forward phrase.
  ABOUT: { uid: 1273, phrase: "is described by information" },
  DESCRIBED_IN: { uid: 5046, phrase: "is described in" },
  // 4996 presentation of information on physical object, carrier first.
  PRESENTATION: { uid: 4996, phrase: "is presenter of" },
} as const;

// "is depicted in" (⊂ 5046) is Relica's own, so its UID differs per
// environment and it is found by name. It waits for file management, so the
// form refuses it for now.
export const DEPICTION_RELATION_NAME = "is depicted in";

// Model type identifiers
export const INFORMATION_MODEL_TYPES = {
  KIND_OF_INFORMATION: "kind-of-information",
  QUALIFY_INFORMATION: "qualify-information",
  PIECE_OF_INFORMATION: "piece-of-information",
} as const;

// Default values
export const INFORMATION_DEFAULTS = {
  // Only the alternative names are proposed; Archivist stores the rest as
  // accepted, as for the other kind forms (#1110–#1115).
  APPROVAL_STATUS: "proposed",
} as const;
