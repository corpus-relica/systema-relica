import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualRelation } from "../shared/relation.types";

/**
 * Relation Individual Reader Service
 *
 * Handles retrieval operations for individual relations.
 * Individual relations are specific instances of relationships between entities
 * (e.g., "John owns his red car") as opposed to kinds of relations
 * (e.g., "ownership" as a relation type).
 */
@Injectable()
export class RelationIndividualReader {
  private readonly logger = new Logger(RelationIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Retrieve individual relation model
   * Migrated from RelationReader
   *
   * @param uid - The UID of the individual relation
   * @returns Individual relation model with all properties
   */
  async retrieveIndividualRelationModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualRelation> {
    try {
      this.logger.debug(`Retrieving individual relation model for UID: ${uid}`);

      // Get base individual entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // Get role players (entities playing roles in this relation instance)
      const rolePlayersResult = await this.archivistService.getRelatedFacts(
        uid,
        4714, // has as role player
        visibleCollections,
      );
      const _rolePlayers = rolePlayersResult.map((fact: any) => ({
        roleUid: fact.rh_object_uid,
        playerUid: fact.lh_object_uid,
        playerName: fact.lh_object_name,
      }));

      // Get the conceptual relation this realizes (if any)
      const realizedFromResult = await this.archivistService.getRelatedFacts(
        uid,
        1775, // is realized from
        visibleCollections,
      );
      const _realizedFrom =
        realizedFromResult.length > 0
          ? {
              uid: realizedFromResult[0].rh_object_uid,
              name: realizedFromResult[0].rh_object_name,
            }
          : null;

      // Get temporal context of this relation instance
      const _temporalContext =
        await this.individualBaseService.retrieveIndividualTemporalContext(
          uid,
          visibleCollections,
        );

      // Get spatial context of this relation instance
      const _spatialContext =
        await this.individualBaseService.retrieveIndividualSpatialContext(
          uid,
          visibleCollections,
        );

      return {
        ...baseModel,
        category: "relation",
        // Individual relation-specific properties
        // role_players: rolePlayers,
        // realized_from: realizedFrom,
        // temporal_context: temporalContext,
        // spatial_context: spatialContext,
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual relation model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * List all individual relations of a specific kind
   *
   * @param kindUid - The UID of the kind of relation
   * @returns Array of individual relation models
   */
  async listIndividualRelationsOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualRelation[]> {
    try {
      this.logger.debug(`Listing individual relations of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      // Retrieve full models for each individual
      const relationModels = await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualRelationModel(ind.uid, visibleCollections),
        ),
      );

      return relationModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual relations of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual relation
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual relation
   */
  async isIndividualRelation(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<boolean> {
    try {
      // First check if it's an individual
      const isIndividual = await this.individualBaseService.isIndividual(
        uid,
        visibleCollections,
      );
      if (!isIndividual) {
        return false;
      }

      // Then check if its kind is a relation type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has relation (2850) as a supertype
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // Check if any supertype is the relation entity (2850)
      return supertypes.some((st: any) => st.rh_object_uid === 2850);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual relation`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get all relations involving a specific entity as a role player
   *
   * @param entityUid - The UID of the entity
   * @returns Array of individual relation models
   */
  async getRelationsInvolvingEntity(
    entityUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualRelation[]> {
    try {
      this.logger.debug(`Getting relations involving entity: ${entityUid}`);

      // Find relations where this entity plays a role
      const relationsAsPlayer = await this.archivistService.getRelatedFacts(
        entityUid,
        4723, // plays role in
        visibleCollections,
      );

      // Retrieve full models for each relation
      const relationModels = await Promise.all(
        relationsAsPlayer.map((fact: any) =>
          this.retrieveIndividualRelationModel(
            fact.rh_object_uid,
            visibleCollections,
          ),
        ),
      );

      return relationModels;
    } catch (error) {
      this.logger.error(
        `Failed to get relations involving entity ${entityUid}`,
        error,
      );
      throw error;
    }
  }
}
