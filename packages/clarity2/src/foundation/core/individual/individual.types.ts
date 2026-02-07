/**
 * Base types and interfaces for the Individual knowledge order
 *
 * The Individual order handles operations on specific instances of semantic entities,
 * as opposed to the Definition order which handles operations on kinds/types.
 */

/**
 * Base interface for all individual entity models
 */
export interface IndividualEntityModel {
  uid: number | string;
  name: string;
  kind?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  description?: string;
  alternativeNames?: string[];
  collection?: {
    uid?: number;
    name?: string;
  };
  languageUid?: number | string;
  language?: string;
  languageCommunityUid?: number | string;
  languageCommunity?: string;
}

/**
 * Base interface for individual reader services
 */
export interface IIndividualReader<T extends IndividualEntityModel> {
  /**
   * Retrieve an individual entity model by UID
   */
  retrieveIndividualModel(uid: number): Promise<T>;

  /**
   * List all individuals of a specific kind
   */
  listIndividualsOfKind?(kindUid: number): Promise<T[]>;

  /**
   * Search for individuals by name
   */
  searchIndividualsByName?(name: string): Promise<T[]>;
}

/**
 * Base interface for individual writer services
 */
export interface IIndividualWriter<T extends IndividualEntityModel> {
  /**
   * Create a new individual entity
   */
  createIndividual(model: T): Promise<T>;

  /**
   * Update an existing individual entity
   */
  updateIndividual(uid: number, model: Partial<T>): Promise<T>;

  /**
   * Delete an individual entity
   */
  deleteIndividual?(uid: number): Promise<void>;
}

/**
 * Base interface for individual validator services
 */
export interface IIndividualValidator<T extends IndividualEntityModel> {
  /**
   * Validate an individual entity model
   */
  validateIndividual(
    model: T,
    options?: { allowPartial?: boolean },
  ): ValidationResult;
}

/**
 * Standard validation result structure
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  missingFields?: string[];
  suggestions?: string[];
}

/**
 * Options for individual operations
 */
export interface IndividualOperationOptions {
  collection?: {
    uid?: number;
    name?: string;
  };
  preview?: boolean;
  allowPartial?: boolean;
}

/**
 * Base abstract class for individual reader services
 */
export abstract class BaseIndividualReader<T extends IndividualEntityModel>
  implements IIndividualReader<T>
{
  abstract retrieveIndividualModel(uid: number): Promise<T>;

  // Optional methods can have default implementations
  async listIndividualsOfKind(kindUid: number): Promise<T[]> {
    throw new Error("listIndividualsOfKind not implemented for this domain");
  }

  async searchIndividualsByName(name: string): Promise<T[]> {
    throw new Error("searchIndividualsByName not implemented for this domain");
  }
}

/**
 * Base abstract class for individual writer services
 */
export abstract class BaseIndividualWriter<T extends IndividualEntityModel>
  implements IIndividualWriter<T>
{
  abstract createIndividual(model: T): Promise<T>;
  abstract updateIndividual(uid: number, model: Partial<T>): Promise<T>;

  async deleteIndividual(uid: number): Promise<void> {
    throw new Error("deleteIndividual not implemented for this domain");
  }
}
