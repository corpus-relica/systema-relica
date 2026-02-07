/**
 * Role Domain Types
 * Type definitions specific to role models
 */

// Import core types from @relica/types
export { 
  KindOfRole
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
 * @deprecated Use KindOfRole from @relica/types instead
 * This legacy interface is maintained only for backwards compatibility with UI forms
 * and will be removed in a future version.
 * 
 * Domain-specific UI helper types - stay local
 */
export interface RoleModel {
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
  definitiveRolePlayers?: RolePlayer[];
  possibleRolePlayers?: RolePlayer[];
  requiringRelations?: RequiringRelation[];
  languageUid?: string;
  language?: string;
}

export interface RolePlayer {
  lh_object_uid: number | string;
  lh_object_name: string;
}

export interface RequiringRelation {
  fact: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  roleIndex: 1 | 2; // Role-1 or Role-2
}

export interface RoleRetrievalOptions {
  includeRolePlayers?: boolean;
  includeRequiringRelations?: boolean;
}