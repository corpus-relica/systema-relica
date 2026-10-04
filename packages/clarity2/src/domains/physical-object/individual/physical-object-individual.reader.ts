import { Injectable, Logger, Inject } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualPhysicalObject } from "../shared/physical-object.types";
import { PHYSICAL_OBJECT_RELATION_UIDS } from "../shared/physical-object.constants";

/**
 * Physical Object Individual Reader Service
 *
 * Handles retrieval operations for individual physical objects.
 * Individual physical objects are specific instances (e.g., "John's red car")
 * as opposed to kinds of physical objects (e.g., "car" as a type).
 */
@Injectable()
export class PhysicalObjectIndividualReader {
  private readonly logger = new Logger(PhysicalObjectIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    @Inject("ARCHIVIST_CLIENT")
    private readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Retrieve individual physical object model
   * Migrated from PhysicalObjectReader
   *
   * @param uid - The UID of the individual physical object
   * @returns Individual physical object model with all properties
   */
  async retrieveIndividualPhysicalObjectModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualPhysicalObject> {
    try {
      this.logger.debug(
        `Retrieving individual physical object model for UID: ${uid}`,
      );

      // Get base individual entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // Get totalities (what this object is part of)
      const totalitiesResult = await this.archivistService.getRelatedFacts(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.IS_PART_OF_UID,
        visibleCollections,
      );
      const _totalities = totalitiesResult.map(
        (fact: any) => fact.rh_object_uid,
      );

      // Get parts (what parts this object has)
      // TODO: Implement get-related-to-subtype-cone in ArchivistService
      const partsResult: any[] = []; // Placeholder
      const parts = partsResult.map((fact: any) => fact.lh_object_uid);

      // Get connections
      const connectedToResult: any[] = []; // Placeholder for get-related-to
      const _connectedTo = connectedToResult.map(
        (fact: any) => fact.lh_object_uid,
      );

      const connectionsInResult = await this.archivistService.getRelatedFacts(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.CONNECTION_UID,
        visibleCollections,
      );
      const _connectionsIn = connectionsInResult.map(
        (fact: any) => fact.rh_object_uid,
      );

      this.logger.debug(`Parts retrieved: ${JSON.stringify(parts)}`);

      // TODO: Implement involvement retrieval
      // TODO: Implement aspects retrieval

      return {
        ...baseModel,
        category: "physical-object",
        // aspects: [], // TODO: Implement aspects retrieval
        // involvements: [], // TODO: Implement involvements retrieval
        // totalities, // Uncomment when ready
        // parts, // Uncomment when ready
        // connected_to: connectedTo, // Uncomment when ready
        // connections_in: connectionsIn, // Uncomment when ready
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual physical object model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * List all individual physical objects of a specific kind
   *
   * @param kindUid - The UID of the kind of physical object
   * @param recursive - Whether to include subtypes
   * @returns Array of individual physical object models
   */
  async listIndividualPhysicalObjectsOfKind(
    kindUid: number,
    recursive: boolean = false,
    visibleCollections: number[] = [],
  ): Promise<IndividualPhysicalObject[]> {
    try {
      this.logger.debug(
        `Listing individual physical objects of kind: ${kindUid}`,
      );

      // Use archivistClient's getClassified method
      const individuals = recursive
        ? await this.archivistClient.getClassifiedRecursive(
            kindUid,
            visibleCollections,
          )
        : await this.archivistClient.getClassified(kindUid, visibleCollections);

      // Retrieve full models for each individual
      const physicalObjectModels = await Promise.all(
        individuals.map((ind: any) =>
          this.retrieveIndividualPhysicalObjectModel(
            ind.lh_object_uid || ind.uid,
            visibleCollections,
          ),
        ),
      );

      return physicalObjectModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual physical objects of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual physical object
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual physical object
   */
  async isIndividualPhysicalObject(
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

      // Then check if its kind is a physical object type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has physical object (730004) as a supertype
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // Check if any supertype is the physical object entity (730004)
      return supertypes.some((st: any) => st.rh_object_uid === 730004);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual physical object`,
        error,
      );
      throw error;
    }
  }

  /**
   * Create a new individual physical object
   *
   * @param name - Name of the individual physical object
   * @param kindUid - UID of the kind this individual belongs to
   * @param kindName - Name of the kind
   * @param description - Optional description
   * @param collectionUid - Optional collection UID
   * @returns Created individual physical object
   */
  async createIndividualPhysicalObject(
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
        `Created individual physical object ${name} classified as ${kindName}`,
      );
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create individual physical object ${name}`,
        error,
      );
      throw error;
    }
  }
}
