import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { DeleteScope } from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

@Injectable()
export class EntitiesService {
  private readonly logger = new Logger(EntitiesService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async resolveUIDs(uids: Uid[], visibleCollections?: Uid[]) {
    try {
      return await this.archivistClient.resolveUIDs(uids, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to resolve UIDs ${uids.join(", ")}:`, error);
      throw error;
    }
  }

  async getEntitiesMetadata(
    uids: Uid[],
    visibleCollections: Uid[],
    options: { depth?: boolean } = {},
  ) {
    return this.archivistClient.getEntitiesMetadata(
      uids,
      visibleCollections,
      options,
    );
  }

  async getEntityType(uid: Uid) {
    try {
      return await this.archivistClient.getEntityType(uid);
    } catch (error) {
      this.logger.error(`Failed to get entity type for uid ${uid}:`, error);
      throw error;
    }
  }

  async getEntityCategory(uid: Uid, visibleCollections?: Uid[]) {
    try {
      return await this.archivistClient.getEntityCategory(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(`Failed to get entity category for uid ${uid}:`, error);
      throw error;
    }
  }

  /**
   * The collections the caller can see; with their caller description,
   * Archivist marks each `writable` (#1102, #1312).
   */
  async getEntityCollections(
    visibleCollections?: Uid[],
    callerScope?: DeleteScope,
  ) {
    try {
      return await this.archivistClient.getEntityCollections(
        visibleCollections ? true : undefined,
        visibleCollections,
        callerScope,
      );
    } catch (error) {
      this.logger.error("Failed to get entity collections:", error);
      throw error;
    }
  }

  async deleteEntities(uids: Uid[], deleteScope: DeleteScope) {
    try {
      return await this.archivistClient.deleteEntities(uids, deleteScope);
    } catch (error) {
      this.logger.error(
        `Failed to delete entities with UIDs ${uids.join(", ")}:`,
        error,
      );
      throw error;
    }
  }

  async getSpecializationHierarchy(uid: Uid, visibleCollections?: Uid[]) {
    try {
      this.logger.debug(`Retrieving specialization hierarchy for UID: ${uid}`);
      return await this.archivistClient.getSpecializationHierarchy(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get specialization hierarchy for uid ${uid}:`,
        error,
      );
      throw error;
    }
  }
}
