// Clarity WebSocket Service Contracts
// Semantic modeling operations - matches Clojure implementation

import type { FactValidationError } from "./archivist/facts";
import type { DeleteScope } from "./archivist/delete-scope";
import type { ModellingPayload } from "@relica/types";

// Re-export session event contracts (clarity/ subdirectory)
export * from "./clarity/session-events";

export const ClarityActions = {
  // Core model operations (from Clojure handlers)
  MODEL_GET: "clarity/model-get",
  MODEL_GET_BATCH: "clarity/model-get-batch",

  // Kind operations
  KIND_GET: "clarity/kind-get",

  // Individual operations
  INDIVIDUAL_GET: "clarity/individual-get",

  // Name retrieval operations
  NAME_GET: "clarity/name-get",
  NAME_GET_BATCH: "clarity/name-get-batch",

  // Definition retrieval operations (returns [target-uid, parent-uid, name, definition])
  DEFINITION_GET: "clarity/definition-get",
  DEFINITION_GET_BATCH: "clarity/definition-get-batch",

  // Classified models retrieval (for Sightcone integration)
  GET_CLASSIFIED_MODELS: "clarity/get-classified-models",

  // Location in time operations
  LOCATION_IN_TIME_GET: "clarity/location-in-time-get",

  // Pull API orchestration
  PULL_FETCH: "clarity/pull-fetch",

  // Scaffold API orchestration (transforms domain objects to facts without persistence)
  SCAFFOLD_FACTS: "clarity/scaffold-facts",

  // Persist API orchestration (persists scaffolded facts with upsert logic)
  PERSIST_DRAFTS: "clarity/persist-drafts",

  // Modelling operations (Phase 1 - Foundation & Infrastructure)
  PREVIEW_MODEL: "modelling/preview",
  PERSIST_FACTS: "modelling/persist-facts", // Direct persistence of pre-generated facts from preview
  // One payload previewed, checked and written on the server (#1261)
  SUBMIT_MODEL: "modelling/submit",

  // Modelling sessions (#1157); the same strings as SessionActions
  SESSION_INIT: "modelling/session-init",
  SESSION_EVENT: "modelling/session-event",
  SESSION_STATE: "modelling/session-state",
  SESSION_GET: "modelling/session-get",
  SESSION_LIST: "modelling/session-list",
  SESSION_LIST_PROCEDURES: "modelling/session-list-procedures",
  SESSION_COMMIT: "modelling/session-commit",
  SESSION_ABORT: "modelling/session-abort",
  SESSION_SUGGEST: "modelling/session-suggest",
  SESSION_SUGGESTIONS: "modelling/session-suggestions",
} as const;

export type ClarityActionType =
  (typeof ClarityActions)[keyof typeof ClarityActions];

// Request schemas matching Clojure handler expectations
export interface ModelGetRequest {
  uid: number; // Clojure handler expects :uid
  visibleCollections: number[];
}

export interface ModelBatchGetRequest {
  uids: number[]; // Clojure handler expects :uids array
  visibleCollections: number[];
}

export interface KindGetRequest {
  "kind-id": number; // Clojure handler expects :kind-id (note kebab-case)
}

export interface IndividualGetRequest {
  "individual-id": number; // Clojure handler expects :individual-id (note kebab-case)
}

export interface NameGetRequest {
  uid: number;
  visibleCollections: number[];
}

export interface NameGetBatchRequest {
  uids: number[];
  visibleCollections: number[];
}

export interface ClarityDefinitionGetRequest {
  uid: number;
  visibleCollections: number[];
}

export interface ClarityDefinitionGetBatchRequest {
  uids: number[];
  visibleCollections: number[];
}

export interface GetClassifiedModelsRequest {
  uid: number;
  visibleCollections: number[];
}

export interface LocationInTimeGetRequest {
  uid: number;
  visibleCollections: number[];
}

export interface ClarityPullFetchRequest {
  rootUid: number;
  spec: Record<string, any>;
  visibleCollections: number[];
}

