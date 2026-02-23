import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfAspect } from "../shared/aspect.types";

/**
 * Aspect Definition Reader
 * Handles retrieval operations for kinds of aspects (types/classes)
 * Renamed from AspectRetrievalService as part of domains-first refactoring
 */
@Injectable()
export class AspectReader {
  private readonly logger = new Logger(AspectReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  /**
   * Retrieve kind of aspect model
   */
  async retrieveKindOfAspectModel(uid: number, visibleCollections: number[] = []): Promise<KindOfAspect> {
    try {
      this.logger.debug(`Retrieving kind of aspect model for UID: ${uid}`);

      // Get base entity model
      const baseModel =
        await this.entityModelService.retrieveKindOfEntityModel(uid, visibleCollections);

      return {
        ...baseModel,
        category: "aspect",
        // TODO: Add aspect-specific properties from Clojure service
        // Properties to add in future:
        // - possible_possessors: entities that can have this aspect
        // - qualifications: possible qualifications for this aspect
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of aspect model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
