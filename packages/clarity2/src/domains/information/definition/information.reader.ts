import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { INFORMATION_RELATION_UIDS } from "../shared/information.constants";
import {
  loadReadings,
  otherRelations,
  relatedAs,
  relationsIn,
} from "../../one-step";
import { KindOfInformation } from "../shared/information.types";
import { Uid } from "@relica/types";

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
    uid: Uid,
    visibleCollections: Uid[] = [],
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

      const ABOUT_KIND = INFORMATION_RELATION_UIDS.ABOUT_KIND;
      const book = await loadReadings(
        this.archivistService,
        relationsIn(facts, ABOUT_KIND),
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "information",
        // What it is by definition information about (#1233, #1248): 5620
        // with the information as its role 2, whichever way it is stored
        // (the library's "incident report is by definition information
        // about a incident", backward phrase).
        about: relatedAs(uid, facts, ABOUT_KIND, 2, book),
        other_relations: otherRelations(
          uid,
          facts,
          [{ rels: ABOUT_KIND, plays: 2 }],
          new Set(),
          book,
        ),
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
