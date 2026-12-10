export const ASPECT_RELATION_UIDS = {
  QUALITATIVE_ASPECT: "2070",
  QUANTITATIVE_ASPECT: "5848",
  INTRINSIC_ASPECT: "5738",
} as const;

// Category to spec mapping (from Clojure)
export const CATEGORY_TO_SPEC = {
  "physical object": "physical-object",
  aspect: "aspect",
  role: "role-kind",
  relation: "relation-kind",
  occurrence: "occurrence",
  state: "state",
} as const;

// Entity types
export const ENTITY_TYPES = {
  KIND: "kind",
  INDIVIDUAL: "individual",
  // A value: value > 1726 > kind, with no 1146 or 1225 (#1156)
  QUALIFICATION: "qualification",
} as const;

// Entity categories
export const ENTITY_CATEGORIES = {
  PHYSICAL_OBJECT: "physical object",
  ASPECT: "aspect",
  ROLE: "role",
  INFORMATION: "information",
  RELATION: "relation",
  OCCURRENCE: "occurrence",
  STATE: "state",
  ANYTHING: "anything",
} as const;
