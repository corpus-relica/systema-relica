import { Fact, FactGenerationOptions } from "../fact-generation.types";

/**
 * Interface for fact generators following strategy pattern
 */
export interface FactGenerator {
  /**
   * Check if this generator can handle the given model type
   */
  canHandle(modelType: string): boolean;

  /**
   * Generate facts from the model
   */
  generateFacts(model: any, options?: FactGenerationOptions): Promise<Fact[]>;

  /**
   * Validate model before fact generation
   */
  validateModel?(
    model: any,
    options?: { allowPartial?: boolean },
  ): {
    valid: boolean;
    errors: string[];
    warnings: string[];
  };

  /**
   * Get supported model types
   */
  getSupportedTypes(): string[];
}
