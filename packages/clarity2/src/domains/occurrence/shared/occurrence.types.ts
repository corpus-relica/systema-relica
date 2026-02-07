/**
 * Occurrence Domain Types
 * Type definitions specific to occurrence models
 * 
 * BREAKING CHANGE: Now using quintessential schemas from @relica/types
 * OccurrenceModel and InvolvementModel interfaces have been removed
 */

// Import quintessential schemas and types from @relica/types
import { 
  KindOfOccurrence, 
  IndividualOccurrence,
  KindOfOccurrenceSchema,
  IndividualOccurrenceSchema,
  OccurrenceModelSchema
} from '@relica/types';

// Re-export for convenience
export { 
  KindOfOccurrence, 
  IndividualOccurrence,
  KindOfOccurrenceSchema,
  IndividualOccurrenceSchema,
  OccurrenceModelSchema
};

// OccurrenceModel is a union type of the two
export type OccurrenceModel = KindOfOccurrence | IndividualOccurrence;

// Import fact generation types - these remain local for now
import { 
  Fact, 
  ValidationResult, 
  FactGenerationOptions, 
  ModelType 
} from '../../../types/fact-generation.types';

// Re-export fact generation types for convenience
export { 
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType
};

// Retrieval options remain the same
export interface OccurrenceRetrievalOptions {
  includeInvolvements?: boolean;
  includeTemporalContext?: boolean;
  includeLocationContext?: boolean;
}

// NOTE: Previous OccurrenceModel and InvolvementModel interfaces have been removed
// Use KindOfOccurrence and IndividualOccurrence from @relica/types instead