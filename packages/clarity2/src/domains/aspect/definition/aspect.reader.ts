import { Injectable, Logger } from "@nestjs/common";
import {
  ArchivistService,
  KIND_VALUES_SHOWN,
} from "../../../foundation/core/archivist/archivist.service";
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
  async retrieveKindOfAspectModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfAspect> {
    try {
      this.logger.debug(`Retrieving kind of aspect model for UID: ${uid}`);

      // Get base entity model
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      // Its values, and what it is a value of if it is one (#1156).
      const { values, total, valueOf } =
        await this.archivistService.getKindValues(
          uid,
          visibleCollections,
          KIND_VALUES_SHOWN,
        );

      return {
        ...baseModel,
        category: "aspect",
        values,
        values_total: total,
        value_of: valueOf,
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
