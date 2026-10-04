import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualOccurrence } from "../shared/occurrence.types";
import { OCCURRENCE_RELATION_UIDS } from "../shared/occurrence.constants";

/**
 * Occurrence Individual Reader Service
 *
 * BREAKING CHANGE: Now returns IndividualOccurrence from quintessential schemas
 *
 * Handles retrieval operations for individual occurrences.
 * Individual occurrences are specific instances (e.g., "the meeting on 2025-01-14")
 * as opposed to kinds of occurrences (e.g., "meeting" as a type).
 */
@Injectable()
export class OccurrenceIndividualReader {
  private readonly logger = new Logger(OccurrenceIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Retrieve individual occurrence model
   *
   * @param uid - The UID of the individual occurrence
   * @returns Individual occurrence model conforming to quintessential schema
   */
  async retrieveIndividualOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(
        `Retrieving individual occurrence model for UID: ${uid}`,
      );

      // Get base individual entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // Get temporal location information
      const location_in_time_result =
        await this.archivistService.getRelatedFacts(
          uid,
          OCCURRENCE_RELATION_UIDS.LOCATION_IN_TIME_UID,
          visibleCollections,
        );

      // Handle location_in_time according to quintessential schema
      // Can be a number, an object (IndividualPointInTime or IndividualPeriodOfTime), or null
      let location_in_time: number | any | null = null;

      if (location_in_time_result.length > 0) {
        // For now, just use the UID
        // TODO: Could potentially fetch the full temporal entity model
        location_in_time = location_in_time_result[0].rh_object_uid;
      }

      // Get involved entities information
      const involved_result = await this.archivistService.getRelatedFacts(
        uid,
        OCCURRENCE_RELATION_UIDS.INVOLVEMENT_IN_OCCURRENCE_UID,
        visibleCollections,
      );

      // Map to array of UIDs or IndividualPhysicalObject references
      const involved = involved_result.map((fact) => [
        fact.rh_object_uid,
        fact.rel_type_uid,
      ]);

      this.logger.debug(
        `Retrieved individual occurrence: ${baseModel.name} with ${involved.length} involved entities`,
      );

      // Ensure it conforms to IndividualOccurrence structure from quintessential schema
      const occurrenceModel: IndividualOccurrence = {
        uid: baseModel.uid,
        name: baseModel.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: baseModel.classifiers || [],
        // Optional fields
        location_in_time: location_in_time || undefined,
        involvements: involved.length > 0 ? involved : undefined,
      };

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
   * List all individual occurrences of a specific kind
   *
   * @param kindUid - The UID of the kind of occurrence
   * @returns Array of individual occurrence models conforming to quintessential schema
   */
  async listIndividualOccurrencesOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence[]> {
    try {
      this.logger.debug(`Listing individual occurrences of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      // Retrieve full models for each individual
      const occurrenceModels = await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualOccurrenceModel(ind.uid, visibleCollections),
        ),
      );

      return occurrenceModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual occurrences of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual occurrence
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual occurrence
   */
  async isIndividualOccurrence(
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

      // Then check if its kind is an occurrence type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has the occurrence root (193671) as a supertype.
      // NB: 970002 was used here before #893 — that UID is INFORMATION, not
      // occurrence (established as its own quintessential category in #866).
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      return supertypes.some((st: any) => Number(st.rh_object_uid) === 193671);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual occurrence`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve multiple individual occurrence models
   *
   * @param uids - Array of UIDs to retrieve
   * @returns Array of individual occurrence models
   */
  async retrieveIndividualOccurrenceModels(
    uids: number[],
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence[]> {
    const models: IndividualOccurrence[] = [];

    for (const uid of uids) {
      try {
        const model = await this.retrieveIndividualOccurrenceModel(
          uid,
          visibleCollections,
        );
        models.push(model);
      } catch (error) {
        this.logger.warn(
          `Failed to retrieve individual occurrence model for UID: ${uid}`,
          error,
        );
        // Continue with other UIDs even if one fails
      }
    }

    return models;
  }
}
