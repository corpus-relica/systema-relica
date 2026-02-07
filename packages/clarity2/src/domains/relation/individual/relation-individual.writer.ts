import { Injectable, Logger, Inject } from '@nestjs/common';
import { IndividualBaseService } from '../../../foundation/core/individual/individual-base.service';
import { ArchivistService } from '../../../foundation/core/archivist/archivist.service';

/**
 * Relation Individual Writer Service
 * 
 * Handles creation and modification operations for individual relations.
 * This includes creating relation instances and managing role players.
 */
@Injectable()
export class RelationIndividualWriter {
  private readonly logger = new Logger(RelationIndividualWriter.name);

  constructor(
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    @Inject('ARCHIVIST_CLIENT') 
    private readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Create a new individual relation
   * 
   * @param name - Name of the individual relation
   * @param kindUid - UID of the kind this individual belongs to
   * @param kindName - Name of the kind
   * @param description - Optional description
   * @param collectionUid - Optional collection UID
   * @returns Created individual relation
   */
  async createIndividualRelation(
    name: string,
    kindUid: number,
    kindName: string,
    description?: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      // Use archivistClient's createIndividual method
      const result = await this.archivistClient.createIndividual({
        name,
        kindUid,
        kindName,
        description,
        collectionUid,
      });

      this.logger.debug(
        `Created individual relation ${name} classified as ${kindName}`,
      );
      return result;
    } catch (error) {
      this.logger.error(`Failed to create individual relation ${name}`, error);
      throw error;
    }
  }

  /**
   * Assign a role player to an individual relation
   * 
   * @param relationUid - UID of the relation
   * @param relationName - Name of the relation
   * @param playerUid - UID of the entity playing the role
   * @param playerName - Name of the entity
   * @param roleUid - UID of the role being played
   * @param roleName - Name of the role
   * @param collectionUid - Optional collection UID
   * @returns Created role player fact
   */
  async assignRolePlayer(
    relationUid: number,
    relationName: string,
    playerUid: number,
    playerName: string,
    roleUid: number,
    roleName: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      // Create fact for entity playing role in relation
      const fact = {
        lh_object_uid: playerUid,
        lh_object_name: playerName,
        rel_type_uid: 4723, // plays role in
        rel_type_name: 'plays role in',
        rh_object_uid: relationUid,
        rh_object_name: relationName,
        partial_definition: `${playerName} plays role ${roleName} in ${relationName}`,
        collection_uid: collectionUid,
        // Additional context for the specific role
        role_uid: roleUid,
        role_name: roleName,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Assigned ${playerName} as ${roleName} in ${relationName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to assign role player ${playerUid} to relation ${relationUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Create a binary relation between two entities
   * This is a convenience method for common binary relations
   * 
   * @param leftEntityUid - UID of the left entity
   * @param leftEntityName - Name of the left entity
   * @param relationTypeUid - UID of the relation type
   * @param relationTypeName - Name of the relation type
   * @param rightEntityUid - UID of the right entity
   * @param rightEntityName - Name of the right entity
   * @param collectionUid - Optional collection UID
   * @returns Created relation fact
   */
  async createBinaryRelation(
    leftEntityUid: number,
    leftEntityName: string,
    relationTypeUid: number,
    relationTypeName: string,
    rightEntityUid: number,
    rightEntityName: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: leftEntityUid,
        lh_object_name: leftEntityName,
        rel_type_uid: relationTypeUid,
        rel_type_name: relationTypeName,
        rh_object_uid: rightEntityUid,
        rh_object_name: rightEntityName,
        partial_definition: `${leftEntityName} ${relationTypeName} ${rightEntityName}`,
        collection_uid: collectionUid,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Created binary relation: ${leftEntityName} ${relationTypeName} ${rightEntityName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create binary relation between ${leftEntityUid} and ${rightEntityUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Link an individual relation to its conceptual relation
   * This establishes that the individual relation realizes a conceptual relation type
   * 
   * @param individualRelationUid - UID of the individual relation
   * @param individualRelationName - Name of the individual relation
   * @param conceptualRelationUid - UID of the conceptual relation being realized
   * @param conceptualRelationName - Name of the conceptual relation
   * @param collectionUid - Optional collection UID
   * @returns Created realization fact
   */
  async linkToConceptualRelation(
    individualRelationUid: number,
    individualRelationName: string,
    conceptualRelationUid: number,
    conceptualRelationName: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: individualRelationUid,
        lh_object_name: individualRelationName,
        rel_type_uid: 1775, // is realized from
        rel_type_name: 'is realized from',
        rh_object_uid: conceptualRelationUid,
        rh_object_name: conceptualRelationName,
        partial_definition: `${individualRelationName} is realized from ${conceptualRelationName}`,
        collection_uid: collectionUid,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Linked individual relation ${individualRelationName} to conceptual relation ${conceptualRelationName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to link individual relation ${individualRelationUid} to conceptual relation ${conceptualRelationUid}`,
        error,
      );
      throw error;
    }
  }
}