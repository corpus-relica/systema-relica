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
 * Classification Generation Service
 * Handles generation of classification facts (individual -> is_classified_as -> kind)
 * Part of Phase 3 simple model migrations
 */
@Injectable()
export class ClassificationWriter implements FactGenerator {
  private readonly logger = new Logger(ClassificationWriter.name);

  // Gellish relation UIDs
  private readonly IS_CLASSIFIED_AS = 1225;

  canHandle(modelType: string): boolean {
    return (
      modelType === ModelType.CLASSIFICATION || modelType === "classification"
    );
  }

  getSupportedTypes(): string[] {
    return [ModelType.CLASSIFICATION];
  }

  /**
   * Validate classification model
   */
  validateModel(model: any, options?: ValidationOptions): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Required fields validation
    if (!model.name || model.name.trim() === "") {
      errors.push("Individual name is required");
    }
    if (!model.kindUid) {
      errors.push("Kind UID is required");
    }
    if (!model.kindName || model.kindName.trim() === "") {
      errors.push("Kind name is required");
    }

    // Optional but recommended
    if (!model.definition || model.definition.trim() === "") {
      warnings.push("Definition is recommended for clarity");
    }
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
   * Generate classification fact
   */
  async generateFacts(
    model: any,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating classification fact", {
      preview: options?.preview,
      allowPartial: options?.allowPartial,
      name: model.name,
      kind: model.kindName,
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

    // Create the classification fact
    // Using UID 1 for new individuals (matches frontend pattern)
    const classificationFact: Fact = {
      ...baseFact,
      lh_object_uid: 1, // New individual gets UID 1
      lh_object_name: model.name,
      rel_type_uid: this.IS_CLASSIFIED_AS,
      rel_type_name: "is classified as",
      rh_object_uid: parseInt(model.kindUid),
      rh_object_name: model.kindName,
      partial_definition:
        model.definition || `${model.name} is a ${model.kindName}`,
      full_definition: model.definition
        ? `${model.name} is a ${model.kindName} ${model.definition}`
        : undefined,
    };

    facts.push(classificationFact);

    this.logger.debug("Generated 1 classification fact");
    return facts;
  }
}
