/**
 * @fileoverview WebSocket Contracts - Shared API contracts and types for Relica services
 *
 * This package provides:
 * - Type-safe WebSocket message schemas
 * - Action constants for direct use as WebSocket topics
 * - Optional validation utilities for development
 * - Clean service boundaries with TypeScript safety
 *
 * @example
 * ```typescript
 * import { PrismActions, ValidationUtils } from '@relica/websocket-contracts';
 *
 * // Use action directly as WebSocket topic
 * const topic = PrismActions.GET_SETUP_STATUS; // 'setup/get-status'
 *
 * // Optional validation for debugging
 * const validation = ValidationUtils.validateBaseMessage(message);
 * if (validation.success) {
 *   // Message is valid
 * } else {
 *   console.error('Validation failed:', validation.error);
 * }
 * ```
 */

// Base message types
export * from "./base";

// Service-specific contracts
export * from "./services/prism";
export * from "./services/archivist";
export * from "./services/aperture";
export * from "./services/clarity";
export * from "./services/portal";
export * from "./services/nous";

// Simplified validation utilities
export * from "./validation";

// Utilities
export * from "./utils";

// Gateway base classes and error handling
// NOTE: Gateway exports are now in server.ts to avoid browser compatibility issues

export {
  PrismActions,
  PrismEvents,
  SetupStatusBroadcastEventSchema,
  type SetupStatusBroadcastEvent,
  type PrismEventType,
} from "./services/prism";

export {
  // Fact operations
  FactActions,
  FactEvents,
  type FactActionType,
  type FactEventType,
  type FactCreateMessage,
  type FactUpdateMessage,
  type FactDeleteMessage,
  type FactQueryMessage,
  type FactCreateRequest,
  type FactCreateResponse,
  type FactGetRequest,
  type FactGetResponse,
  type FactDeleteRequest,
  type FactDeleteResponse,
  type FactBatchGetRequest,
  type FactBatchGetResponse,
  type FactBatchGetMessage,
  type FactCountRequest,
  type FactCountResponse,
  type FactGetDefinitiveBatchRequest,
  type FactGetDefinitiveBatchResponse,
  type FactGetDefinitiveBatchMessage,

  // Search operations
  SearchActions,
  SearchEvents,
  type SearchActionType,
  type SearchEventType,
  type SearchMessage,
  type SearchGeneralRequest,
  type SearchGeneralResponse,

  // Concept operations
  ConceptActions,
  ConceptEvents,
  type ConceptActionType,
  type ConceptEventType,
  type ConceptMessage,
  type ConceptGetRequest,
  type ConceptGetResponse,
  type ConceptDeleteRequest,
  type ConceptDeleteResponse,

  // Query operations
  QueryActions,
  QueryEvents,
  type QueryActionType,
  type QueryEventType,
  type QueryMessage,

  // Kind operations
  KindActions,
  KindEvents,
  type KindActionType,
  type KindEventType,
  type KindMessage,

  // UID operations
  UIDActions,
  UIDEvents,
  type UIDActionType,
  type UIDEventType,
  type UIDMessage,

  // Definition operations
  DefinitionActions,
  DefinitionEvents,
  type DefinitionActionType,
  type DefinitionEventType,
  type DefinitionMessage,
  type DefinitionUpdateRequest,
  type DefinitionUpdateResponse,

  // Submission operations
  SubmissionActions,
  SubmissionEvents,
  type SubmissionActionType,
  type SubmissionEventType,
  type SubmissionMessage,
  type SubmissionSubmitRequest,
  type SubmissionSubmitResponse,

  // Validation operations
  ValidationActions,
  ValidationEvents,
  type ValidationActionType,
  type ValidationEventType,
  type ValidationMessage,

  // Lineage operations
  LineageActions,
  LineageEvents,
  type LineageActionType,
  type LineageEventType,
  type LineageQueryMessage,
  type LineageGetRequest,
  type LineageGetResponse,

  // Entity operations
  EntityActions,
  type EntityActionType,
  type EntityBatchResolveRequest,
  type EntityBatchResolveResponse,
  type EntityCategoryGetRequest,
  type EntityCategoryGetResponse,
  type EntityTypeGetRequest,
  type EntityTypeGetResponse,
  type EntityCollectionsGetRequest,
  type EntityCollectionsGetResponse,
  type EntityCollectionCreateRequest,
  type EntityCollectionCreateResponse,
  type EntityCollectionUpdateRequest,
  type EntityCollectionUpdateResponse,
  type EntityCollectionDeleteRequest,
  type EntityCollectionDeleteResponse,
  PullActions,
  type PullActionType,
  type PullFetchRequest,
  type PullFetchResponse,

  // Method runtime operations
  MethodActions,
  MethodEvents,
  type MethodActionType,
  type MethodEventType,
  type ParamDef,
  type MethodReturnEntry,
  type MethodInfo,
  type MethodInvokeRequest,
  type MethodInvokeResponse,
  type MethodListRequest,
  type MethodListResponse,
  type MethodResolveRequest,
  type MethodResolveResponse,
  type MethodDefinitionRecord,
  type DryRunResult,
  DryRunValidationSchema,
  type DryRunValidation,
  MAX_SCRIPT_STEPS,
  SCRIPT_REF,
  MethodScriptStepSchema,
  MethodScriptSchema,
  MethodDryRunScriptInputSchema,
  MethodDryRunScriptPayloadSchema,
  MethodDryRunScriptResultSchema,
  type MethodScriptStep,
  type MethodScript,
  type MethodDryRunScriptInput,
  type MethodDryRunScriptPayload,
  type MethodScriptStepResult,
  type MethodDryRunScriptResult,
} from "./services/archivist";

