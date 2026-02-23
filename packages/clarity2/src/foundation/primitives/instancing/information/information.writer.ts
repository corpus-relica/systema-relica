import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../core/archivist/archivist.service";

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

    // Batch resolve all names upfront (if enabled in options)
    const visibleCollections: number[] = model.visibleCollections || [];
    const nameMap =
      options.resolveNames !== false
        ? await this.resolveNames(uidsToResolve, visibleCollections)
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
      language_uid: "910036", // English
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

  async getName(uid: number, visibleCollections: number[]): Promise<{ uid: number; name: string }> {
    if (!uid || typeof uid !== "number") {
      throw new Error("Valid UID is required");
    }

    this.logger.debug(`Getting name for UID: ${uid}`);

    try {
      const response = await this.archivistService.getDefinitiveFacts(uid, visibleCollections);

      if (!response || response.length === 0) {
        return { uid, name: `Entity ${uid}` };
      }

      // Extract name from the definitive facts
      const facts = Array.isArray(response) ? response : [response];

      // Look for lh_object_name in any fact
      for (const fact of facts) {
        if (fact.lh_object_name && fact.lh_object_name.trim() !== "") {
          return { uid, name: fact.lh_object_name };
        }
      }

      return { uid, name: `Entity ${uid}` };
    } catch (error) {
      this.logger.error(`Failed to get name for UID: ${uid}`, error);
      return { uid, name: `Entity ${uid}` };
    }
  }

  /**
   * Get names for multiple entity UIDs
   */
  async getNameBatch(
    uids: number[],
    visibleCollections: number[],
  ): Promise<{ names: { uid: number; name: string }[] }> {
    if (!Array.isArray(uids) || uids.length === 0) {
      throw new Error("Valid UIDs array is required");
    }

    // Validate all UIDs are numbers
    const validUIDs = uids.filter(
      (uid) => typeof uid === "number" && !isNaN(uid),
    );
    if (validUIDs.length !== uids.length) {
      throw new Error("All UIDs must be valid numbers");
    }

    this.logger.debug(`Getting names for ${uids.length} UIDs`);

    try {
      // Use the new batch endpoint from Archivist
      const response =
        await this.archivistService.getDefinitiveFactsBatch(validUIDs, visibleCollections);

      if (!response) {
        // Fallback to individual calls if batch fails
        this.logger.warn(
          "Batch request failed, falling back to individual calls",
        );
        const results = await Promise.all(
          validUIDs.map(async (uid) => this.getName(uid, visibleCollections)),
        );
        return { names: results };
      }

      // Process batch results - response is directly the array from archivist
      const batchResults = Array.isArray(response) ? response : [response];
      const nameResults: { uid: number; name: string }[] = [];

      for (const uid of validUIDs) {
        const batchResult = batchResults.find((result) => result.uid === uid);

        if (
          !batchResult ||
          !batchResult.facts ||
          batchResult.facts.length === 0
        ) {
          nameResults.push({ uid, name: `Entity ${uid}` });
          continue;
        }

        // Extract lh_object_name from facts
        let extractedName = `Entity ${uid}`;

        for (const fact of batchResult.facts) {
          if (fact.lh_object_name && fact.lh_object_name.trim() !== "") {
            extractedName = fact.lh_object_name;
            break;
          }
        }

        nameResults.push({ uid, name: extractedName });
      }

      return { names: nameResults };
    } catch (error) {
      this.logger.error(`Failed to get names for UIDs: ${uids}`, error);

      // Return fallback names
      const fallbackNames = validUIDs.map((uid) => ({
        uid,
        name: `Entity ${uid}`,
      }));
      return { names: fallbackNames };
    }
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

  /**
   * Batch resolve entity names from UIDs
   */
  private async resolveNames(uids: number[], visibleCollections: number[]): Promise<Map<number, string>> {
    if (!uids || uids.length === 0) {
      return new Map();
    }

    try {
      this.logger.debug(`Resolving names for ${uids.length} UIDs`);
      const response = await this.getNameBatch(uids, visibleCollections);
      const nameMap = new Map<number, string>();

      response.names.forEach((item) => {
        nameMap.set(item.uid, item.name);
      });

      this.logger.debug(`Successfully resolved ${nameMap.size} names`);
      return nameMap;
    } catch (error) {
      this.logger.warn("Failed to resolve names, using placeholders", error);
      return new Map();
    }
  }
}