// Base response interface matching Clojure response pattern
interface BaseResponse {
  success: boolean;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

// Response schemas matching Clojure handler responses
export interface ModelGetResponse extends BaseResponse {
  model?: any; // Clojure returns {:model sm}
}

export interface ModelBatchGetResponse extends BaseResponse {
  models?: any[]; // Clojure returns {:models models}
}

export interface KindGetResponse extends BaseResponse {
  model?: any; // Clojure returns {:model kind}
}

export interface IndividualGetResponse extends BaseResponse {
  model?: any; // Clojure returns {:model individual}
}

export interface NameGetResponse extends BaseResponse {
  data?: {
    uid: number;
    name: string;
  };
}

export interface NameGetBatchResponse extends BaseResponse {
  data?: {
    names: Array<{
      uid: number;
      name: string;
    }>;
  };
}

// Definition quad format: [target-entity-uid, parent-entity-uid, name, definition]
export type DefinitionQuad = [number, number, string, string];

export interface ClarityDefinitionGetResponse extends BaseResponse {
  data?: {
    definition: DefinitionQuad;
  };
}

export interface ClarityDefinitionGetBatchResponse extends BaseResponse {
  data?: {
    definitions: DefinitionQuad[];
  };
}

export interface GetClassifiedModelsResponse extends BaseResponse {
  models?: any[]; // Array of semantic models
}

export interface LocationInTimeGetResponse extends BaseResponse {
  model?: any; // IndividualPointInTime | IndividualPeriodOfTime
}

export interface ClarityPullFetchResponse extends BaseResponse {
  data?: {
    result: any;
  };
}

// Event types for real-time updates
export interface ClarityModelEvent {
  type: "model-updated" | "model-created" | "model-deleted";
  modelId: string;
  timestamp: number;
  data?: any;
}

export interface ClarityIndividualEvent {
  type: "individual-updated" | "individual-created" | "individual-deleted";
  individualId: string;
  timestamp: number;
  data?: any;
}

// Modelling operation contracts (Phase 1 - Foundation & Infrastructure)
// What a client sends. Portal adds the session's visibleCollections when it
// forwards the request to Clarity2 (#1103); a client's own claim is ignored.
/**
 * A model from a form that has not adopted a shared payload yet (#1106).
 * Clarity2 checks nothing about its shape.
 */
export interface UnadoptedModellingModel {
  modelType?: string;
  [key: string]: unknown;
}

export interface PreviewModelRequest {
  /**
   * An adopted form sends its shared payload (`@relica/types` modelling).
   * Clarity2 refuses one that doesn't match the schema its `modelType`
   * names; other models are unchecked until their form adopts one.
   */
  model: ModellingPayload | UnadoptedModellingModel;
}

export interface ModelValidationSummary {
  valid: boolean;
  errors?: string[];
  warnings?: string[];
}

/**
 * Archivist's verdict on a preview's facts (#1105): what fact:submitBatch
 * would say about them, from fact:validateBatch. `validationErrors[].index`
 * points into `preview.facts`. `unavailable` means the check could not run
 * (Archivist still decides at submit).
 */
export interface PreviewFactCheck {
  status: "checked" | "unavailable";
  valid?: boolean;
  message?: string;
  validationErrors: FactValidationError[];
}

export interface ModelPreview {
  modelType: string; // Detected model type (temporal-entity, physical-object, etc.)
  facts: any[]; // The facts a submit would persist
  validation?: ModelValidationSummary;
  factCheck?: PreviewFactCheck;
  /**
   * A hash of `facts` (#1261). Send it back as `previewKey` on submit to
   * refuse the submit if what it would write has changed since.
   */
  key?: string;
}

export interface PreviewModelResponse extends BaseResponse {
  data?: {
    preview: ModelPreview;
    validation?: ModelValidationSummary;
  };
}

/**
 * Submit one modelling payload (#1261): Clarity2 previews it on the server,
 * refuses on the same rules as session commit (the payload's validation
 * errors, no facts, or Archivist's dry run rejecting a fact; a dry run that
 * couldn't run doesn't refuse, Archivist decides at write), and otherwise
 * writes the facts as one batch. Clients send `{model, previewKey?}`;
 * Portal adds the rest from the session.
 */
export interface SubmitModelRequest {
  model: ModellingPayload | UnadoptedModellingModel;
  /** The `key` of the preview the caller reviewed: refuses if it changed. */
  previewKey?: string;
}

/** What Portal forwards to Clarity2. */
export interface SubmitModelPayload extends SubmitModelRequest {
  visibleCollections: number[];
  callerScope: DeleteScope;
  /** The session's username, stamped on every fact. */
  author: string;
}

/**
 * Every outcome is data, never an error, so a caller reads `outcome`:
 * - `written`: the facts are in the graph;
 * - `refused`: nothing was written, `reasons` says why;
 * - `uncertain`: the write didn't answer in time and may have happened.
 *   Look the new things up before submitting again: a second submit would
 *   make them twice.
 * Only a denial of the caller's access is an error (Portal: 403).
 */
export type SubmitModelResult =
  | {
      success: true;
      outcome: "written";
      preview: ModelPreview;
      facts: any[];
      factIds: number[];
    }
  | {
      success: false;
      outcome: "refused";
      message: string;
      reasons: string[];
      preview?: ModelPreview;
    }
  | { success: false; outcome: "uncertain"; message: string };

/** What an uncertain submit tells the person. */
export const SUBMIT_UNCERTAIN_MESSAGE =
  "The submit may or may not have been written: look the new things up before submitting again, or they would be made twice.";

// New PERSIST_FACTS operation - directly persists facts generated during preview
export interface PersistFactsRequest {
  facts: Array<{
    lh_object_uid: number;
    rel_type_uid: number;
    rh_object_uid: number;
    partial_definition?: string;
    collection_uid?: number;
    collection_name?: string;
    fact_uid?: number; // Optional - may be stub from preview
    [key: string]: any; // Allow additional metadata
  }>;
  options?: {
    collection?: string;
    returnFullFacts?: boolean; // If true, return complete fact objects, not just IDs
  };
}

export interface PersistFactsResponse extends BaseResponse {
  data?: {
    facts: Array<{
      fact_uid: number; // Persisted fact UID
      lh_object_uid: number;
      rel_type_uid: number;
      rh_object_uid: number;
      collection_uid?: number;
      collection_name?: string;
    }>;
    factIds: number[]; // Array of just the fact UIDs for convenience
    collection?: string;
  };
}