export {
  // Aperture operations
  ApertureActions,
  type EnvironmentGetRequest,
  type EnvironmentListRequest,
  type EnvironmentCreateRequest,
  type EnvironmentClearRequest,
  type SearchLoadTextRequest,
  type SearchLoadUidRequest,
  type SpecializationLoadFactRequest,
  type SpecializationLoadRequest,
  type EntityLoadRequest,
  type EntityUnloadRequest,
  type EntitySelectRequest,
  type EntityDeselectRequest,
  type EntityLoadMultipleRequest,
  type EntityUnloadMultipleRequest,
  type SubtypeLoadRequest,
  type SubtypeLoadConeRequest,
  type SubtypeUnloadConeRequest,
  type ClassificationLoadRequest,
  type ClassificationLoadFactRequest,
  type CompositionLoadRequest,
  type CompositionLoadInRequest,
  type ConnectionLoadRequest,
  type ConnectionLoadInRequest,
  type RelationRequiredRolesLoadRequest,
  type RelationRolePlayersLoadRequest,
  type ApertureResponse,
  type SuccessResponse,
  type ErrorResponse,
  type FactsLoadedEvent,
  type FactsUnloadedEvent,
  type EntitySelectedEvent,
  type EntityDeselectedEvent,
  type Fact,
  type Environment,
} from "./services/aperture";

export {
  // Portal user actions (viewfinder → portal)
  PortalUserActions,
  PortalSystemEvents,
  PortalActions,
  type PortalUserActionType,
  type PortalSystemEventType,
  type PortalCommunicationType,
  type SelectEntityRequest,
  type SelectFactRequest,
  type SelectNoneRequest,
  type LoadSpecializationHierarchyRequest,
  type LoadEntityRequest,
  type ClearEntitiesRequest,
  type LoadAllRelatedFactsRequest,
  type LoadSubtypesConeRequest,
  type UnloadEntityRequest,
  type UnloadSubtypesConeRequest,
  type DeleteEntityRequest,
  type DeleteFactRequest,
  type LoadEntitiesRequest,
  type UnloadEntitiesRequest,
  type GetSpecializationHierarchyRequest,
  type StandardResponse,
  // Portal system events (portal → viewfinder)
  type LoadedFactsEvent,
  type UnloadedFactsEvent,
  type SelectedEntityEvent,
  type SelectedFactEvent,
  type SelectedNoneEvent,
  type EntitiesClearedEvent,
  type StateInitializedEvent,
  type StateChangedEvent,
  type LoadedModelsEvent,
  type UnloadedModelsEvent,
  type UpdateCategoryDescendantsCacheEvent,
} from "./services/portal";

export {
  // Clarity operations
  ClarityActions,
  type ClarityActionType,
  type ModelGetRequest,
  type ModelBatchGetRequest,
  type KindGetRequest,
  type IndividualGetRequest,
  type NameGetRequest,
  type NameGetBatchRequest,
  type ModelGetResponse,
  type ModelBatchGetResponse,
  type KindGetResponse,
  type IndividualGetResponse,
  type NameGetResponse,
  type NameGetBatchResponse,
  type ClarityPullFetchRequest,
  type ClarityPullFetchResponse,
  type ClarityModelEvent,
  type ClarityIndividualEvent,

  // Session-based write-path contracts
  SessionActions,
  type SessionActionType,
  type ClientSessionEvent,
  type SessionEvent,
  type SetFieldEvent,
  type NextEvent,
  type SkipEvent,
  type PushChildEvent,
  type ReturnEvent,
  type BackEvent,
  type SessionInitRequest,
  type SessionInitResponse,
  type SessionEventRequest,
  type SessionEventResponse,
  type SessionCommitRequest,
  type SessionCommitResponse,
  type SessionAbortRequest,
  type SessionAbortResponse,
} from "./services/clarity";

export {
  // NOUS operations
  NOUSActions,
  NOUSEvents,
  type ProcessChatInputRequest,
  type GenerateResponseRequest,
  type PingRequest,
  type ChatResponse,
  type AIResponse,
  type PongResponse,
  type ChatReceiptAcknowledgment,
  type NOUSErrorResponse,
  type NOUSCallerAuth,
  type ChatErrorEvent,
  type ChatProgressEvent,
  type NOUSRequest,
  type NOUSResponse,
  ProcessChatInputRequestSchema,
  GenerateResponseRequestSchema,
  PingRequestSchema,
  ChatResponseSchema,
  ChatErrorEventSchema,
  ChatProgressEventSchema,
  NOUSCallerAuthSchema,
  AIResponseSchema,
  PongResponseSchema,
  ChatReceiptAcknowledgmentSchema,
  ErrorResponseSchema,
  EMBED_MAX_TEXTS_PER_REQUEST,
  NOUSEmbedRequestSchema,
  NOUSEmbedResponseSchema,
  type NOUSEmbedRequest,
  type NOUSEmbedResponse,
  NOUSJudgeItemSchema,
  NOUSJudgeRequestSchema,
  NOUSJudgementSchema,
  NOUSJudgeResponseSchema,
  type NOUSJudgeItem,
  type NOUSJudgeRequest,
  type NOUSJudgement,
  type NOUSJudgeResponse,
  PLACE_MAX_SPINE_ROWS,
  PLACE_MAX_FOUND,
  NOUSPlaceSpineRowSchema,
  NOUSPlaceConceptSchema,
  NOUSPlaceRequestSchema,
  NOUSPlacementSchema,
  NOUSPlaceResponseSchema,
  type NOUSPlaceSpineRow,
  type NOUSPlaceConcept,
  type NOUSPlaceRequest,
  type NOUSPlacement,
  type NOUSPlaceResponse,
} from "./services/nous";
