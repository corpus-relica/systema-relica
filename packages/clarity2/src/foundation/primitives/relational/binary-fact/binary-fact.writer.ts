import { Injectable, Logger } from "@nestjs/common";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ValidationOptions,
  ModelType,
} from "../../../../types/fact-generation.types";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";

/**
 * Binary Fact Generation Service
 * Handles generation of simple binary facts (lh_object -> rel_type -> rh_object)
 * Part of Phase 3 simple model migrations
 */
@Injectable()
export class BinaryFactWriter implements FactGenerator {
  private readonly logger = new Logger(BinaryFactWriter.name);

  canHandle(modelType: string): boolean {
    return modelType === ModelType.BINARY_FACT || modelType === "binary-fact";
  }

  getSupportedTypes(): string[] {
    return [ModelType.BINARY_FACT];
  }

  /**
   * Validate binary fact model
   */
  validateModel(model: any, options?: ValidationOptions): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Support both snake_case (preferred) and camelCase for backward compatibility
    const lhObject = model.lh_object || model.lhObject;
    const relType = model.rel_type || model.relType;
    const rhObject = model.rh_object || model.rhObject;

    // Required fields validation
    if (!lhObject || !lhObject.lh_object_uid) {
      errors.push("Left-hand object UID is required");
    }
    if (!lhObject || !lhObject.lh_object_name) {
      errors.push("Left-hand object name is required");
    }
    if (!relType || !relType.lh_object_uid) {
      errors.push("Relation type UID is required");
    }
    if (!relType || !relType.lh_object_name) {
      errors.push("Relation type name is required");
    }
    if (!rhObject || !rhObject.lh_object_uid) {
      errors.push("Right-hand object UID is required");
    }
    if (!rhObject || !rhObject.lh_object_name) {
      errors.push("Right-hand object name is required");
    }

    // Collection validation (optional but recommended)
    if (!model.collection || !model.collection.uid) {
      warnings.push("Collection is recommended for fact organization");
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Generate binary fact
   */
  async generateFacts(
    model: any,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating binary fact", {
      preview: options?.preview,
      allowPartial: options?.allowPartial,
    });

    const facts: Fact[] = [];

    // Generate base fact template
    const date = new Date();
    const formattedDate = date.toISOString().slice(0, 10);

    const baseFact: Partial<Fact> = {
      language_uid: "910036",
      language: "English",
      fact_uid: null,
      approval_status: "proposed",
      effective_from: formattedDate,
      latest_update: formattedDate,
      author: "anonymous",
      reference: "Corpus Relica Generalis",
      collection_uid: options?.collection?.uid || model.collection?.uid,
      collection_name: options?.collection?.name || model.collection?.name,
    };

    // Support both snake_case (preferred) and camelCase for backward compatibility
    const lhObject = model.lh_object || model.lhObject;
    const relType = model.rel_type || model.relType;
    const rhObject = model.rh_object || model.rhObject;

    // Create the binary fact
    const binaryFact: Fact = {
      ...baseFact,
      lh_object_uid: parseInt(lhObject.lh_object_uid),
      lh_object_name: lhObject.lh_object_name,
      rel_type_uid: parseInt(relType.lh_object_uid),
      rel_type_name: relType.lh_object_name,
      rh_object_uid: parseInt(rhObject.lh_object_uid),
      rh_object_name: rhObject.lh_object_name,
      partial_definition: `${lhObject.lh_object_name} ${relType.lh_object_name} ${rhObject.lh_object_name}`,
    };

    facts.push(binaryFact);

    this.logger.debug("Generated 1 binary fact");
    return facts;
  }
}
