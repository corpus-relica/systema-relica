/**
 * Aspect Domain Types
 * Type definitions specific to aspect models
 */

// Import core types from @relica/types
export { 
  KindOfAspect,
  IndividualAspect,
  PointInTimeIndividualAspect,
  PeriodInTimeIndividualAspect
} from '@relica/types';

import { 
  Fact, 
  ValidationResult, 
  FactGenerationOptions, 
  ModelType 
} from '../../../types/fact-generation.types';

// Re-export for convenience
export { 
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType
};

/**
 * @deprecated Use KindOfAspect or IndividualAspect from @relica/types instead
 * This legacy interface is maintained only for backwards compatibility with UI forms
 * and will be removed in a future version.
 * 
 * Domain-specific UI helper types - stay local
 * This is a UI form model, not a core semantic model
 */
export interface AspectModel {
  name: string;
  definition: string;
  supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  collection?: {
    uid: number;
    name: string;
  };
  possessors?: Possessor[];
  qualifications?: Qualification[];
  languageUid?: string;
  language?: string;
}

export interface Possessor {
  lh_object_uid: number | string;
  lh_object_name: string;
}

export interface Qualification {
  name: string;
  value?: number | string;
  uom?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
}

export interface AspectRetrievalOptions {
  includePossessors?: boolean;
  includeQualifications?: boolean;
}