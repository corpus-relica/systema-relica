// Fact Generation Types
// Extracted from modelling.service.ts for better organization and reusability

import type { PreviewFactCheck } from "@relica/websocket-contracts";

export interface Fact {
  lh_object_uid: number;
  lh_object_name?: string;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
  rh_object_name?: string;
  fact_uid?: string | null;
  collection_uid?: number;
  collection_name?: string;
  partial_definition: string;
  full_definition?: string;
  uom_uid?: number;
  uom_name?: string;
  language_uid?: string;
  language?: string;
  approval_status?: string;
  effective_from?: string;
  latest_update?: string;
  author?: string;
  reference?: string;
  remarks?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  missingFields?: string[];
  suggestions?: string[];
}

export interface FactGenerationOptions {
  preview: boolean;
  allowPartial: boolean;
  collection?: { uid: number; name: string };
  resolveNames?: boolean; // When true, resolve entity names from UIDs
  // The caller's collections, from Portal's session (#1103): the writers look
  // up entity names in them and refuse to look up without them
  visibleCollections?: number[];
}

export interface ValidationOptions {
  allowPartial: boolean;
}

export interface ModelPreview {
  modelType: string;
  facts: Fact[];
  validation: ValidationResult;
  // Archivist's verdict on `facts`, without writing them (#1105).
  factCheck?: PreviewFactCheck;
}

export interface ModelCreationResult {
  modelType: string;
  factIds: number[];
  modelId?: number;
  collection?: string;
}

export interface CreateOptions {
  skipValidation?: boolean;
  collection?: string;
}

// Model Type Enums
export enum ModelType {
  INFORMATION = "information",
  TEMPORAL_ENTITY = "temporal-entity",
  KIND_OF_PHYSICAL_OBJECT = "kind-of-physical-object",
  KIND_OF_ASPECT = "kind-of-aspect",
  KIND_OF_ROLE = "kind-of-role",
  KIND_OF_RELATION = "kind-of-relation",
  KIND_OF_OCCURRENCE = "kind-of-occurrence",
  INDIVIDUAL_PHYSICAL_OBJECT = "individual-physical-object",
  INDIVIDUAL_ASPECT = "individual-aspect",
  INDIVIDUAL_RELATION = "individual-relation",
  INDIVIDUAL_OCCURRENCE = "individual-occurrence",
  INDIVIDUAL_ANYTHING = "individual-anything",
  // Simple model types for Phase 3
  BINARY_FACT = "binary-fact",
  CLASSIFICATION = "classification",
  DATE = "date",
  COLLECTION = "collection",
  ASPECT = "aspect",
  ROLE = "role",
}

export enum TemporalType {
  POINT = "point",
  PERIOD = "period",
}

export interface NatureCategoryType {
  nature: "kind" | "individual";
  category:
    | "anything"
    | "physical-object"
    | "aspect"
    | "role"
    | "information"
    | "relation"
    | "state"
    | "occurrence";
}
