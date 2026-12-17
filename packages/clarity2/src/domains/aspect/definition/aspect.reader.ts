import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfAspect } from "../shared/aspect.types";
import { Uid } from "@relica/types";

/**
 * Aspect Definition Reader
 * Handles retrieval operations for kinds of aspects (types/classes)
 * Renamed from AspectRetrievalService as part of domains-first refactoring
 */
@Injectable()
export class AspectReader {
  private readonly logger = new Logger(AspectReader.name);

  constructor(private readonly entityModelService: EntityBaseService) {}

  /**
   * Retrieve kind of aspect model
   */
  async retrieveKindOfAspectModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<KindOfAspect> {
    try {
      this.logger.debug(`Retrieving kind of aspect model for UID: ${uid}`);

      // The base kind model, with its values (#1156, #1226).
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      return { ...baseModel, category: "aspect" };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of aspect model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
