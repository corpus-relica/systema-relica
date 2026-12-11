import { Injectable, Logger } from "@nestjs/common";
import {
  ArchivistService,
  KIND_VALUES_SHOWN,
} from "../../../foundation/core/archivist/archivist.service";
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
import { StateReader } from "../../../domains/state/definition/state.reader";
import { StateIndividualReader } from "../../../domains/state/individual/state-individual.reader";
import { TypeDetector } from "../validation/type.detector";
import { SemanticModel, ValueModel } from "../../../types/semantic-models";
import type { NamedRef } from "@relica/types";
import {
  EntityCategory,
  IndividualEntity,
  MethodDefinitionInfo,
} from "../../../types/base-entity";
import { ENTITY_TYPES, ENTITY_CATEGORIES } from "../../../constants";
import { namesOf } from "../../../foundation/core/entity/entity-names";
import {
  ASPECT_VALUE_RELATIONS,
  loadReadings,
  otherRelations,
  relatedAs,
  relationsIn,
} from "../../../domains/one-step";
import { aboutRelations } from "../../../domains/information/individual/information-individual.reader";
import {
  statusOf,
  versionTree,
} from "../../../domains/information/shared/information-reads";
import { INFORMATION_RELATION_UIDS as INFO } from "../../../domains/information/shared/information.constants";
import { Uid, compareUids, isUid } from "@relica/types";

/** carrier > 4996 > information (#865). */
const PRESENTED_ON = INFO.PRESENTATION;

/** 1393 "is a next version of": version > 1393 > original. */
const VERSION_OF = INFO.SUCCESSION;

/** Things by UID. */
const byUid = (refs: NamedRef[]): NamedRef[] =>
  [...refs].sort((a, b) => compareUids(a.uid, b.uid));

