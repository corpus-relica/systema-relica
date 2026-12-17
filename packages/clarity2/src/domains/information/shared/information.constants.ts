export const INFORMATION_UID = "970002";

export const INFORMATION_RELATION_UIDS = {
  INCLUDES_AS_INFORMATION: "5630",
  SUCCESSION: "1393",
  PRESENTATION: "4996",
  POSSESSION: "1727",
  ABOUT: "1273",
  ASSOCIATED_WITH: "5586",
  OUTPUT_OF: "4786",
  INPUT_TO: "4785",
  METHOD_FOR_INSTANCES: "2069",
  ABOUT_KIND: "5620",
} as const;

export const KIND_OF_INFORMATION_RELATIONS = {
  ABOUT: { uid: "5620", phrase: "is by definition information about a" },
} as const;

export const KIND_OF_INFORMATION_ALT_NAME_RELATIONS = {
  synonyms: { uid: "1981", phrase: "is a synonym of" },
  abbrevs: { uid: "1982", phrase: "is an abbreviation of" },
  codes: { uid: "1983", phrase: "is a code for" },
} as const;

export const PIECE_OF_INFORMATION_RELATIONS = {
  ABOUT: { uid: "1273", phrase: "is described by information" },
  DESCRIBED_IN: { uid: "5046", phrase: "is described in" },
  PRESENTATION: { uid: "4996", phrase: "is presenter of" },
} as const;

export const DEPICTION_RELATION_NAME = "is depicted in";

export const INFORMATION_MODEL_TYPES = {
  KIND_OF_INFORMATION: "kind-of-information",
  QUALIFY_INFORMATION: "qualify-information",
  PIECE_OF_INFORMATION: "piece-of-information",
} as const;

export const INFORMATION_DEFAULTS = {
  APPROVAL_STATUS: "proposed",
} as const;
