import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import {
  KindOfOccurrence,
  IndividualOccurrence,
  OccurrenceModel,
} from "../shared/occurrence.types";

/**
 * Occurrence Definition Reader
 * Handles retrieval operations for occurrences
 *
 * BREAKING CHANGE: Now returns quintessential schema structures
 * KindOfOccurrence and IndividualOccurrence from @relica/types
 */
@Injectable()
export class OccurrenceReader {
  private readonly logger = new Logger(OccurrenceReader.name);

  constructor(private readonly entityModelService: EntityBaseService) {}

  /**
   * Retrieve occurrence model (auto-detects kind vs individual)
   */
  async retrieveOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<OccurrenceModel> {
    try {
      this.logger.debug(`Retrieving occurrence model for UID: ${uid}`);

      // Try to retrieve as individual first, if that fails, try as kind
      try {
        const individualModel =
          await this.entityModelService.retrieveIndividualEntityModel(
            uid,
            visibleCollections,
          );
        if (individualModel) {
          return this.retrieveIndividualOccurrenceModel(
            uid,
            visibleCollections,
          );
        }
      } catch (error) {
        // Not an individual, try as kind
      }

      // Try as kind
      return this.retrieveKindOfOccurrenceModel(uid, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to retrieve occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve kind of occurrence model
   */
  async retrieveKindOfOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfOccurrence> {
    try {
      this.logger.debug(`Retrieving kind of occurrence model for UID: ${uid}`);

      // Get base entity model
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      // Ensure it conforms to KindOfOccurrence structure
      const occurrenceModel: KindOfOccurrence = {
        uid: baseModel.uid,
        name: baseModel.name,
        nature: "kind" as const,
        category: "occurrence" as const,
        definitions: baseModel.definitions || [],
        supertypes: baseModel.supertypes || [],
        values: baseModel.values,
        values_total: baseModel.values_total,
        value_of: baseModel.value_of,
      };

      return occurrenceModel;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve individual occurrence model
   */
  async retrieveIndividualOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(
        `Retrieving individual occurrence model for UID: ${uid}`,
      );

      // Get base entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // Ensure it conforms to IndividualOccurrence structure
      const occurrenceModel: IndividualOccurrence = {
        uid: baseModel.uid,
        name: baseModel.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: baseModel.classifiers || [],
        // These fields would need to be populated from additional fact queries
        location_in_time: undefined, // TODO: Query for temporal relationships
        involvements: undefined, // TODO: Query for involvement relationships
      };

      // TODO: Query for temporal context (location_in_time)
      // This would involve querying for facts with rel_type_uid = PERIOD_OF_OCCURRENCE_UID

      // TODO: Query for involved entities
      // This would involve querying for facts with rel_type_uid = INVOLVES_UID

      return occurrenceModel;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve multiple occurrence models
   */
  async retrieveOccurrenceModels(uids: number[]): Promise<OccurrenceModel[]> {
    const models: OccurrenceModel[] = [];

    for (const uid of uids) {
      try {
        const model = await this.retrieveOccurrenceModel(uid);
        models.push(model);
      } catch (error) {
        this.logger.warn(
          `Failed to retrieve occurrence model for UID: ${uid}`,
          error,
        );
        // Continue with other UIDs even if one fails
      }
    }

    return models;
  }
}
