import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfInformation } from "../shared/information.types";

/**
 * Information Definition Reader
 * Handles retrieval operations for kinds of information (types/classes,
 * e.g. "document", "note" as kinds).
 *
 * Replaces the #866 stopgap that routed information kinds through the
 * aspect reader (which reported category "aspect").
 */
@Injectable()
export class InformationReader {
  private readonly logger = new Logger(InformationReader.name);

  constructor(private readonly entityModelService: EntityBaseService) {}

  /**
   * Retrieve kind of information model
   */
  async retrieveKindOfInformationModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfInformation> {
    try {
      this.logger.debug(`Retrieving kind of information model for UID: ${uid}`);

      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "information",
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of information model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
