import { Injectable, Logger, Inject } from '@nestjs/common';
import { IndividualBaseService } from '../../../foundation/core/individual/individual-base.service';
import { ArchivistService } from '../../../foundation/core/archivist/archivist.service';
import { PHYSICAL_OBJECT_RELATION_UIDS } from '../shared/physical-object.constants';

/**
 * Physical Object Individual Writer Service
 * 
 * Handles write operations for individual physical objects.
 * This includes creating, updating, and managing relationships
 * between individual physical objects.
 */
@Injectable()
export class PhysicalObjectIndividualWriter {
  private readonly logger = new Logger(PhysicalObjectIndividualWriter.name);

  constructor(
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    @Inject('ARCHIVIST_CLIENT') 
    private readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Create a part-whole relationship between individual physical objects
   * 
   * @param partUid - UID of the part
   * @param wholeUid - UID of the whole
   * @param collectionUid - Optional collection UID
   * @returns Created relationship fact
   */
  async createPartWholeRelationship(
    partUid: number,
    partName: string,
    wholeUid: number,
    wholeName: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: partUid,
        lh_object_name: partName,
        rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.IS_PART_OF_UID,
        rel_type_name: 'is part of',
        rh_object_uid: wholeUid,
        rh_object_name: wholeName,
        collection_uid: collectionUid,
        partial_definition: `${partName} is part of ${wholeName}`,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Created part-whole relationship: ${partName} is part of ${wholeName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create part-whole relationship between ${partUid} and ${wholeUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Create a connection relationship between individual physical objects
   * 
   * @param object1Uid - UID of the first object
   * @param object2Uid - UID of the second object
   * @param connectionTypeUid - UID of the connection type
   * @param collectionUid - Optional collection UID
   * @returns Created relationship fact
   */
  async createConnectionRelationship(
    object1Uid: number,
    object1Name: string,
    object2Uid: number,
    object2Name: string,
    connectionTypeUid: number = PHYSICAL_OBJECT_RELATION_UIDS.CONNECTION_UID,
    connectionTypeName: string = 'is connected to',
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: object1Uid,
        lh_object_name: object1Name,
        rel_type_uid: connectionTypeUid,
        rel_type_name: connectionTypeName,
        rh_object_uid: object2Uid,
        rh_object_name: object2Name,
        collection_uid: collectionUid,
        partial_definition: `${object1Name} ${connectionTypeName} ${object2Name}`,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Created connection: ${object1Name} ${connectionTypeName} ${object2Name}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create connection between ${object1Uid} and ${object2Uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Assign an aspect to an individual physical object
   * 
   * @param objectUid - UID of the physical object
   * @param aspectUid - UID of the aspect
   * @param aspectRelationUid - UID of the aspect relation type
   * @param collectionUid - Optional collection UID
   * @returns Created aspect assignment fact
   */
  async assignAspectToIndividual(
    objectUid: number,
    objectName: string,
    aspectUid: number,
    aspectName: string,
    aspectRelationUid: number = 1726, // has as aspect
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: objectUid,
        lh_object_name: objectName,
        rel_type_uid: aspectRelationUid,
        rel_type_name: 'has as aspect',
        rh_object_uid: aspectUid,
        rh_object_name: aspectName,
        collection_uid: collectionUid,
        partial_definition: `${objectName} has as aspect ${aspectName}`,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Assigned aspect ${aspectName} to ${objectName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to assign aspect ${aspectUid} to object ${objectUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Update properties of an individual physical object
   * This is a placeholder for future implementation when we have
   * a more complete understanding of property update patterns
   * 
   * @param uid - UID of the physical object to update
   * @param updates - Properties to update
   * @returns Updated physical object
   */
  async updateIndividualPhysicalObject(
    uid: number,
    updates: Partial<{
      name: string;
      description: string;
      properties: any[];
    }>,
  ): Promise<any> {
    try {
      // TODO: Implement using appropriate ArchivistClient methods
      // This might involve updating facts, creating new facts, or
      // potentially deprecating old facts
      
      this.logger.warn(
        `updateIndividualPhysicalObject not yet fully implemented for ${uid}`,
      );
      
      return { uid, ...updates };
    } catch (error) {
      this.logger.error(
        `Failed to update individual physical object ${uid}`,
        error,
      );
      throw error;
    }
  }
}