import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { INFORMATION_RELATION_UIDS } from "../shared/information.constants";
import { otherRelations, related } from "../../one-step";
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

      // The base kind model: its values are its pieces of information
      // (#1121), and it says what it is a value of, if it is a piece itself
      // (#1156, #1226).
      const [baseModel, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      return {
        ...baseModel,
        category: "information",
        // What it is by definition information about (#1233): kind > 5620
        // > subject kind, information first as the library stores it.
        about: related(uid, facts, INFORMATION_RELATION_UIDS.ABOUT_KIND, "lh"),
        other_relations: otherRelations(uid, facts, [
          { rels: INFORMATION_RELATION_UIDS.ABOUT_KIND, selfOn: "lh" },
        ]),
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
