import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRole } from "../shared/role.types";

/**
 * Role Reader
 * Handles retrieval operations for role models (kinds only)
 * Renamed from RoleRetrievalService as part of domains-first refactoring
 * Note: Individual roles are intentionally omitted (as per Clojure service)
 */
@Injectable()
export class RoleReader {
  private readonly logger = new Logger(RoleReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  /**
   * Retrieve kind of role model
   */
  async retrieveKindOfRoleModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfRole> {
    try {
      this.logger.debug(`Retrieving kind of role model for UID: ${uid}`);

      // Get base entity model
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "role",
        // TODO: Add role-specific properties from Clojure service
        // Properties to add in future:
        // - definitive_role_players: entities that by definition have this role
        // - possible_role_players: entities that can have this role
        // - requiring_relations: relations that require this role
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of role model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  // Note: Individual roles are intentionally omitted (as per original Clojure service)
}
