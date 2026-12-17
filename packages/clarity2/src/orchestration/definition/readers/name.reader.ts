import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { resolveEntityNames } from "./entity-names";
import { currentDrafts } from "../../../foundation/core/drafts/draft-scope";
import { Uid, isUid } from "@relica/types";

/**
 * NameReader - Orchestrates name retrieval operations
 *
 * This service handles the extraction of entity names from definitive facts.
 * It provides both single and batch name retrieval capabilities.
 */
@Injectable()
export class NameReader {
  private readonly logger = new Logger(NameReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  /**
   * Names for the writers, in the caller's collections (#1103). Unlike
   * getNameBatch, which answers the name endpoint with "Entity N"
   * placeholders, this throws UnresolvedEntityError for a UID the caller
   * can't see and refuses a missing scope.
   */
  async resolveNames(
    uids: unknown[],
    visibleCollections: Uid[] | undefined,
  ): Promise<Map<Uid, string>> {
    const names = await resolveEntityNames(
      this.archivistService,
      uids,
      visibleCollections,
    );
    // A session's drafts (#1163) have temporary UIDs Archivist can't name;
    // their names come with the call.
    for (const [uid, draft] of currentDrafts() ?? []) {
      if (uids.includes(uid)) names.set(uid, draft.name);
    }
    return names;
  }

  /**
   * Get name for a single entity UID
   */
  async getName(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<{ uid: Uid; name: string }> {
    if (!isUid(uid)) {
      throw new Error(
        "Valid UID is required (a UID is text: digits, or # and a number)",
      );
    }

    this.logger.debug(`Getting name for UID: ${uid}`);

    try {
      const response = await this.archivistService.getDefinitiveFacts(
        uid,
        visibleCollections,
      );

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
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<{ names: { uid: Uid; name: string }[] }> {
    if (!Array.isArray(uids) || uids.length === 0) {
      throw new Error("Valid UIDs array is required");
    }

    // Every UID must be UID text (#31); Archivist refuses anything else.
    const validUIDs = uids.filter(isUid);
    if (validUIDs.length !== uids.length) {
      throw new Error(
        "All UIDs must be UIDs (text: digits, or # and a number)",
      );
    }

    this.logger.debug(`Getting names for ${uids.length} UIDs`);

    try {
      // Use the new batch endpoint from Archivist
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
          validUIDs.map(async (uid) => this.getName(uid, visibleCollections)),
        );
        return { names: results };
      }

      // Process batch results - response is directly the array from archivist
      const batchResults = Array.isArray(response) ? response : [response];
      const nameResults: { uid: Uid; name: string }[] = [];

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
}
