/**
 * Relation Domain Types
 * Type definitions specific to relation models
 */

// Import core types from @relica/types
export { KindOfRelation, IndividualRelation } from "@relica/types";

import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../types/fact-generation.types";

// Re-export for convenience
export { Fact, ValidationResult, FactGenerationOptions, ModelType };

export interface RelationRetrievalOptions {
  includeRoles?: boolean;
  includeRealizations?: boolean;
}
