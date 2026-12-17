import { Fact, FactGenerationOptions } from "../fact-generation.types";
import { Uid } from "@relica/types";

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
   * Check the model's content before previewing it, when the check needs
   * Archivist (e.g. the category of a picked entity). A writer that has it
   * is asked this instead of validateModel. The verdict travels with the
   * preview, and a form with a shared payload keeps Submit shut while it
   * lists errors (#1110).
   */
  checkModel?(
    model: any,
    options: { visibleCollections?: Uid[] },
  ): Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  }>;

  /**
   * Get supported model types
   */
  getSupportedTypes(): string[];
}
