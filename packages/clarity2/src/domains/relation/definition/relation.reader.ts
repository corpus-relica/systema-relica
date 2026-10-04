import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRelation } from "../shared/relation.types";

/**
 * Relation Definition Reader
 * Handles retrieval operations for kinds of relations (types/classes)
 * Renamed from RelationRetrievalService as part of domains-first refactoring
 */
@Injectable()
export class RelationReader {
  private readonly logger = new Logger(RelationReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  /**
   * Retrieve kind of relation model
   */
  async retrieveKindOfRelationModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfRelation> {
    try {
      this.logger.debug(`Retrieving kind of relation model for UID: ${uid}`);

      // Get base entity model
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      // #841: resolve the relation's effective required roles (inherited up the
      // 1146 hierarchy) and attach as role kind UIDs. The viewfinder panel
      // resolves each UID to a name via its own secondary model query.
      const requiredRoles = await this.archivistService.getRequiredRoles(uid);

      return {
        ...baseModel,
        category: "relation",
        required_role1: requiredRoles.role1,
        required_role2: requiredRoles.role2,
        // TODO: Add remaining relation-specific properties from Clojure service:
        // - realized_relations: individual instances of this relation
        // - conceptual_relations: conceptual forms that this can realize
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of relation model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
