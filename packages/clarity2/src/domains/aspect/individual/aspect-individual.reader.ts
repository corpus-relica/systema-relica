import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualAspect } from "../shared/aspect.types";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import {
  POINT_IN_TIME_UID,
  PERIOD_IN_TIME_UID,
  IS_CLASSIFIED_AS,
} from "../../../constants/temporal-entities.constants";

/**
 * Aspect Individual Reader Service
 *
 * Handles retrieval operations for individual aspects.
 * Individual aspects are specific instances (e.g., "the red color of John's car")
 * as opposed to kinds of aspects (e.g., "red" as a color type).
 */
@Injectable()
export class AspectIndividualReader {
  private readonly logger = new Logger(AspectIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    private readonly pointInTimeReader: PointInTimeReader,
    private readonly periodInTimeReader: PeriodInTimeReader,
  ) {}

  /**
   * Retrieve individual aspect model
   * Migrated from AspectReader
   *
   * @param uid - The UID of the individual aspect
   * @returns Individual aspect model with all properties
   */
  async retrieveIndividualAspectModel(uid: number, visibleCollections: number[] = []): Promise<IndividualAspect> {
    try {
      this.logger.debug(`Retrieving individual aspect model for UID: ${uid}`);

      // Get base individual entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(uid, visibleCollections);

      // Check if this is a temporal aspect
      const classifierUid = await this.getAspectClassifier(uid, visibleCollections);

      // Handle point-in-time aspects
      if (classifierUid === POINT_IN_TIME_UID) {
        this.logger.debug(`Detected point-in-time aspect: ${uid}`);
        // Get basic aspect properties first
        const basicAspectModel = await this.getBasicAspectModel(uid, baseModel, visibleCollections);
        // Enrich with temporal data
        return await this.pointInTimeReader.enrichPointInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      // Handle period-in-time aspects
      if (classifierUid === PERIOD_IN_TIME_UID) {
        this.logger.debug(`Detected period-in-time aspect: ${uid}`);
        // Get basic aspect properties first
        const basicAspectModel = await this.getBasicAspectModel(uid, baseModel, visibleCollections);
        // Enrich with temporal data
        return await this.periodInTimeReader.enrichPeriodInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      // Default handling for non-temporal aspects
      return await this.getBasicAspectModel(uid, baseModel, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual aspect model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get the basic aspect model with standard properties
   *
   * @param uid - The UID of the aspect
   * @param baseModel - The base entity model
   * @returns Basic aspect model
   */
  private async getBasicAspectModel(
    uid: number,
    baseModel: any,
    visibleCollections: number[],
  ): Promise<IndividualAspect> {
    // Get entities that possess this aspect
    const possessedByResult = await this.archivistService.getRelatedFacts(
      uid,
      1727, // is possessed by
      visibleCollections,
    );
    const possessedBy = possessedByResult.map(
      (fact: any) => fact.lh_object_uid,
    );

    // Get qualification value if this is a quantified aspect
    const qualificationResult = await this.archivistService.getRelatedFacts(
      uid,
      5025, // has as qualification
      visibleCollections,
    );
    const qualificationValue =
      qualificationResult.length > 0
        ? qualificationResult[0].rh_object_uid
        : null;

    return {
      ...baseModel,
      category: "aspect",
      // Individual aspect-specific properties
      possessed_by: possessedBy, // Entities that have this aspect instance
      qualification_value: qualificationValue, // If this is a quantified aspect
    };
  }

  /**
   * Get the classifier UID for an aspect
   *
   * @param uid - The UID of the aspect
   * @returns The classifier UID or null
   */
  private async getAspectClassifier(uid: number, visibleCollections: number[]): Promise<number | null> {
    try {
      // Get the kind/classifier of this individual
      const classificationResult = await this.archivistService.getRelatedFacts(
        uid,
        IS_CLASSIFIED_AS,
        visibleCollections,
      );

      if (classificationResult.length > 0) {
        return classificationResult[0].rh_object_uid;
      }

      return null;
    } catch (error) {
      this.logger.error(`Failed to get classifier for aspect ${uid}`, error);
      return null;
    }
  }

  /**
   * List all individual aspects of a specific kind
   *
   * @param kindUid - The UID of the kind of aspect
   * @returns Array of individual aspect models
   */
  async listIndividualAspectsOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualAspect[]> {
    try {
      this.logger.debug(`Listing individual aspects of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      // Retrieve full models for each individual
      const aspectModels = await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualAspectModel(ind.uid, visibleCollections),
        ),
      );

      return aspectModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual aspects of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual aspect
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual aspect
   */
  async isIndividualAspect(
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

      // Then check if its kind is an aspect type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has aspect (790229) as a supertype
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // Check if any supertype is the aspect entity (790229)
      return supertypes.some((st: any) => st.rh_object_uid === 790229);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual aspect`,
        error,
      );
      throw error;
    }
  }
}
