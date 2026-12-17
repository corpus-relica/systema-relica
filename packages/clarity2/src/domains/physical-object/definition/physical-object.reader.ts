import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfPhysicalObject } from "../shared/physical-object.types";
import {
  definingAspectsOf,
  nearestFirstOf,
  possibleRolesOf,
} from "../../kind-grants";
import { otherRelations } from "../../one-step";
import { Uid } from "@relica/types";

/**
 * Physical Object Definition Reader
 * Handles retrieval operations for kinds of physical objects (types/classes)
 * Renamed from PhysicalObjectRetrievalService as part of domains-first refactoring
 */
@Injectable()
export class PhysicalObjectReader {
  private readonly logger = new Logger(PhysicalObjectReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  /**
   * Retrieve kind of physical object model
   * Port from retrieve-kind-of-physical-object-model
   */
  async retrieveKindOfPhysicalObjectModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<KindOfPhysicalObject> {
    try {
      this.logger.debug(
        `Retrieving kind of physical object model for UID: ${uid}`,
      );

      // Get base entity model
      const baseModel = await this.entityModelService.retrieveKindOfEntityModel(
        uid,
        visibleCollections,
      );

      const [nearestFirst, facts] = await Promise.all([
        nearestFirstOf(this.archivistService, uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      // Its possible roles and defining aspects, read by role (#1251).
      const [possibleRoles, definingAspects] = await Promise.all([
        possibleRolesOf(
          this.archivistService,
          uid,
          nearestFirst,
          visibleCollections,
        ),
        definingAspectsOf(
          this.archivistService,
          uid,
          nearestFirst,
          visibleCollections,
        ),
      ]);

      return {
        ...baseModel,
        category: "physical-object",
        definitive_kinds_of_aspects: definingAspects,
        possible_kinds_of_roles: possibleRoles,
        // The rest (#1228): the grants its sections show are covered by
        // fact, its own and inherited ones alike.
        other_relations: otherRelations(
          uid,
          facts,
          [],
          new Set([...definingAspects, ...possibleRoles].map((g) => g.factUid)),
        ),
        // TODO: Add other properties as needed
        // possible_kinds_of_aspects: [],
        // required_kinds_of_aspects: [],
        // definitive_kinds_of_involvements: [],
        // etc.
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of physical object model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
