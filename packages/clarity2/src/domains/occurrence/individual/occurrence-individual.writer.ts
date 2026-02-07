import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  IndividualOccurrence,
  OccurrenceModel,
} from "../shared/occurrence.types";
import {
  OCCURRENCE_RELATION_UIDS,
  OCCURRENCE_MODEL_TYPES,
  OCCURRENCE_DEFAULTS,
} from "../shared/occurrence.constants";

/**
 * Occurrence Individual Writer Service
 *
 * BREAKING CHANGE: Now works with IndividualOccurrence from quintessential schemas
 *
 * Handles creation and modification operations for individual occurrences.
 * Individual occurrences are specific instances that are classified as
 * occurrences rather than specialized from occurrence types.
 */
@Injectable()
export class OccurrenceIndividualWriter implements FactGenerator {
  private readonly logger = new Logger(OccurrenceIndividualWriter.name);

  constructor(
    private readonly validator: OccurrenceValidator,
    private readonly individualBaseService: IndividualBaseService,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE;
  }

  getSupportedTypes(): string[] {
    return [OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE];
  }

  validateModel(model: unknown): ValidationResult {
    // Use the new validator that works with quintessential schemas
    console.log("Validating individual occurrence model:", model);
    return this.validator.validateIndividualOccurrence(model);
  }

