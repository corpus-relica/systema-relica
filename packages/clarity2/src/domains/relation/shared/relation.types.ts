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

/**
 * @deprecated Use KindOfRelation or IndividualRelation from @relica/types instead
 * This legacy interface is maintained only for backwards compatibility with UI forms
 * and will be removed in a future version.
 * 
 * Domain-specific UI helper types - stay local
 */
export interface RelationModel {
  name: string;
  definition: string;
  supertype: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  collection?: {
    uid: number;
    name: string;
  };
  isRealized: boolean;

  // Conceptual relation fields
  conceptualRequiredRole1?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  conceptualRequiredRole1Name?: string;
  conceptualRequiredRole1Definition?: string;
  conceptualRequiredRole1Supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  conceptualRequiredRole1RolePlayer?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };

  conceptualRequiredRole2?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  conceptualRequiredRole2Name?: string;
  conceptualRequiredRole2Definition?: string;
  conceptualRequiredRole2Supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  conceptualRequiredRole2RolePlayer?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };

  // Realized relation fields
  realizedRequiredRole1?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  realizedRequiredRole1Name?: string;
  realizedRequiredRole1Definition?: string;
  realizedRequiredRole1Supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  realizedRequiredRole1RolePlayer?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };

  realizedRequiredRole2?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  realizedRequiredRole2Name?: string;
  realizedRequiredRole2Definition?: string;
  realizedRequiredRole2Supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  realizedRequiredRole2RolePlayer?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };

  // Realization link
  conceptualRelation?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
}

export interface RelationRetrievalOptions {
  includeRoles?: boolean;
  includeRealizations?: boolean;
}
