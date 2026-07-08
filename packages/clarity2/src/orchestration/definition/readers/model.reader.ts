import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { PhysicalObjectReader } from "../../../domains/physical-object/definition/physical-object.reader";
import { PhysicalObjectIndividualReader } from "../../../domains/physical-object/individual/physical-object-individual.reader";
import { AspectReader } from "../../../domains/aspect/definition/aspect.reader";
import { AspectIndividualReader } from "../../../domains/aspect/individual/aspect-individual.reader";
import { InformationReader } from "../../../domains/information/definition/information.reader";
import { InformationIndividualReader } from "../../../domains/information/individual/information-individual.reader";
import { RoleReader } from "../../../domains/role/definition/role.reader";
import { RelationReader } from "../../../domains/relation/definition/relation.reader";
import { RelationIndividualReader } from "../../../domains/relation/individual/relation-individual.reader";
import { OccurrenceReader } from "../../../domains/occurrence/definition/occurrence.reader";
import { OccurrenceIndividualReader } from "../../../domains/occurrence/individual/occurrence-individual.reader";
import { TypeDetector } from "../validation/type.detector";
import { SemanticModel } from "../../../types/semantic-models";
import { IndividualEntity, MethodDefinitionInfo } from "../../../types/base-entity";
import { ENTITY_TYPES, ENTITY_CATEGORIES } from "../../../constants";

/**
 * ModelReader - Orchestrates read operations across domain readers
 *
 * This service routes model retrieval requests to the appropriate domain reader
 * based on entity type and category detection. It replaces the former
 * ModelRetrievalService with a cleaner orchestration pattern.
 *
 * Key responsibilities:
 * - Type detection and routing
 * - Cross-domain read coordination
 * - Error handling and validation
 */
@Injectable()
export class ModelReader {
  private readonly logger = new Logger(ModelReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
    private readonly physicalObjectReader: PhysicalObjectReader,
    private readonly physicalObjectIndividualReader: PhysicalObjectIndividualReader,
    private readonly aspectReader: AspectReader,
    private readonly aspectIndividualReader: AspectIndividualReader,
    private readonly informationReader: InformationReader,
    private readonly informationIndividualReader: InformationIndividualReader,
    private readonly roleReader: RoleReader,
    private readonly relationReader: RelationReader,
    private readonly relationIndividualReader: RelationIndividualReader,
    private readonly occurrenceReader: OccurrenceReader,
    private readonly occurrenceIndividualReader: OccurrenceIndividualReader,
    private readonly typeDetector: TypeDetector,
  ) {}

  /**
   * Retrieve a semantic model by UID
   * Routes to the appropriate domain reader based on entity type and category
   */
  async readModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<SemanticModel | { valid: false; error: string; uid: number }> {
    try {
      this.logger.debug(`Reading semantic model for UID: ${uid}`);

      // 1. Get entity type and category directly
      const entityType = await this.archivistService.getEntityType(uid);
      const category = await this.archivistService.getEntityCategory(uid, visibleCollections);

      this.logger.debug(`Entity type: ${entityType}, category: ${category}`);

      // 2. Route based on entity type and category
      if (entityType === ENTITY_TYPES.KIND) {
        return await this.routeKindModel(uid, category, visibleCollections);
      } else if (entityType === ENTITY_TYPES.INDIVIDUAL) {
        return await this.routeIndividualModel(uid, category, visibleCollections);
      }

      this.logger.warn(`Unknown entity type: ${entityType} for UID: ${uid}`);
      return { valid: false, error: `Unknown entity type: ${entityType}`, uid };
    } catch (error) {
      this.logger.error(`Error reading semantic model for UID: ${uid}`, error);
      return {
        valid: false,
        error: error.message || "Unknown error occurred",
        uid,
      };
    }
  }

  /**
   * Route KIND entity models to appropriate domain reader
   */
  private async routeKindModel(
    uid: number,
    category: string,
    visibleCollections: number[],
  ): Promise<SemanticModel | { valid: false; error: string; uid: number }> {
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
      case ENTITY_CATEGORIES.INFORMATION:
        return await this.informationReader.retrieveKindOfInformationModel(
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
        this.logger.warn(`Unknown kind category: ${category} for UID: ${uid}`);
        return {
          valid: false,
          error: `Unknown kind category: ${category}`,
          uid,
        };
    }
  }

