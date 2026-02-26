import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  KindOfOccurrence,
  IndividualOccurrence,
  OccurrenceModel,
} from "../shared/occurrence.types";
import {
  OCCURRENCE_RELATION_UIDS,
  OCCURRENCE_MODEL_TYPES,
  OCCURRENCE_DEFAULTS,
} from "../shared/occurrence.constants";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Occurrence Writer
 * Handles fact generation for occurrence models
 *
 * BREAKING CHANGE: Now accepts KindOfOccurrence from quintessential schemas
 * The involvements concept has been removed from the base schema
 *
 * Handles occurrence definition fact generation including:
 * - Core occurrence definition facts (1146: specialization)
 * - Temporal context facts (1741: occurs during, etc.)
 * - Location context facts (1260: takes place in, etc.)
 */
@Injectable()
export class OccurrenceWriter implements FactGenerator {
  private readonly logger = new Logger(OccurrenceWriter.name);

  constructor(
    private readonly validator: OccurrenceValidator,
    private readonly nameReader: NameReader,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE;
  }

  getSupportedTypes(): string[] {
    return [OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  async generateFacts(
    model: OccurrenceModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    // Validate the model first
    const validation = this.validateModel(model);

    if (!validation.valid) {
      throw new Error(
        `Invalid occurrence model: ${validation.errors.join(", ")}`,
      );
    }

    this.logger.debug(`Generating facts for occurrence model: ${model.name}`);

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    try {
      // Generate core occurrence definition facts based on nature
      if (model.nature === "kind") {
        const kindFacts = await this.generateKindOfOccurrenceFacts(
          model as KindOfOccurrence,
          options,
          nameMap,
        );
        facts.push(...kindFacts);
      } else if (model.nature === "individual") {
        const individualFacts = await this.generateIndividualOccurrenceFacts(
          model as IndividualOccurrence,
          options,
          nameMap,
        );
        facts.push(...individualFacts);
      }

      this.logger.debug(
        `Generated ${facts.length} facts for occurrence: ${model.name}`,
      );
      return facts;
    } catch (error) {
      this.logger.error(
        `Error generating occurrence facts: ${error.message}`,
        error.stack,
      );
      throw new Error(`Occurrence fact generation failed: ${error.message}`);
    }
  }

  /**
   * Generate facts for KindOfOccurrence (specialization relationships)
   */
  private async generateKindOfOccurrenceFacts(
    model: KindOfOccurrence,
    options: FactGenerationOptions | undefined,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const occurrenceUid = model.uid || OCCURRENCE_DEFAULTS.START_UID;

    // Generate specialization facts for each supertype
    if (model.supertypes && model.supertypes.length > 0) {
      for (const supertypeUid of model.supertypes) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: OCCURRENCE_RELATION_UIDS.SPECIALIZATION_UID,
          rel_type_name: "is a specialization of",
          rh_object_uid: supertypeUid,
          rh_object_name:
            nameMap.get(supertypeUid) || `occurrence-${supertypeUid}`,
          collection_uid:
            options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
          collection_name:
            options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
          partial_definition: model.definitions?.[0] || "",
          full_definition:
            model.definitions?.[0] || `${model.name} is a kind of occurrence`,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    } else {
      // If no supertypes, create a top-level occurrence
      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: OCCURRENCE_RELATION_UIDS.SPECIALIZATION_UID,
        rel_type_name: "is a specialization of",
        rh_object_uid: 970002, // Default occurrence UID
        rh_object_name: "occurrence",
        collection_uid:
          options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
        partial_definition: model.definitions?.[0] || "",
        full_definition:
          model.definitions?.[0] || `${model.name} is a kind of occurrence`,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // If there are multiple definitions, create definition facts for each
    if (model.definitions && model.definitions.length > 1) {
      for (let i = 1; i < model.definitions.length; i++) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 1981, // has definition
          rel_type_name: "has definition",
          rh_object_uid: occurrenceUid + 1000000 + i, // Generate unique UIDs for definitions
          rh_object_name: `definition-${i}`,
          collection_uid:
            options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
          collection_name:
            options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
          partial_definition: model.definitions[i],
          full_definition: model.definitions[i],
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    return facts;
  }

  /**
   * Generate facts for IndividualOccurrence (classification and temporal relationships)
   */
  private async generateIndividualOccurrenceFacts(
    model: IndividualOccurrence,
    options: FactGenerationOptions | undefined,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const occurrenceUid = model.uid || OCCURRENCE_DEFAULTS.START_UID;

    // Generate classification facts for each classifier
    if (model.classifiers && model.classifiers.length > 0) {
      for (const classifierUid of model.classifiers) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 1225, // is classified as a
          rel_type_name: "is classified as a",
          rh_object_uid: classifierUid,
          rh_object_name:
            nameMap.get(classifierUid) || `occurrence-type-${classifierUid}`,
          collection_uid:
            options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
          collection_name:
            options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
          partial_definition: "",
          full_definition: `${model.name} is an individual occurrence`,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Handle temporal context (location_in_time)
    if (model.location_in_time) {
      let temporalUid: number;

      if (typeof model.location_in_time === "number") {
        temporalUid = model.location_in_time;
      } else if (
        model.location_in_time &&
        typeof model.location_in_time === "object"
      ) {
        // It's a temporal object with a UID
        temporalUid = (model.location_in_time as any).uid;
      }

      if (temporalUid) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: OCCURRENCE_RELATION_UIDS.OCCURS_DURING_UID,
          rel_type_name: "occurs during",
          rh_object_uid: temporalUid,
          rh_object_name: `temporal-entity-${temporalUid}`,
          collection_uid:
            options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
          collection_name:
            options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
          partial_definition: "",
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Handle involvements - array of tuples [entity, relation]
    if (model.involvements && model.involvements.length > 0) {
      for (const involvement of model.involvements) {
        // involvement is a tuple [entity, relation]
        const [entity, relation] = involvement;

        let entityUid: number;
        let entityName: string;
        let relationUid: number = 4714; // default to "involves"
        let relationName: string = "involves";

        // Handle entity
        if (typeof entity === "number") {
          entityUid = entity;
          entityName = nameMap.get(entityUid) || `entity-${entity}`;
        } else if (entity && typeof entity === "object") {
          entityUid = (entity as any).uid;
          entityName =
            (entity as any).name ||
            nameMap.get(entityUid) ||
            `entity-${entityUid}`;
        }

        // Handle relation
        if (typeof relation === "number") {
          relationUid = relation;
          relationName = nameMap.get(relationUid) || `relation-${relation}`;
        } else if (relation && typeof relation === "object") {
          relationUid = (relation as any).uid || 4714;
          relationName = (relation as any).name || "involves";
        }

        if (entityUid) {
          facts.push({
            lh_object_uid: occurrenceUid,
            lh_object_name: model.name,
            rel_type_uid: relationUid,
            rel_type_name: relationName,
            rh_object_uid: entityUid,
            rh_object_name: entityName,
            collection_uid:
              options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID,
            collection_name:
              options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME,
            partial_definition: `${model.name} ${relationName} ${entityName}`,
            full_definition: `${model.name} ${relationName} ${entityName}`,
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * NOTE: Previous methods for involvements, temporal context, and location context
   * have been removed as they don't fit the new quintessential schema structure.
   * The temporal aspects are now handled via location_in_time in IndividualOccurrence.
   * The involvements concept needs to be reimplemented at a higher level if needed.
   */

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: OccurrenceModel): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfOccurrence;
      // Collect from supertypes
      if (kindModel.supertypes) {
        uids.push(...kindModel.supertypes);
      }
    } else if (model.nature === "individual") {
      const individualModel = model as IndividualOccurrence;
      // Collect from classifiers
      if (individualModel.classifiers) {
        uids.push(...individualModel.classifiers);
      }
      // Collect UIDs from involvements tuples
      if (individualModel.involvements) {
        for (const involvement of individualModel.involvements) {
          const [entity, relation] = involvement;
          // Extract entity UID
          if (typeof entity === "number") {
            uids.push(entity);
          } else if (entity && typeof entity === "object") {
            uids.push((entity as any).uid);
          }
          // Extract relation UID
          if (typeof relation === "number") {
            uids.push(relation);
          } else if (
            relation &&
            typeof relation === "object" &&
            (relation as any).uid
          ) {
            uids.push((relation as any).uid);
          }
        }
      }
    }

    // Return unique UIDs
    return [...new Set(uids)];
  }

  /**
   * Batch resolve entity names from UIDs
   */
  private async resolveNames(uids: number[]): Promise<Map<number, string>> {
    if (!uids || uids.length === 0) {
      return new Map();
    }

    try {
      const response = await this.nameReader.getNameBatch(uids, []);
      const nameMap = new Map<number, string>();

      response.names.forEach((item) => {
        nameMap.set(item.uid, item.name);
      });

      return nameMap;
    } catch (error) {
      this.logger.warn("Failed to resolve names, using placeholders", error);
      return new Map();
    }
  }
}
