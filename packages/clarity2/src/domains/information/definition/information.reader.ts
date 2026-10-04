import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import {
  ArchivistService,
  KIND_VALUES_SHOWN,
} from "../../../foundation/core/archivist/archivist.service";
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

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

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

      // Its values are its pieces of information (#1121); and what it is a
      // value of, if it is a piece itself (#1156).
      const { values, total, valueOf } =
        await this.archivistService.getKindValues(
          uid,
          visibleCollections,
          KIND_VALUES_SHOWN,
        );

      return {
        ...baseModel,
        category: "information",
        values,
        values_total: total,
        value_of: valueOf,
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
