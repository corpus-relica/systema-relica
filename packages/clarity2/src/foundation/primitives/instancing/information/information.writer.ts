import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../core/archivist/archivist.service";
import { resolveEntityNames } from "../../../../orchestration/definition/readers/entity-names";

import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../../types/fact-generation.types";

import { KindOfAspect } from "../../../../domains/aspect/shared/aspect.types";

/**
 * Information Generation Service
 * Handles fact generation for collection creation via Clarity2 pipeline
 */
@Injectable()
export class InformationWriter implements FactGenerator {
  private readonly logger = new Logger(InformationWriter.name);

  constructor(private readonly archivistService: ArchivistService) {}

  canHandle(modelType: string): boolean {
    return modelType === ModelType.INFORMATION;
  }

  getSupportedTypes(): string[] {
    return [ModelType.INFORMATION];
  }

  validateModel(model: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Information name is always required
    if (
      !model.name ||
      typeof model.name !== "string" ||
      model.name.trim().length === 0
    ) {
      errors.push("Information name is required");
    }

    // Description is optional but should be string if provided
    if (
      model.definitions[0] !== undefined &&
      model.definitions[0] !== null &&
      typeof model.definitions[0] !== "string"
    ) {
      warnings.push("Information description should be a string if provided");
    }

    const valid = errors.length === 0;

    return {
      valid,
      errors,
      warnings,
      missingFields: errors.length > 0 ? ["name"] : [],
      suggestions: valid
        ? [
            'Information will be created with classification under "collection of facts" (UID: 970178)',
          ]
        : [],
    };
  }

  async generateFacts(
    model: any,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating information facts", { model, options });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options), in the
    // caller's collections from the session, never the model's (#1103)
    const nameMap =
      options.resolveNames !== false
        ? await resolveEntityNames(
            this.archivistService,
            uidsToResolve,
            options?.visibleCollections,
          )
        : new Map<number, string>();

    const facts: Fact[] = [];
    const informationName = model.name.trim();
    const informationValue = model.definitions[0]
      ? model.definitions[0].trim()
      : "";
    const collectionUid = model.meta.collection;
    const collectionName = nameMap.get(collectionUid);

    // Generate a new UID for the information (in preview mode, use 1 for consistency)
    // In actual creation, the Archivist would assign a proper UID
    const informationUid = model.uid; //options?.preview ? 1 : 1;

    // Primary classification fact: Information -> is classified as -> information of facts
    const qualificationFact: Fact = {
      lh_object_uid: informationUid,
      lh_object_name: informationName,
      rel_type_uid: 1726, // "is classified as"
      rel_type_name: "is a qualification of",
      rh_object_uid: model.supertypes[0], //970002, // "information"
      rh_object_name: nameMap.get(model.supertypes[0]),
      collection_uid: collectionUid,
      collection_name: collectionName,
      partial_definition: "",
      full_definition: informationValue,
      approval_status: "proposed",
    };

    facts.push(qualificationFact);

    this.logger.debug("Generated information facts", {
      factCount: facts.length,
      informationName,
      informationUid,
    });

    return facts;
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: KindOfAspect): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfAspect & {};

      // Collect from supertypes
      uids.push(...(kindModel.supertypes || []));

      uids.push(kindModel.meta.collection as number);
    }

    // Return deduplicated array
    return [...new Set(uids)];
  }
}
