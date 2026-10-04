import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

// Definition quad format: [target-entity-uid, parent-entity-uid, name, definition]
type DefinitionQuad = [number, number, string, string];

/**
 * DefinitionReader - Orchestrates definition retrieval operations
 *
 * This service handles the extraction of entity definitions from definitive facts.
 * It provides both single and batch definition retrieval capabilities.
 */
@Injectable()
export class DefinitionReader {
  private readonly logger = new Logger(DefinitionReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  /**
   * Get definition for a single entity UID
   */
  async getDefinition(
    uid: number,
    visibleCollections: number[],
  ): Promise<{ definition: DefinitionQuad }> {
    if (!uid || typeof uid !== "number") {
      throw new Error("Valid UID is required");
    }

    this.logger.debug(`Getting definition for UID: ${uid}`);

    try {
      const response = await this.archivistService.getDefinitiveFacts(
        uid,
        visibleCollections,
      );

      if (!response || response.length === 0) {
        const fallbackQuad: DefinitionQuad = [
          uid,
          0,
          `Entity ${uid}`,
          "No definition available",
        ];
        return { definition: fallbackQuad };
      }

      // Extract definition from the definitive facts
      const facts = Array.isArray(response) ? response : [response];

      let name = `Entity ${uid}`;
      let definition = "No definition available";
      let parentUid = 0; // Default to 0 if no parent found

      for (const fact of facts) {
        // Extract parent UID from rel_type_uid or lh_object_uid
        if (
          fact.rh_object_uid &&
          typeof fact.rh_object_uid === "number" &&
          fact.rh_object_uid !== uid
        ) {
          parentUid = fact.rh_object_uid;
        }

        // Extract name - prioritize rh_object_name (what this entity is)
        if (!name || name === `Entity ${uid}`) {
          if (fact.rh_object_name && fact.rh_object_name.trim() !== "") {
            name = fact.rh_object_name;
          } else if (fact.lh_object_name && fact.lh_object_name.trim() !== "") {
            name = fact.lh_object_name;
          }
        }

        // Extract definition - prioritize full_definition, then partial_definition
        if (fact.full_definition && fact.full_definition.trim() !== "") {
          definition = fact.full_definition.trim();
          break; // Full definition takes priority
        } else if (
          fact.partial_definition &&
          fact.partial_definition.trim() !== ""
        ) {
          definition = fact.partial_definition.trim();
        }
      }

      const definitionQuad: DefinitionQuad = [uid, parentUid, name, definition];
      return { definition: definitionQuad };
    } catch (error) {
      this.logger.error(`Failed to get definition for UID: ${uid}`, error);
      const fallbackQuad: DefinitionQuad = [
        uid,
        0,
        `Entity ${uid}`,
        "Error retrieving definition",
      ];
      return { definition: fallbackQuad };
    }
  }

  /**
   * Get definitions for multiple entity UIDs
   */
  async getDefinitionBatch(
    uids: number[],
    visibleCollections: number[],
  ): Promise<{ definitions: DefinitionQuad[] }> {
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

    this.logger.debug(`Getting definitions for ${uids.length} UIDs`);

    try {
      // Use the batch endpoint from Archivist
      const response = await this.archivistService.getDefinitiveFactsBatch(
        validUIDs,
        visibleCollections,
      );

      if (!response) {
        // Fallback to individual calls if batch fails
        this.logger.warn(
          "Batch request failed, falling back to individual calls",
        );
        const results = await Promise.all(
          validUIDs.map(async (uid) => {
            const result = await this.getDefinition(uid, visibleCollections);
            return result.definition;
          }),
        );
        return { definitions: results };
      }

      // Process batch results - response is directly the array from archivist
      const batchResults = Array.isArray(response) ? response : [response];
      const definitionResults: DefinitionQuad[] = [];

      for (const uid of validUIDs) {
        const batchResult = batchResults.find((result) => result.uid === uid);

        if (!batchResult || batchResult.facts.length === 0) {
          const fallbackQuad: DefinitionQuad = [
            uid,
            0,
            `Entity ${uid}`,
            "No definition available",
          ];
          definitionResults.push(fallbackQuad);
          continue;
        }

        // Extract definition from facts using same logic as getDefinition
        let name = `Entity ${uid}`;
        let definition = "No definition available";
        let parentUid = 0;

        for (const fact of batchResult.facts) {
          // Extract parent UID
          if (
            fact.rh_object_uid &&
            typeof fact.rh_object_uid === "number" &&
            fact.rh_object_uid !== uid
          ) {
            parentUid = fact.rh_object_uid;
          }

          // Extract name
          if (!name || name === `Entity ${uid}`) {
            if (fact.rh_object_name && fact.rh_object_name.trim() !== "") {
              name = fact.rh_object_name;
            } else if (
              fact.lh_object_name &&
              fact.lh_object_name.trim() !== ""
            ) {
              name = fact.lh_object_name;
            }
          }

          // Extract definition
          if (fact.full_definition && fact.full_definition.trim() !== "") {
            definition = fact.full_definition.trim();
            break;
          } else if (
            fact.partial_definition &&
            fact.partial_definition.trim() !== ""
          ) {
            definition = fact.partial_definition.trim();
          }
        }

        const definitionQuad: DefinitionQuad = [
          uid,
          parentUid,
          name,
          definition,
        ];
        definitionResults.push(definitionQuad);
      }

      return { definitions: definitionResults };
    } catch (error) {
      this.logger.error(`Failed to get definitions for UIDs: ${uids}`, error);

      // Return fallback definitions
      const fallbackDefinitions = validUIDs.map(
        (uid): DefinitionQuad => [
          uid,
          0,
          `Entity ${uid}`,
          "Error retrieving definition",
        ],
      );
      return { definitions: fallbackDefinitions };
    }
  }
}
