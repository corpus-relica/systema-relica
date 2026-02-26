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
  async retrieveKindOfRelationModel(uid: number, visibleCollections: number[] = []): Promise<KindOfRelation> {
    try {
      this.logger.debug(`Retrieving kind of relation model for UID: ${uid}`);

      // Get base entity model
      const baseModel =
        await this.entityModelService.retrieveKindOfEntityModel(uid, visibleCollections);

      return {
        ...baseModel,
        category: "relation",
        // TODO: Add relation-specific properties from Clojure service
        // Properties to add in future:
        // - required_roles: roles required by this relation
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
