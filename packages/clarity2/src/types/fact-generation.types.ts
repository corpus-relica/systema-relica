// Fact Generation Types
// Extracted from modelling.service.ts for better organization and reusability

import type { PreviewFactCheck } from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

export interface Fact {
  lh_object_uid: Uid;
  lh_object_name?: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name?: string;
  fact_uid?: string | null;
  collection_uid?: Uid;
  collection_name?: string;
  partial_definition: string;
  full_definition?: string;
  uom_uid?: Uid;
  uom_name?: string;
  // Simultaneous cardinalities, "min,max" (max may be "n"): how many LH
  // members go with one RH member at the same time, and the reverse.
  lh_cardinalities?: string;
  rh_cardinalities?: string;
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
  collection?: { uid?: Uid | null; name: string }; // null: none picked (#31)
  resolveNames?: boolean; // When true, resolve entity names from UIDs
  // The caller's collections, from Portal's session (#1103): the writers look
  // up entity names in them and refuse to look up without them
  visibleCollections?: Uid[];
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
  // A hash of `facts`, for a submit to check against (#1261).
  key?: string;
}

// Model Type Enums
export enum ModelType {
  TEMPORAL_ENTITY = "temporal-entity",
  KIND_OF_PHYSICAL_OBJECT = "kind-of-physical-object",
  KIND_OF_ASPECT = "kind-of-aspect",
  KIND_OF_ROLE = "kind-of-role",
  KIND_OF_RELATION = "kind-of-relation",
  KIND_OF_OCCURRENCE = "kind-of-occurrence",
  KIND_OF_STATE = "kind-of-state",
  KIND_OF_INFORMATION = "kind-of-information",
  INDIVIDUAL_PHYSICAL_OBJECT = "individual-physical-object",
  INDIVIDUAL_ASPECT = "individual-aspect",
  INDIVIDUAL_OCCURRENCE = "individual-occurrence",
  INDIVIDUAL_STATE = "individual-state",
  INDIVIDUAL_ANYTHING = "individual-anything",
  // New values of an existing aspect kind (#1122) or information kind
  // (#1123), detected by the tag.
  QUALIFY_ASPECT = "qualify-aspect",
  QUALIFY_INFORMATION = "qualify-information",
  // A piece of information, a kind of information (#1121), detected by the
  // tag.
  PIECE_OF_INFORMATION = "piece-of-information",
  // Simple model types for Phase 3
  BINARY_FACT = "binary-fact",
  DATE = "date",
  NAME = "name",
  COLLECTION = "collection",
}

/**
 * The model types that carry no name of their own, so the gateway's "must
 * have a name" rule skips them, in both validators: Qualify Aspect's and
 * Qualify Information's rows carry the names (#1122, #1123), a temporal
 * entity is named from its times (#1126), a date from the date itself
 * (#1125), and a binary fact and a name make nothing new (#1124,
 * #1194: a name's `name` is the new name, not the model's). Their writers
 * check the rest.
 */
export const MODEL_TYPES_NAMED_BY_ROWS: readonly string[] = [
  ModelType.QUALIFY_ASPECT,
  ModelType.QUALIFY_INFORMATION,
  ModelType.TEMPORAL_ENTITY,
  ModelType.DATE,
  ModelType.BINARY_FACT,
  ModelType.NAME,
];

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
