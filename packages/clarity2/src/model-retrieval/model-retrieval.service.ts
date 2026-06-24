import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../foundation/core/entity/entity-base.service";
import { PhysicalObjectReader } from "../domains/physical-object/definition/physical-object.reader";
import { PhysicalObjectIndividualReader } from "../domains/physical-object/individual/physical-object-individual.reader";
import { AspectReader } from "../domains/aspect/definition/aspect.reader";
import { AspectIndividualReader } from "../domains/aspect/individual/aspect-individual.reader";
import { RoleReader } from "../domains/role/definition/role.reader";
import { RelationReader } from "../domains/relation/definition/relation.reader";
import { RelationIndividualReader } from "../domains/relation/individual/relation-individual.reader";
import { OccurrenceReader } from "../domains/occurrence/definition/occurrence.reader";
import { OccurrenceIndividualReader } from "../domains/occurrence/individual/occurrence-individual.reader";
import { SemanticModel } from "../types/semantic-models";
import { ENTITY_TYPES, ENTITY_CATEGORIES } from "../constants";

// Renamed from SemanticModelService for clarity - handles model retrieval (read operations)
// Port from semantic_model_service.clj
@Injectable()
export class ModelRetrievalService {
  private readonly logger = new Logger(ModelRetrievalService.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
    private readonly physicalObjectReader: PhysicalObjectReader,
    private readonly physicalObjectIndividualReader: PhysicalObjectIndividualReader,
    private readonly aspectReader: AspectReader,
    private readonly aspectIndividualReader: AspectIndividualReader,
    private readonly roleReader: RoleReader,
    private readonly relationReader: RelationReader,
    private readonly relationIndividualReader: RelationIndividualReader,
    private readonly occurrenceReader: OccurrenceReader,
    private readonly occurrenceIndividualReader: OccurrenceIndividualReader,
  ) {}

  // Port from retrieve-semantic-model (lines 90-135)
  async retrieveSemanticModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<SemanticModel | { valid: false; error: string; uid: number }> {
    try {
      this.logger.debug(`Retrieving semantic model for UID: ${uid}`);

      // 1. Get entity type and category directly
      const entityType = await this.archivistService.getEntityType(uid);

      const category = await this.archivistService.getEntityCategory(uid, visibleCollections);
      this.logger.debug(`Entity category: ${category}`);

      // 2. Route based on entity type and category (exact port of Clojure logic)
      if (entityType === ENTITY_TYPES.KIND) {
        switch (category) {
          case ENTITY_CATEGORIES.PHYSICAL_OBJECT:
            return await this.physicalObjectReader.retrieveKindOfPhysicalObjectModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.ASPECT:
            return await this.aspectReader.retrieveKindOfAspectModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.ROLE:
            return await this.roleReader.retrieveKindOfRoleModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.RELATION:
            return await this.relationReader.retrieveKindOfRelationModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.OCCURRENCE:
            return await this.occurrenceReader.retrieveKindOfOccurrenceModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.ANYTHING:
            return await this.entityModelService.retrieveKindOfEntityModel(
              uid,
              visibleCollections,
            );
          default:
            this.logger.warn(
              `Unknown kind category: ${category} for UID: ${uid}`,
            );
            return {
              valid: false,
              error: `Unknown kind category: ${category}`,
              uid,
            };
        }
      } else if (entityType === ENTITY_TYPES.INDIVIDUAL) {
        switch (category) {
          case ENTITY_CATEGORIES.PHYSICAL_OBJECT:
            return await this.physicalObjectIndividualReader.retrieveIndividualPhysicalObjectModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.ASPECT:
            return await this.aspectIndividualReader.retrieveIndividualAspectModel(
              uid,
              visibleCollections,
            );
          // NOTE: Individual roles are intentionally omitted (as in Clojure)
          case ENTITY_CATEGORIES.RELATION:
            return await this.relationIndividualReader.retrieveIndividualRelationModel(
              uid,
              visibleCollections,
            );
          case ENTITY_CATEGORIES.OCCURRENCE:
            return await this.occurrenceIndividualReader.retrieveIndividualOccurrenceModel(
              uid,
              visibleCollections,
            );
          default:
            this.logger.warn(
              `Unknown individual category: ${category} for UID: ${uid}`,
            );
            return {
              valid: false,
              error: `Unknown individual category: ${category}`,
              uid,
            };
        }
      }

      this.logger.warn(`Unknown entity type: ${entityType} for UID: ${uid}`);
      return { valid: false, error: `Unknown entity type: ${entityType}`, uid };
    } catch (error) {
      this.logger.error(
        `Error retrieving semantic model for UID: ${uid}`,
        error,
      );
      return {
        valid: false,
        error: error.message || "Unknown error occurred",
        uid,
      };
    }
  }

  // Batch retrieval for multiple UIDs
  async retrieveSemanticModelBatch(
    uids: number[],
    visibleCollections: number[] = [],
  ): Promise<SemanticModel[]> {
    this.logger.debug(`Retrieving semantic models for ${uids.length} UIDs`);

    const models = await Promise.all(
      uids.map((uid) => this.retrieveSemanticModel(uid, visibleCollections)),
    );

    // Filter out invalid models
    return models.filter(
      (model) => !("valid" in model) || model.valid !== false,
    ) as SemanticModel[];
  }

  // Service lifecycle methods (port from Clojure)
  start(): void {
    this.logger.log("Initializing semantic model service...");
    // Initialize any resources, connections, or state needed by the service
  }

  stop(): void {
    this.logger.log("Shutting down semantic model service...");
    // Clean up any resources, connections, or state used by the service
  }
}
