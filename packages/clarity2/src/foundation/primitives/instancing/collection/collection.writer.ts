import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../../types/fact-generation.types";

/**
 * Collection Generation Service
 * Handles fact generation for collection creation via Clarity2 pipeline
 * Part of Phase 3 simple model migrations
 */
@Injectable()
export class CollectionWriter implements FactGenerator {
  private readonly logger = new Logger(CollectionWriter.name);

  canHandle(modelType: string): boolean {
    return modelType === ModelType.COLLECTION || modelType === "collection";
  }

  getSupportedTypes(): string[] {
    return [ModelType.COLLECTION, "collection"];
  }

  validateModel(
    model: any,
    options?: { allowPartial?: boolean },
  ): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const { allowPartial = false } = options || {};

    // Collection name is always required
    if (
      !model.name ||
      typeof model.name !== "string" ||
      model.name.trim().length === 0
    ) {
      errors.push("Collection name is required");
    }

    // Description is optional but should be string if provided
    if (
      model.description !== undefined &&
      model.description !== null &&
      typeof model.description !== "string"
    ) {
      warnings.push("Collection description should be a string if provided");
    }

    // Collection object should be present for fact assignment
    if (!allowPartial && (!model.collection || !model.collection.uid)) {
      warnings.push(
        "Parent collection not specified - will use default collection",
      );
    }

    const valid = errors.length === 0;

    return {
      valid,
      errors,
      warnings,
      missingFields: errors.length > 0 ? ["name"] : [],
      suggestions: valid
        ? [
            'Collection will be created with classification under "collection of facts" (UID: 970178)',
          ]
        : [],
    };
  }

  async generateFacts(
    model: any,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating collection facts", { model, options });

    const facts: Fact[] = [];
    const collectionName = model.name.trim();
    const collectionDescription = model.description
      ? model.description.trim()
      : "";

    // Generate a new UID for the collection (in preview mode, use 1 for consistency)
    // In actual creation, the Archivist would assign a proper UID
    const collectionUid = options?.preview ? 1 : 1;

    // Primary classification fact: Collection -> is classified as -> collection of facts
    const classificationFact: Fact = {
      lh_object_uid: collectionUid,
      lh_object_name: collectionName,
      rel_type_uid: 1225, // "is classified as"
      rel_type_name: "is classified as",
      rh_object_uid: 970178, // "collection of facts"
      rh_object_name: "collection of facts",
      collection_uid: model.collection?.uid || 500001, // Parent collection or default
      collection_name: model.collection?.name || "Default Collection",
      partial_definition:
        collectionDescription || `${collectionName} is a collection`,
      full_definition:
        `${collectionName} is a collection of facts ${collectionDescription ? `(${collectionDescription})` : ""}`.trim(),
      language_uid: "910036", // English
      approval_status: "proposed",
    };

    facts.push(classificationFact);

    this.logger.debug("Generated collection facts", {
      factCount: facts.length,
      collectionName,
      collectionUid,
    });

    return facts;
  }
}