/** Archivist's category word as a model's category ("physical object" has a space). */
function valueCategory(category: string): EntityCategory {
  const known: EntityCategory[] = [
    "physical-object",
    "aspect",
    "role",
    "information",
    "relation",
    "state",
    "occurrence",
  ];
  const word =
    category === ENTITY_CATEGORIES.PHYSICAL_OBJECT
      ? "physical-object"
      : category;
  return known.includes(word as EntityCategory)
    ? (word as EntityCategory)
    : "anything";
}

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
    private readonly stateReader: StateReader,
    private readonly stateIndividualReader: StateIndividualReader,
    private readonly typeDetector: TypeDetector,
  ) {}

  /**
   * Retrieve a semantic model by UID
   * Routes to the appropriate domain reader based on entity type and category
   */
  async readModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<SemanticModel | { valid: false; error: string; uid: Uid }> {
    try {
      this.logger.debug(`Reading semantic model for UID: ${uid}`);

      // 1. Get entity type and category directly
      const entityType = await this.archivistService.getEntityType(uid);
      const category = await this.archivistService.getEntityCategory(
        uid,
        visibleCollections,
      );

      this.logger.debug(`Entity type: ${entityType}, category: ${category}`);

      // 2. Route based on entity type and category
      if (entityType === ENTITY_TYPES.KIND) {
        return await this.routeKindModel(uid, category, visibleCollections);
      } else if (entityType === ENTITY_TYPES.INDIVIDUAL) {
        return await this.routeIndividualModel(
          uid,
          category,
          visibleCollections,
        );
      } else if (entityType === ENTITY_TYPES.QUALIFICATION) {
        return await this.readValueModel(uid, category, visibleCollections);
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
   * A value (value > 1726 > kind, no 1146 or 1225): its name, its
   * definitions (from its 1726 facts), and the kinds it is a value of, plus
   * its own values if it has any (#1156). The category is its kinds'.
   * The version tree it belongs to, oldest first, with every end of the
   * tree current, and what it is a next version of (#1186): the library's
   * standards and their editions are values ("MSS SP-75, 1998 edition" >
   * 1393 > "MSS SP-75"), and so is a piece of information made on the
   * Information form (#1121). Such a piece also reads what an individual one
   * did: its status, the pieces it includes and what includes it (5630),
   * the occurrences it is an output or input of, and what it is an aspect
   * of (#1186).
   */
  private async readValueModel(
    uid: Uid,
    category: string,
    visibleCollections: Uid[],
  ): Promise<ValueModel> {
    const [name, definitions, { values, total, valueOf }, related, aboutRels] =
      await Promise.all([
        this.archivistService.getEntityName(uid, visibleCollections),
        this.archivistService.getDefinitions(uid, visibleCollections),
        this.archivistService.getKindValues(
          uid,
          visibleCollections,
          KIND_VALUES_SHOWN,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        aboutRelations(this.archivistService, visibleCollections),
      ]);
    // Which role the value plays in each fact (#1248); 1393 and 1727 are
    // read on its versions too, so they are always looked up.
    const book = await loadReadings(
      this.archivistService,
      [
        ...relationsIn(related, aboutRels, PRESENTED_ON, [
          INFO.INCLUDES_AS_INFORMATION,
          INFO.OUTPUT_OF,
          INFO.INPUT_TO,
        ]),
        VERSION_OF,
        INFO.POSSESSION,
        ...ASPECT_VALUE_RELATIONS,
      ],
      visibleCollections,
    );
    const [tree, status] = await Promise.all([
      versionTree(
        this.archivistService,
        uid,
        related,
        book,
        visibleCollections,
      ),
      statusOf(this.archivistService, uid, related, book, visibleCollections),
    ]);
    return {
      uid,
      name: name || `Entity ${uid}`,
      nature: "qualification",
      category: valueCategory(category),
      definitions,
      values,
      values_total: total,
      value_of: valueOf,
      // 1393: the version (role 1) is a next version of the original (role 2).
      versions: tree.versions,
      current_versions: tree.current,
      version_of: byUid(relatedAs(uid, related, VERSION_OF, 1, book)),
      // A unit's symbols ("Mohm"), a value's synonyms (#1227).
      names: namesOf(uid, related),
      // A piece of information made on the Information form is a value
      // (#1121): what it is about, what carries it (#1233).
      about: relatedAs(uid, related, aboutRels, 2, book),
      carriers: relatedAs(uid, related, PRESENTED_ON, 2, book),
      status,
      // whole > 5630 > piece, stored whole first: on Gellish 2020 the
      // whole plays role 2, the includer, and the piece role 1 (#21).
      includes: relatedAs(uid, related, INFO.INCLUDES_AS_INFORMATION, 2, book),
      included_in: relatedAs(
        uid,
        related,
        INFO.INCLUDES_AS_INFORMATION,
        1,
        book,
      ),
      output_of: relatedAs(uid, related, INFO.OUTPUT_OF, 2, book),
      input_to: relatedAs(uid, related, INFO.INPUT_TO, 2, book),
      possessed_by: relatedAs(uid, related, INFO.POSSESSION, 2, book),
      other_relations: otherRelations(
        uid,
        related,
        [
          {
            rels: [VERSION_OF, INFO.INCLUDES_AS_INFORMATION, INFO.POSSESSION],
            plays: "either",
          },
          {
            rels: [...aboutRels, PRESENTED_ON, INFO.OUTPUT_OF, INFO.INPUT_TO],
            plays: 2,
          },
        ],
        new Set(),
        book,
      ),
    };
  }

  /**
   * Route KIND entity models to appropriate domain reader
   */
  private async routeKindModel(
    uid: Uid,
    category: string,
    visibleCollections: Uid[],
  ): Promise<SemanticModel | { valid: false; error: string; uid: Uid }> {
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
      case ENTITY_CATEGORIES.STATE:
        return await this.stateReader.retrieveKindOfStateModel(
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
    uid: Uid,
    category: string,
    visibleCollections: Uid[],
  ): Promise<SemanticModel | { valid: false; error: string; uid: Uid }> {
    let model: SemanticModel | { valid: false; error: string; uid: Uid };

    switch (category) {
      case ENTITY_CATEGORIES.PHYSICAL_OBJECT:
        model =
          await this.physicalObjectIndividualReader.retrieveIndividualPhysicalObjectModel(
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
      // Role individuals aren't modelled by design (they come from
      // recordWeather's wind directions and the coordinate systems), and
      // "anything" individuals (collections, ordered triples) have no reader:
      // both get the common individual model, so their panel opens (#1226).
      case ENTITY_CATEGORIES.ROLE:
      case ENTITY_CATEGORIES.ANYTHING:
        model = {
          ...(await this.entityModelService.retrieveIndividualEntityModel(
            uid,
            visibleCollections,
          )),
          category: category as EntityCategory,
        };
        break;
      case ENTITY_CATEGORIES.RELATION:
        model =
          await this.relationIndividualReader.retrieveIndividualRelationModel(
            uid,
            visibleCollections,
          );
        break;
      case ENTITY_CATEGORIES.OCCURRENCE:
        model =
          await this.occurrenceIndividualReader.retrieveIndividualOccurrenceModel(
            uid,
            visibleCollections,
          );
        break;
      case ENTITY_CATEGORIES.STATE:
        model = await this.stateIndividualReader.retrieveIndividualStateModel(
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

    if ("valid" in model && model.valid === false) return model;

    return this.enrichWithMethodDefinition(
      model as IndividualEntity,
      uid,
      visibleCollections,
    );
  }

  /**
   * If the individual is a method definition instance, parse and attach
   * the structured definition from the 1225 classification fact.
   */
  private async enrichWithMethodDefinition(
    model: IndividualEntity,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<IndividualEntity> {
    try {
      const methodDefKindUid =
        await this.archivistService.getMethodDefKindUid();
      if (methodDefKindUid === null) return model;

      const isMethod = (model.classifiers ?? []).some(
        (kind) => kind.uid === methodDefKindUid,
      );
      if (!isMethod) return model;

      const classificationFacts =
        await this.archivistService.getClassificationFacts(
          uid,
          visibleCollections,
        );
      // orientation-policy: 1225 (spine), the individual first.
      const methodFact = classificationFacts.find(
        (f: any) => f.rh_object_uid === methodDefKindUid,
      );
      if (!methodFact?.full_definition) return model;

      const raw =
        typeof methodFact.full_definition === "string"
          ? JSON.parse(methodFact.full_definition)
          : methodFact.full_definition;

      if (!raw?.dsl) return model;

      const methodDefinition: MethodDefinitionInfo = {
        factUid: methodFact.fact_uid,
        name: methodFact.lh_object_name || model.name,
        description: raw.description,
        params: raw.params ?? [],
        returns: raw.returns,
        dsl: raw.dsl,
      };

      return { ...model, methodDefinition };
    } catch (error) {
      this.logger.warn(
        `Failed to enrich method definition for UID ${uid}: ${(error as Error).message}`,
      );
      return model;
    }
  }

  /**
   * Batch retrieval for multiple UIDs
   */
  async readModelBatch(
    uids: Uid[],
    visibleCollections: Uid[] = [],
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
    classificationUid: Uid,
    visibleCollections: Uid[] = [],
    collectionUid?: Uid,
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
      // orientation-policy: 1225 (spine), the individual first.
      // The facts have structure like: { lh_object_uid: Uid, ... }
      const targetUids = classifiedFacts
        .map((fact: any) => {
          // Handle both direct UIDs and fact objects (UIDs are text, #31)
          if (isUid(fact)) {
            return fact;
          } else if (fact && isUid(fact.lh_object_uid)) {
            return fact.lh_object_uid;
          } else {
            this.logger.warn(
              `Unexpected fact structure: ${JSON.stringify(fact)}`,
            );
            return null;
          }
        })
        .filter((uid): uid is Uid => uid !== null);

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
