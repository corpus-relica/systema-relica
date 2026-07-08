/**
 * Information Domain Types
 * Type definitions specific to information models (970002)
 */

// Import core types from @relica/types
export {
  KindOfInformation,
  IndividualInformation,
  InformationModel,
} from "@relica/types";

import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../types/fact-generation.types";

// Re-export for convenience
export { Fact, ValidationResult, FactGenerationOptions, ModelType };
