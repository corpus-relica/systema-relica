// "Relica method definition" meta-ontology UIDs
// See ADR: docs/dev/ADR/025-method-definition-meta-ontology.md

export const RELICA_METHOD_DEFINITION_KIND_UID = "1000000767";

export const METHOD_KIND_UID = "911621";

// Wiring relations for method → kind binding:
// - 2069 for instance methods (type-level: "instances of this kind can have this method")
// - 1727 for static methods (direct: "this kind itself has this method")
export const INSTANCE_METHOD_WIRING_REL_UID = "2069";
export const STATIC_METHOD_WIRING_REL_UID = "1727";