  async generateFacts(
    model: OccurrenceModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating physical object facts", {
      preview: options.preview,
      allowPartial: options.allowPartial,
      modelName: model.name,
    });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    // Validate the model first
    const validation = this.validateModel(model);
    if (!validation.valid) {
      throw new Error(
        `Invalid individual occurrence model: ${validation.errors.join(", ")}`,
      );
    }

    // Ensure it's an individual occurrence
    if (model.nature !== "individual") {
      throw new Error(
        `Expected individual occurrence, got nature: ${model.nature}`,
      );
    }

    const individualModel = model as IndividualOccurrence;

    this.logger.debug(
      `Generating facts for individual occurrence: ${individualModel.name}`,
    );

    try {
      const facts = await this.generateIndividualOccurrenceFacts(
        individualModel,
        options,
        nameMap,
      );

      this.logger.debug(
        `Generated ${facts.length} facts for individual occurrence: ${individualModel.name}`,
      );

      return facts;
    } catch (error) {
      this.logger.error(
        `Error generating individual occurrence facts: ${error.message}`,
        error.stack,
      );
      throw new Error(
        `Individual occurrence fact generation failed: ${error.message}`,
      );
    }
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: IndividualOccurrence): number[] {
    const uids: number[] = [];

    if (model.nature === "individual") {
      const individualModel = model as IndividualOccurrence;

      // Collect from supertypes
      uids.push(...(individualModel.classifiers || []));
      uids.push(individualModel.meta.collection as number);

      // Collect from
      const pdoc = individualModel.period_of_occurrence;
      if (typeof pdoc === "number") uids.push(pdoc);
      else if (pdoc?.uid) uids.push(pdoc.uid);

      const ploc = individualModel.place_of_occurrence;
      if (typeof ploc === "number") uids.push(ploc);
      else if (ploc?.uid) uids.push(ploc.uid);

      // Collect from involved
      if (
        individualModel.involved &&
        Array.isArray(individualModel.involved) &&
        individualModel.involved.length > 0
      ) {
        individualModel.involved[0].forEach(([foo, bar]) => {
          if (typeof foo === "number") uids.push(foo);
          else if (foo?.uid) uids.push(foo.uid);

          if (typeof bar === "number") uids.push(bar);
          else if (bar?.uid) uids.push(bar.uid);
        });
      }
      // // Collect from roles
      // individualModel.defining_roles?.forEach((ref) => {
      //   if (typeof ref === "number") uids.push(ref);
      //   else if (ref?.uid) uids.push(ref.uid);
      // });

      // // Collect from roles
      // individualModel.defining_involvements?.forEach((ref) => {
      //   if (typeof ref === "number") uids.push(ref);
      //   else if (ref?.uid) uids.push(ref.uid);
      // });
    }

    // Return deduplicated array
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
      this.logger.debug(`Resolving names for ${uids.length} UIDs`);
      const response = await this.nameReader.getNameBatch(uids);
      const nameMap = new Map<number, string>();

      response.names.forEach((item) => {
        nameMap.set(item.uid, item.name);
      });

      this.logger.debug(`Successfully resolved ${nameMap.size} names`);
      return nameMap;
    } catch (error) {
      this.logger.warn("Failed to resolve names, using placeholders", error);
      return new Map();
    }
  }

  /**
   * Create a new individual occurrence
   *
   * @param model - The individual occurrence model to create
   * @returns The created individual occurrence with assigned UID
   */
  async createIndividualOccurrence(
    model: Partial<IndividualOccurrence>,
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(`Creating individual occurrence: ${model.name}`);

      // Ensure required fields are present
      if (!model.name) {
        throw new Error("Name is required for individual occurrence");
      }

      // Set defaults for required fields
      const completeModel: IndividualOccurrence = {
        uid: model.uid || OCCURRENCE_DEFAULTS.START_UID + 100000, // Generate a UID
        name: model.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: model.classifiers || [],
        location_in_time: model.location_in_time,
        involvements: model.involvements,
      };

      // Validate the complete model
      const validation =
        this.validator.validateIndividualOccurrence(completeModel);
      if (!validation.valid) {
        throw new Error(
          `Invalid individual occurrence: ${validation.errors.join(", ")}`,
        );
      }

      // Generate facts
      const facts = await this.generateIndividualOccurrenceFacts(completeModel);

      // Submit facts to Archivist
      if (facts.length > 0) {
        await this.archivistService.createFactBatch(facts);
      }

      return completeModel;
    } catch (error) {
      this.logger.error(`Failed to create individual occurrence`, error);
      throw error;
    }
  }

  /**
   * Generate facts for an individual occurrence
   *
   * @param model - The individual occurrence model
   * @param options - Optional fact generation options
   * @returns Array of facts representing the individual occurrence
   */
  private async generateIndividualOccurrenceFacts(
    model: IndividualOccurrence,
    options?: FactGenerationOptions,
    nameMap?: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const occurrenceUid = model.uid || OCCURRENCE_DEFAULTS.START_UID;
    const collectionUid = model.meta.collection;
    const collectionName = nameMap?.get(collectionUid);

    // Generate classification facts for each classifier
    if (model.classifiers && model.classifiers.length > 0) {
      for (const classifierUid of model.classifiers) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 1225, // is classified as a
          rel_type_name: "is classified as",
          rh_object_uid: classifierUid,
          rh_object_name:
            nameMap.get(classifierUid) || `occurrence-type-${classifierUid}`, // Would need lookup
          collection_uid: collectionUid,
          collection_name: collectionName,
          partial_definition: "",
          full_definition: `${model.name} is an individual occurrence`,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    } else {
      // is error
    }

    // Generate temporal context facts
    if (model.period_of_occurrence) {
      let temporalUid: number;
      let temporalName: string = "";

      if (typeof model.period_of_occurrence === "number") {
        temporalUid = model.period_of_occurrence;
        temporalName = `temporal-entity-${temporalUid}`;
      } else if (
        model.period_of_occurrence &&
        typeof model.period_of_occerrence === "object"
      ) {
        const temporal = model.period_of_occurrence as any;
        temporalUid = temporal.uid;
        temporalName = temporal.name || `temporal-entity-${temporalUid}`;
      }

      console.log(
        "Generating temporal fact for occurrence:",
        model.name,
        temporalUid,
        temporalName,
      );

      if (temporalUid) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 4872, //OCCURRENCE_RELATION_UIDS.LOCATION_IN_TIME_UID,
          rel_type_name: "occurs during",
          rh_object_uid: temporalUid,
          rh_object_name: nameMap.get(temporalUid) || temporalName,
          partial_definition: `${model.name} occurs during ${nameMap.get(temporalUid) || temporalName}`,
          collection_uid: collectionUid,
          collection_name: collectionName,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Generate temporal context facts
    if (model.place_of_occurrence) {
      let spatialUid: number;
      let spatialName: string = "";

      if (typeof model.place_of_occurrence === "number") {
        spatialUid = model.place_of_occurrence;
        spatialName = `spatial-entity-${spatialUid}`;
      } else if (
        model.place_of_occurrence &&
        typeof model.place_of_occerrence === "object"
      ) {
        const spatial = model.place_of_occurrence as any;
        spatialUid = spatial.uid;
        spatialName = spatial.name || `spatial-entity-${spatialUid}`;
      }

      console.log(
        "Generating spatial fact for occurrence:",
        model.name,
        spatialUid,
        spatialName,
      );

      if (spatialUid) {
        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 5083, //OCCURRENCE_RELATION_UIDS.LOCATION_IN_TIME_UID,
          rel_type_name: "has as place of occurrence",
          rh_object_uid: spatialUid,
          rh_object_name: nameMap.get(spatialUid) || spatialName,
          partial_definition: `${model.name} has as place of occurrence ${nameMap.get(spatialUid) || spatialName}`,
          collection_uid: collectionUid,
          collection_name: collectionName,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Generate involvement facts - now using tuples [entity, relation]
    if (
      model.involved &&
      Array.isArray(model.involved) &&
      model.involved.length > 0
    ) {
      console.log("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!11");
      console.log(model.involved[0]);
      console.log("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!11");

      for (const involvement of model.involved[0]) {
        // involvement is a tuple [entity, relation]
        const [entity, relation] = involvement;

        let entityUid: number;
        let entityName: string = "";
        let relationUid: number =
          OCCURRENCE_RELATION_UIDS.INVOLVEMENT_IN_OCCURRENCE_UID;
        let relationName: string = "has as involved";
        // Handle entity
        if (typeof entity === "number") {
          entityUid = entity;
          entityName = `entity-${entityUid}`;
        } else if (entity && typeof entity === "object") {
          entityUid = (entity as any).uid;
          entityName = (entity as any).name || `entity-${entityUid}`;
        }
        // Handle relation (if provided)
        if (relation) {
          if (typeof relation === "number") {
            relationUid = relation;
            relationName = `relation-${relation}`;
          } else if (relation && typeof relation === "object") {
            relationUid = (relation as any).uid || relationUid;
            relationName = (relation as any).name || relationName;
          }
        }

        entityName = nameMap.get(entityUid) || entityName;
        const relationNameResolved = nameMap.get(relationUid) || relationName;

        if (entityUid) {
          facts.push({
            lh_object_uid: occurrenceUid,
            lh_object_name: model.name,
            rel_type_uid: relationUid,
            rel_type_name: relationNameResolved,
            rh_object_uid: entityUid,
            rh_object_name: entityName,
            partial_definition: `${model.name} ${relationNameResolved} ${entityName}`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Update an existing individual occurrence
   *
   * @param uid - The UID of the occurrence to update
   * @param updates - Partial model with properties to update
   * @returns The updated individual occurrence
   */
  async updateIndividualOccurrence(
    uid: number,
    updates: Partial<IndividualOccurrence>,
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(`Updating individual occurrence ${uid}`);

      // TODO: Implement individual occurrence updates
      // This would involve:
      // 1. Retrieving the existing model
      // 2. Merging updates
      // 3. Validating the updated model
      // 4. Generating update facts
      // 5. Submitting to Archivist

      throw new Error("Individual occurrence update not yet implemented");
    } catch (error) {
      this.logger.error(`Failed to update individual occurrence ${uid}`, error);
      throw error;
    }
  }
}
