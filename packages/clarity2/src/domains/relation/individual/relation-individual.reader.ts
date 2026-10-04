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

      // The common individual model; its lateral facts are the panel's
      // "Other relations" (#1228). The role-player, realization and context
      // queries it ran were discarded unread (#1232).
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      return { ...baseModel, category: "relation" };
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
