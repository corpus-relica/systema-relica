import { Injectable, Logger, Inject } from '@nestjs/common';
import { IndividualBaseService } from '../../../foundation/core/individual/individual-base.service';
import { ArchivistService } from '../../../foundation/core/archivist/archivist.service';

/**
 * Aspect Individual Writer Service
 * 
 * Handles creation and modification operations for individual aspects.
 * This includes creating aspect instances and managing their relationships
 * with the entities that possess them.
 */
@Injectable()
export class AspectIndividualWriter {
  private readonly logger = new Logger(AspectIndividualWriter.name);

  constructor(
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    @Inject('ARCHIVIST_CLIENT') 
    private readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Create a new individual aspect
   * 
   * @param name - Name of the individual aspect
   * @param kindUid - UID of the kind this individual belongs to
   * @param kindName - Name of the kind
   * @param description - Optional description
   * @param collectionUid - Optional collection UID
   * @returns Created individual aspect
   */
  async createIndividualAspect(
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
        `Created individual aspect ${name} classified as ${kindName}`,
      );
      return result;
    } catch (error) {
      this.logger.error(`Failed to create individual aspect ${name}`, error);
      throw error;
    }
  }

  /**
   * Assign an individual aspect to an entity
   * Creates a possession relationship between an entity and an aspect
   * 
   * @param entityUid - UID of the entity that will possess the aspect
   * @param entityName - Name of the entity
   * @param aspectUid - UID of the individual aspect
   * @param aspectName - Name of the aspect
   * @param collectionUid - Optional collection UID
   * @returns Created possession fact
   */
  async assignAspectToEntity(
    entityUid: number,
    entityName: string,
    aspectUid: number,
    aspectName: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: entityUid,
        lh_object_name: entityName,
        rel_type_uid: 1726, // has as aspect
        rel_type_name: 'has as aspect',
        rh_object_uid: aspectUid,
        rh_object_name: aspectName,
        partial_definition: `${entityName} has as aspect ${aspectName}`,
        collection_uid: collectionUid,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(`Assigned aspect ${aspectName} to ${entityName}`);
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to assign aspect ${aspectUid} to entity ${entityUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Create a qualification for an individual aspect
   * This is used for quantified aspects (e.g., "5 meters" as a length)
   * 
   * @param aspectUid - UID of the aspect to qualify
   * @param aspectName - Name of the aspect
   * @param qualificationValue - The qualification value
   * @param qualificationUnit - The unit of qualification
   * @param collectionUid - Optional collection UID
   * @returns Created qualification fact
   */
  async createAspectQualification(
    aspectUid: number,
    aspectName: string,
    qualificationValue: number,
    qualificationUnit: string,
    collectionUid?: number,
  ): Promise<any> {
    try {
      const fact = {
        lh_object_uid: aspectUid,
        lh_object_name: aspectName,
        rel_type_uid: 5025, // has as qualification
        rel_type_name: 'has as qualification',
        rh_object_uid: qualificationValue,
        rh_object_name: `${qualificationValue} ${qualificationUnit}`,
        partial_definition: `${aspectName} has as qualification ${qualificationValue} ${qualificationUnit}`,
        collection_uid: collectionUid,
      };

      const result = await this.archivistClient.submitFact(fact);
      
      this.logger.debug(
        `Created qualification ${qualificationValue} ${qualificationUnit} for ${aspectName}`,
      );
      
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create qualification for aspect ${aspectUid}`,
        error,
      );
      throw error;
    }
  }
}