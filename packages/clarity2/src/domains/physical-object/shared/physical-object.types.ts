/**
 * Physical Object Domain Types
 * Type definitions specific to physical object models
 */

// Import core types from @relica/types
export { 
  KindOfPhysicalObject, 
  IndividualPhysicalObject,
  // Re-export as PhysicalObjectModel for backwards compatibility
  // @deprecated Use KindOfPhysicalObject or IndividualPhysicalObject directly
} from "@relica/types";

import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../types/fact-generation.types";

// Re-export for convenience
export { Fact, ValidationResult, FactGenerationOptions, ModelType };

/**
 * @deprecated Use KindOfPhysicalObject or IndividualPhysicalObject from @relica/types instead
 * This legacy interface is maintained only for backwards compatibility with UI forms
 * and will be removed in a future version.
 * 
 * UI/Form helper interface - stays local as it's not a core semantic model
 * This interface handles complex aspect creation workflows in the UI
 */
export interface PhysicalObjectModel {
  uid: number | string;
  name: string;
  definition: string;
  supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  languageUid?: string;
  language?: string;
  languageCommunityUid?: string;
  languageCommunity?: string;
  collection?: {
    uid: number;
    name: string;
  };
  synonyms?: string[];
  abbreviations?: string[];
  codes?: string[];
  intrinsicAspects?: IntrinsicAspect[];
  part?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  func?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
}

export interface IntrinsicAspect {
  name?: string;
  definition?: string;
  existingIntrinsicAspect?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  supertypeIntrinsicAspect?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  conceptualAspect?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  existingQualificationOfConceptualAspect?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  newQualificationOfConceptualAspect?: {
    name: string;
    definition: string;
  };
}

export interface PhysicalObjectRetrievalOptions {
  includeAspects?: boolean;
  includeInvolvements?: boolean;
  includeParts?: boolean;
  includeConnections?: boolean;
  includeTotalities?: boolean;
}
