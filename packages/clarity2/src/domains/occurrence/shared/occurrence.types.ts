/**
 * Occurrence Domain Types
 * Type definitions specific to occurrence models
 */

// The read models from @relica/types
import { KindOfOccurrence, IndividualOccurrence } from "@relica/types";

export { KindOfOccurrence, IndividualOccurrence };

// Import fact generation types - these remain local for now
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../types/fact-generation.types";

// Re-export fact generation types for convenience
export { Fact, ValidationResult, FactGenerationOptions, ModelType };

// Retrieval options remain the same
export interface OccurrenceRetrievalOptions {
  includeInvolvements?: boolean;
  includeTemporalContext?: boolean;
  includeLocationContext?: boolean;
}
