/**
 * @fileoverview Archivist Service WebSocket Contracts
 *
 * Complete WebSocket API contracts for the Archivist service, which handles
 * knowledge graph operations, search, facts, concepts, and data management.
 */

// Delete scope (#1045)
export * from "./delete-scope";

// Fact operations
export * from "./facts";

// Search operations
export * from "./search";

// Resolve a mention to an existing thing (#1309)
export * from "./resolve";

// Suggest an existing supertype for a new concept (#1427)
export * from "./suggest-supertype";

// Concept operations
export * from "./concepts";

// Query operations
export * from "./query";

// Kind operations
export * from "./kinds";

// UID generation
export * from "./uids";

// Taxonomy cache administration (#1047)
export * from "./taxonomy";

// Entity embeddings backfill (#963)
export * from "./embeddings";

// Deletion events (#1050)
export * from "./deletion-events";

// Change events (#1377)
export * from "./change-events";

// After direct SQL: announce what changed (#951)
export * from "./touched";

// Dashboard stats (#1043)
export * from "./stats";

// Things cut off from "anything", and re-attaching them (#1397)
export * from "./reconcile";

// Changing the library on purpose (#1340)
export * from "./library-edits";

// Definition operations
export * from "./definition";

// Submission operations
export * from "./submission";

// Validation operations
export * from "./validation";

// Lineage operations
export * from "./lineage";

// Entity operations
export * from "./entities";

// Specialization operations
export * from "./specialization";
export * from "./pull";

// Method runtime operations
export * from "./method";

// Import actions to create combined object
import {
  FactActions,
  FactEvents,
  type FactActionType,
  type FactEventType,
} from "./facts";

import {
  SearchActions,
  SearchEvents,
  type SearchActionType,
  type SearchEventType,
} from "./search";

import {
  ConceptActions,
  ConceptEvents,
  type ConceptActionType,
  type ConceptEventType,
} from "./concepts";

import {
  QueryActions,
  QueryEvents,
  type QueryActionType,
  type QueryEventType,
} from "./query";

import {
  KindActions,
  KindEvents,
  type KindActionType,
  type KindEventType,
} from "./kinds";

import {
  UIDActions,
  UIDEvents,
  type UIDActionType,
  type UIDEventType,
} from "./uids";

import {
  DefinitionActions,
  DefinitionEvents,
  type DefinitionActionType,
  type DefinitionEventType,
} from "./definition";

import {
  SubmissionActions,
  SubmissionEvents,
  type SubmissionActionType,
  type SubmissionEventType,
} from "./submission";

import {
  ValidationActions,
  ValidationEvents,
  type ValidationActionType,
  type ValidationEventType,
} from "./validation";

import {
  LineageActions,
  LineageEvents,
  type LineageActionType,
  type LineageEventType,
} from "./lineage";

import {
  EntityActions,
  // EntityEvents, // Commented out due to conflict with ConceptEvents
  type EntityActionType,
  // type EntityEventType, // Commented out due to conflict with ConceptEvents
} from "./entities";

import {
  SpecializationActions,
  type SpecializationFactGetRequest,
  type SpecializationFactGetResponse,
  type SpecializationHierarchyGetRequest,
  type SpecializationHierarchyGetResponse,
} from "./specialization";

import {
  PullActions,
  type PullActionType,
  type PullFetchRequest,
  type PullFetchResponse,
} from "./pull";

import {
  MethodActions,
  MethodEvents,
  type MethodActionType,
  type MethodEventType,
} from "./method";

// Re-export commonly used action constants
export { FactActions, FactEvents, type FactActionType, type FactEventType };

export {
  SearchActions,
  SearchEvents,
  type SearchActionType,
  type SearchEventType,
};

export {
  ConceptActions,
  ConceptEvents,
  type ConceptActionType,
  type ConceptEventType,
};

export { QueryActions, QueryEvents, type QueryActionType, type QueryEventType };

export { KindActions, KindEvents, type KindActionType, type KindEventType };

export { UIDActions, UIDEvents, type UIDActionType, type UIDEventType };

export {
  DefinitionActions,
  DefinitionEvents,
  type DefinitionActionType,
  type DefinitionEventType,
};

export {
  SubmissionActions,
  SubmissionEvents,
  type SubmissionActionType,
  type SubmissionEventType,
};

export {
  ValidationActions,
  ValidationEvents,
  type ValidationActionType,
  type ValidationEventType,
};

export {
  LineageActions,
  LineageEvents,
  type LineageActionType,
  type LineageEventType,
};

export {
  EntityActions,
  // EntityEvents, // Commented out due to conflict with ConceptEvents
  type EntityActionType,
  // type EntityEventType, // Commented out due to conflict with ConceptEvents
};

export {
  SpecializationActions,
  type SpecializationFactGetRequest,
  type SpecializationFactGetResponse,
  type SpecializationHierarchyGetRequest,
  type SpecializationHierarchyGetResponse,
};

export {
  PullActions,
  type PullActionType,
  type PullFetchRequest,
  type PullFetchResponse,
};

export {
  MethodActions,
  MethodEvents,
  type MethodActionType,
  type MethodEventType,
};

// All Archivist actions combined
export const ArchivistActions = {
  // Facts
  ...FactActions,
  // Search
  ...SearchActions,
  // Concepts
  ...ConceptActions,
  // Query
  ...QueryActions,
  // Kinds
  ...KindActions,
  // UIDs
  ...UIDActions,
  // Definition
  ...DefinitionActions,
  // Submission
  ...SubmissionActions,
  // Validation
  ...ValidationActions,
  // Lineage
  ...LineageActions,
  // Entity
  ...EntityActions,
  // Specialization
  ...SpecializationActions,
  // Pull API
  ...PullActions,
  // Method runtime
  ...MethodActions,
} as const;
