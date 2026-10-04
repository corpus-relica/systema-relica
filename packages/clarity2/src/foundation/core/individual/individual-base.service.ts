import { Injectable, Logger, Inject } from "@nestjs/common";
import { ArchivistService } from "../archivist/archivist.service";

/**
 * Base service for individual entity operations
 * Provides common functionality for retrieving and managing individual instances
 */
@Injectable()
export class IndividualBaseService {
  protected readonly logger = new Logger(IndividualBaseService.name);

  constructor(
    protected readonly archivistService: ArchivistService,
    @Inject("ARCHIVIST_CLIENT")
    protected readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Retrieve the kind/type that an individual belongs to
   * Uses the 1225 relation (is classified as a)
   */
  async retrieveIndividualKind(
    uid: number,
    visibleCollections: number[],
  ): Promise<{
    kindUid: number;
    kindName: string;
  } | null> {
    try {
      // Use the archivistClient's getClassificationFact method
      const classificationFacts =
        await this.archivistClient.getClassificationFact(
          uid,
          visibleCollections,
        );

      if (classificationFacts && classificationFacts.length > 0) {
        // Return the first classification (usually there's only one)
        const fact = classificationFacts[0];
        return {
          kindUid: fact.rh_object_uid,
          kindName: fact.rh_object_name,
        };
      }

      return null;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind for individual ${uid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve properties/aspects of an individual
   * Common pattern for getting individual-specific attributes
   */
  async retrieveIndividualProperties(
    uid: number,
    visibleCollections: number[],
  ): Promise<any[]> {
    try {
      // Use getRelatedFacts for aspect relations
      const aspectFacts = await this.archivistService.getRelatedFacts(
        uid,
        1726,
        visibleCollections,
      ); // has as aspect
      const possessFacts = await this.archivistService.getRelatedFacts(
        uid,
        1727,
        visibleCollections,
      ); // possesses
      const propertyFacts = await this.archivistService.getRelatedFacts(
        uid,
        2069,
        visibleCollections,
      ); // has property

      return [...aspectFacts, ...possessFacts, ...propertyFacts];
    } catch (error) {
      this.logger.error(
        `Failed to retrieve properties for individual ${uid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve the temporal context of an individual
   * E.g., when it existed, was created, etc.
   */
  async retrieveIndividualTemporalContext(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    try {
      // Try various temporal relations
      const existsDuring = await this.archivistService.getRelatedFacts(
        uid,
        5476,
        visibleCollections,
      );
      const createdAt = await this.archivistService.getRelatedFacts(
        uid,
        5477,
        visibleCollections,
      );
      const endedAt = await this.archivistService.getRelatedFacts(
        uid,
        5478,
        visibleCollections,
      );

      // Return the first found temporal context
      const temporalFacts = [...existsDuring, ...createdAt, ...endedAt];
      return temporalFacts.length > 0 ? temporalFacts[0] : null;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve temporal context for individual ${uid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve the spatial/location context of an individual
   */
  async retrieveIndividualSpatialContext(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    try {
      // Try various spatial relations
      const locatedAt = await this.archivistService.getRelatedFacts(
        uid,
        5479,
        visibleCollections,
      );
      const existsAt = await this.archivistService.getRelatedFacts(
        uid,
        5480,
        visibleCollections,
      );

      // Return the first found spatial context
      const spatialFacts = [...locatedAt, ...existsAt];
      return spatialFacts.length > 0 ? spatialFacts[0] : null;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve spatial context for individual ${uid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * List all individuals of a specific kind
   * Uses the archivistClient's getClassified or getClassifiedRecursive methods
   */
  async listIndividualsOfKind(
    kindUid: number,
    visibleCollections: number[],
    recursive: boolean = false,
  ): Promise<any[]> {
    try {
      // Use either getClassified or getClassifiedRecursive based on needs
      const classified = recursive
        ? await this.archivistClient.getClassifiedRecursive(
            kindUid,
            visibleCollections,
          )
        : await this.archivistClient.getClassified(kindUid, visibleCollections);

      // The response is already an array of classified entities
      if (Array.isArray(classified)) {
        return classified.map((item) => ({
          uid: item.lh_object_uid || item.uid,
          name: item.lh_object_name || item.name,
          description: item.partial_definition || item.description || "",
        }));
      }

      return [];
    } catch (error) {
      this.logger.error(
        `Failed to list individuals of kind ${kindUid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual (not a kind/type)
   * Individuals are classified (1225) but don't specialize (1146)
   */
  async isIndividual(
    uid: number,
    visibleCollections: number[],
  ): Promise<boolean> {
    try {
      // Check if entity has classification facts (is classified as something)
      const classificationFacts =
        await this.archivistClient.getClassificationFact(
          uid,
          visibleCollections,
        );
      const isClassified =
        classificationFacts && classificationFacts.length > 0;

      // Check if entity has specialization facts (specializes something)
      const specializationFacts =
        await this.archivistClient.getSpecializationFact(
          uid,
          visibleCollections,
        );
      const doesSpecialize =
        specializationFacts && specializationFacts.length > 0;

      // An individual is classified but doesn't specialize
      return isClassified && !doesSpecialize;
    } catch (error) {
      this.logger.error(`Failed to check if ${uid} is an individual:`, error);
      throw error;
    }
  }

  /**
   * Create a new individual entity using the archivistClient
   * This creates the entity and its classification in one operation
   */
  async createIndividual(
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

      this.logger.debug(`Created individual ${name} classified as ${kindName}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to create individual ${name}:`, error);
      throw error;
    }
  }

  /**
   * Create classification fact for a new individual
   * Links the individual to its kind using 1225 relation
   * This is a helper for when you need to create the fact separately
   */
  protected createClassificationFact(
    individualUid: number,
    individualName: string,
    kindUid: number,
    kindName: string,
    collectionUid?: number,
    collectionName?: string,
  ): any {
    return {
      lh_object_uid: individualUid,
      lh_object_name: individualName,
      rel_type_uid: 1225,
      rel_type_name: "is classified as a",
      rh_object_uid: kindUid,
      rh_object_name: kindName,
      collection_uid: collectionUid,
      collection_name: collectionName,
      partial_definition: `${individualName} is classified as a ${kindName}`,
    };
  }
}