  /**
   * Route INDIVIDUAL entity models to appropriate domain reader
   */
  private async routeIndividualModel(
    uid: number,
    category: string,
    visibleCollections: number[],
  ): Promise<SemanticModel | { valid: false; error: string; uid: number }> {
    let model: SemanticModel | { valid: false; error: string; uid: number };

    switch (category) {
      case ENTITY_CATEGORIES.PHYSICAL_OBJECT:
        model = await this.physicalObjectIndividualReader.retrieveIndividualPhysicalObjectModel(
          uid,
          visibleCollections,
        );
        break;
      case ENTITY_CATEGORIES.ASPECT:
        model = await this.aspectIndividualReader.retrieveIndividualAspectModel(
          uid,
          visibleCollections,
        );
        break;
      case ENTITY_CATEGORIES.INFORMATION:
        model =
          await this.informationIndividualReader.retrieveIndividualInformationModel(
            uid,
            visibleCollections,
          );
        break;
      // NOTE: Individual roles are intentionally omitted (as in original Clojure)
      case ENTITY_CATEGORIES.RELATION:
        model = await this.relationIndividualReader.retrieveIndividualRelationModel(
          uid,
          visibleCollections,
        );
        break;
      case ENTITY_CATEGORIES.OCCURRENCE:
        model = await this.occurrenceIndividualReader.retrieveIndividualOccurrenceModel(
          uid,
          visibleCollections,
        );
        break;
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

    if ('valid' in model && model.valid === false) return model;

    return this.enrichWithMethodDefinition(model as IndividualEntity, uid, visibleCollections);
  }

  /**
   * If the individual is a method definition instance, parse and attach
   * the structured definition from the 1225 classification fact.
   */
  private async enrichWithMethodDefinition(
    model: IndividualEntity,
    uid: number,
    visibleCollections: number[],
  ): Promise<IndividualEntity> {
    try {
      const methodDefKindUid = await this.archivistService.getMethodDefKindUid();
      if (methodDefKindUid === null) return model;

      const classifiers = (model as any).classifiers as number[] | undefined;
      if (!classifiers || !classifiers.includes(methodDefKindUid)) return model;

      const classificationFacts = await this.archivistService.getClassificationFacts(uid, visibleCollections);
      const methodFact = classificationFacts.find(
        (f: any) => f.rh_object_uid === methodDefKindUid,
      );
      if (!methodFact?.full_definition) return model;

      const raw = typeof methodFact.full_definition === 'string'
        ? JSON.parse(methodFact.full_definition)
        : methodFact.full_definition;

      if (!raw?.dsl) return model;

      const methodDefinition: MethodDefinitionInfo = {
        factUid: Number(methodFact.fact_uid),
        name: methodFact.lh_object_name || model.name,
        description: raw.description,
        params: raw.params ?? [],
        returns: raw.returns,
        dsl: raw.dsl,
      };

      return { ...model, methodDefinition };
    } catch (error) {
      this.logger.warn(`Failed to enrich method definition for UID ${uid}: ${(error as Error).message}`);
      return model;
    }
  }

  /**
   * Batch retrieval for multiple UIDs
   */
  async readModelBatch(
    uids: number[],
    visibleCollections: number[] = [],
  ): Promise<SemanticModel[]> {
    this.logger.debug(`Reading semantic models for ${uids.length} UIDs`);

    const models = await Promise.all(
      uids.map((uid) => this.readModel(uid, visibleCollections)),
    );

    // Filter out invalid models
    return models.filter(
      (model) => !("valid" in model) || model.valid !== false,
    ) as SemanticModel[];
  }

  /**
   * Read models classified by a given classifier UID
   * Returns all models that are classified by the specified classifier and its subtypes
   */
  async readClassifiedModels(
    classificationUid: number,
    visibleCollections: number[] = [],
    collectionUid?: number,
  ): Promise<SemanticModel[]> {
    try {
      this.logger.debug(
        `Reading models classified by UID: ${classificationUid}${
          collectionUid ? ` in collection ${collectionUid}` : ""
        }`,
      );

      // Get all facts for instances classified by the given classification (recursively)
      const classifiedFacts =
        await this.archivistService.getClassifiedRecursive(
          classificationUid,
          visibleCollections,
        );

      if (!classifiedFacts || classifiedFacts.length === 0) {
        this.logger.debug(
          `No models found for classification UID: ${classificationUid}`,
        );
        return [];
      }

      // Extract UIDs from the fact objects
      // The facts have structure like: { lh_object_uid: number, ... }
      const targetUids = classifiedFacts
        .map((fact: any) => {
          // Handle both direct UIDs and fact objects
          if (typeof fact === "number") {
            return fact;
          } else if (fact && typeof fact.lh_object_uid === "number") {
            return fact.lh_object_uid;
          } else {
            this.logger.warn(
              `Unexpected fact structure: ${JSON.stringify(fact)}`,
            );
            return null;
          }
        })
        .filter((uid): uid is number => uid !== null);

      if (targetUids.length === 0) {
        this.logger.debug("No valid UIDs extracted from classified facts");
        return [];
      }

      // Filter by collection if specified
      if (collectionUid) {
        // TODO: Add collection filtering once collection service is available
        this.logger.warn(
          "Collection filtering not yet implemented for classified models",
        );
      }

      // Read all the models
      const models = await this.readModelBatch(targetUids, visibleCollections);

      return models;
    } catch (error) {
      this.logger.error(
        `Error reading classified models for UID ${classificationUid}: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  /**
   * Service lifecycle methods
   */
  start(): void {
    this.logger.log("Initializing model reader...");
    // Initialize any resources, connections, or state needed by the service
  }

  stop(): void {
    this.logger.log("Shutting down model reader...");
    // Clean up any resources, connections, or state used by the service
  }
}
