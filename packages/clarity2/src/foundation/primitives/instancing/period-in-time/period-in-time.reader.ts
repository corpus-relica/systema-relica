import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../core/archivist/archivist.service";
import { PeriodInTimeIndividualAspect } from "../../../../types/semantic-models";
import {
  HAS_ON_SCALE_AS_VALUE,
  BEGINS_AT,
  TERMINATES_AT,
} from "../../../../constants/temporal-entities.constants";
import { msOfTimeValueName } from "../time-value";
import { Uid } from "@relica/types";

/**
 * Period-in-Time Reader Service
 *
 * Specialized reader for period-in-time temporal aspects.
 * Retrieves start and end points, calculates durations,
 * and enriches period data with temporal information.
 */
@Injectable()
export class PeriodInTimeReader {
  private readonly logger = new Logger(PeriodInTimeReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  /**
   * Enriches a period-in-time aspect with temporal data
   *
   * @param baseModel - The base individual aspect model
   * @returns Enriched period-in-time aspect model
   */
  async enrichPeriodInTimeAspect(
    baseModel: any,
    visibleCollections: Uid[] = [],
  ): Promise<PeriodInTimeIndividualAspect> {
    try {
      this.logger.debug(
        `Enriching period-in-time aspect for UID: ${baseModel.uid}`,
      );

      // Get start point
      const startPoint = await this.retrieveStartPoint(
        baseModel.uid,
        visibleCollections,
      );

      // Get end point
      const endPoint = await this.retrieveEndPoint(
        baseModel.uid,
        visibleCollections,
      );

      // Calculate duration if both points exist
      let durationMs: number | undefined;
      if (startPoint && endPoint) {
        durationMs = endPoint.unix_time_ms - startPoint.unix_time_ms;
      }

      return {
        ...baseModel,
        type: "period_in_time",
        start_point: startPoint,
        end_point: endPoint,
        duration_ms: durationMs,
      };
    } catch (error) {
      this.logger.error(
        `Failed to enrich period-in-time aspect ${baseModel.uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieves the start point of a period
   *
   * @param periodUid - The UID of the period
   * @returns The start point data or undefined
   */
  private async retrieveStartPoint(
    periodUid: Uid,
    visibleCollections: Uid[],
  ): Promise<
    { uid: Uid; timestamp: string; unix_time_ms: number } | undefined
  > {
    try {
      // Get start point using "begins at" relation
      const startResult = await this.archivistService.getRelatedFacts(
        periodUid,
        BEGINS_AT,
        visibleCollections,
      );

      if (startResult.length === 0) {
        this.logger.debug(`No start point found for period ${periodUid}`);
        return undefined;
      }

      const pointUid = startResult[0].rh_object_uid;
      const timestampValue = await this.retrievePointUnixMillis(
        pointUid,
        visibleCollections,
      );

      if (timestampValue === undefined) {
        return undefined;
      }

      const unixTimeMs = Number(timestampValue);
      const timestamp = new Date(unixTimeMs).toISOString();

      return {
        uid: pointUid,
        timestamp,
        unix_time_ms: unixTimeMs,
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve start point for period ${periodUid}`,
        error,
      );
      return undefined;
    }
  }

  /**
   * Retrieves the end point of a period
   *
   * @param periodUid - The UID of the period
   * @returns The end point data or undefined
   */
  private async retrieveEndPoint(
    periodUid: Uid,
    visibleCollections: Uid[],
  ): Promise<
    { uid: Uid; timestamp: string; unix_time_ms: number } | undefined
  > {
    try {
      // Get end point using "terminates at" relation
      const endResult = await this.archivistService.getRelatedFacts(
        periodUid,
        TERMINATES_AT,
        visibleCollections,
      );

      if (endResult.length === 0) {
        this.logger.debug(`No end point found for period ${periodUid}`);
        return undefined;
      }

      const pointUid = endResult[0].rh_object_uid;
      const timestampValue = await this.retrievePointUnixMillis(
        pointUid,
        visibleCollections,
      );

      if (timestampValue === undefined) {
        return undefined;
      }

      const unixTimeMs = Number(timestampValue);
      const timestamp = new Date(unixTimeMs).toISOString();

      return {
        uid: pointUid,
        timestamp,
        unix_time_ms: unixTimeMs,
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve end point for period ${periodUid}`,
        error,
      );
      return undefined;
    }
  }

  /**
   * Retrieves the timestamp value for a point-in-time
   *
   * @param pointUid - The UID of the point-in-time
   * @returns The timestamp value or undefined
   */
  private async retrievePointUnixMillis(
    pointUid: Uid,
    visibleCollections: Uid[],
  ): Promise<number | undefined> {
    try {
      // Get timestamp value using "has on scale as value" relation
      const valueResult = await this.archivistService.getRelatedFacts(
        pointUid,
        HAS_ON_SCALE_AS_VALUE,
        visibleCollections,
      );

      if (valueResult.length === 0) {
        this.logger.warn(`No timestamp value found for point ${pointUid}`);
        return undefined;
      }

      // parseInt read "1.75572E+12" as 1 (#1226).
      return msOfTimeValueName(valueResult[0].rh_object_name) ?? undefined;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve timestamp for point ${pointUid}`,
        error,
      );
      return undefined;
    }
  }

  /**
   * Checks if an aspect is a period-in-time based on its classifier
   *
   * @param classifierUid - The classifier UID of the aspect
   * @returns True if the aspect is a period-in-time
   */
  isPeriodInTime(classifierUid: Uid): boolean {
    // 2064 is the UID for "period in time" classification
    return classifierUid === "2064";
  }

  /**
   * Formats duration in milliseconds to human-readable string
   *
   * @param durationMs - Duration in milliseconds
   * @returns Formatted duration string
   */
  formatDuration(durationMs: number): string {
    const seconds = Math.floor(durationMs / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) {
      return `${days} day${days !== 1 ? "s" : ""}, ${hours % 24} hour${hours % 24 !== 1 ? "s" : ""}`;
    } else if (hours > 0) {
      return `${hours} hour${hours !== 1 ? "s" : ""}, ${minutes % 60} minute${minutes % 60 !== 1 ? "s" : ""}`;
    } else if (minutes > 0) {
      return `${minutes} minute${minutes !== 1 ? "s" : ""}, ${seconds % 60} second${seconds % 60 !== 1 ? "s" : ""}`;
    } else {
      return `${seconds} second${seconds !== 1 ? "s" : ""}`;
    }
  }
}
