import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfState } from "../../../types/semantic-models";
import { definingAspectsOf, nearestFirstOf } from "../../kind-grants";
import { otherRelations } from "../../one-step";

/**
 * State Definition Reader (#1155)
 * A kind of state: the common kind model, plus the aspects every state of
 * the kind has by definition, which the Kind of State form writes (#1115).
 */
@Injectable()
export class StateReader {
  private readonly logger = new Logger(StateReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  async retrieveKindOfStateModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfState> {
    try {
      this.logger.debug(`Retrieving kind of state model for UID: ${uid}`);

      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );
      const [nearestFirst, facts] = await Promise.all([
        nearestFirstOf(this.archivistService, uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      const definingAspects = await definingAspectsOf(
        this.archivistService,
        uid,
        nearestFirst,
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "state",
        definitive_kinds_of_aspects: definingAspects,
        // The rest (#1228): the grants the section shows are covered by
        // fact (Archivist's core sample decides which it finds, #1251).
        other_relations: otherRelations(
          uid,
          facts,
          [],
          new Set(definingAspects.map((g) => g.factUid)),
        ),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of state model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
