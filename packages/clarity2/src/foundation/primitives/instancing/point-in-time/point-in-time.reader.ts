import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../core/archivist/archivist.service";
import { PointInTimeIndividualAspect } from "../../../../types/semantic-models";
import { HAS_ON_SCALE_AS_VALUE } from "../../../../constants/temporal-entities.constants";
import { msOfTimeValueName } from "../time-value";

/**
 * Point-in-Time Reader Service
 *
 * Specialized reader for point-in-time temporal aspects.
 * Retrieves and enriches point-in-time data with formatted timestamps
 * and period relationships.
 */
@Injectable()
export class PointInTimeReader {
  private readonly logger = new Logger(PointInTimeReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  /**
   * Enriches a point-in-time aspect with temporal data
   *
   * @param baseModel - The base individual aspect model
   * @returns Enriched point-in-time aspect model
   */
  async enrichPointInTimeAspect(
    baseModel: any,
    visibleCollections: number[] = [],
  ): Promise<PointInTimeIndividualAspect> {
    try {
      this.logger.debug(
        `Enriching point-in-time aspect for UID: ${baseModel.uid}`,
      );

      // Get timestamp value
      const timestampValue = await this.retrieveTimestampValue(
        baseModel.uid,
        visibleCollections,
      );

      // Find periods where this point is the start
      // Note: We need to find facts where this point is the RH object
      // This requires a different approach - we'll get all facts and filter
      // TODO: Consider adding inverse relationship query to ArchivistService
      const isStartOfPeriods: number[] = [];
      const isEndOfPeriods: number[] = [];

      // Format timestamps; a point with no readable value has no time.
      const unixTimeMs = timestampValue;
      const date = unixTimeMs === null ? null : new Date(unixTimeMs);
      const isoString = date ? date.toISOString() : null;
      const formattedDisplay = date
        ? this.formatTimestampForDisplay(date)
        : null;

      return {
        ...baseModel,
        type: "point_in_time",
        timestamp_value: timestampValue,
        unix_time_ms: unixTimeMs,
        iso_string: isoString,
        formatted_display: formattedDisplay,
        is_start_of_periods: isStartOfPeriods,
        is_end_of_periods: isEndOfPeriods,
      };
    } catch (error) {
      this.logger.error(
        `Failed to enrich point-in-time aspect ${baseModel.uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * The point's time in ms: the NAME of its value (point > 5025 > value),
   * never the value's UID (#1226), or null if it has none.
   *
   * @param uid - The UID of the point-in-time
   * @returns The time in ms, or null
   */
  private async retrieveTimestampValue(
    uid: number,
    visibleCollections: number[],
  ): Promise<number | null> {
    try {
      // Get timestamp value using "has on scale as value" relation
      const valueResult = await this.archivistService.getRelatedFacts(
        uid,
        HAS_ON_SCALE_AS_VALUE,
        visibleCollections,
      );

      if (valueResult.length === 0) {
        this.logger.warn(`No timestamp value found for point-in-time ${uid}`);
        return null;
      }

      return msOfTimeValueName(valueResult[0].rh_object_name);
    } catch (error) {
      this.logger.error(`Failed to retrieve timestamp value for ${uid}`, error);
      throw error;
    }
  }

  /**
   * Formats a date for human-readable display
   *
   * @param date - The date to format
   * @returns Formatted date string
   */
  private formatTimestampForDisplay(date: Date): string {
    // Format: "YYYY-MM-DD HH:mm:ss UTC"
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    const hours = String(date.getUTCHours()).padStart(2, "0");
    const minutes = String(date.getUTCMinutes()).padStart(2, "0");
    const seconds = String(date.getUTCSeconds()).padStart(2, "0");

    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds} UTC`;
  }

  /**
   * Checks if an aspect is a point-in-time based on its classifier
   *
   * @param classifierUid - The classifier UID of the aspect
   * @returns True if the aspect is a point-in-time
   */
  isPointInTime(classifierUid: number): boolean {
    // 550023 is the UID for "point in time" classification
    return classifierUid === 550023;
  }
}
