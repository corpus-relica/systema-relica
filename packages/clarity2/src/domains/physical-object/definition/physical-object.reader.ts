import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfPhysicalObject } from "../shared/physical-object.types";
import { PHYSICAL_OBJECT_RELATION_UIDS } from "../shared/physical-object.constants";
import { definingAspectsOf, grantsOf, nearestFirstOf } from "../../kind-grants";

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
    uid: number,
    visibleCollections: number[] = [],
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

      // Get possible roles
      const possibleRolesResult = await this.archivistService.getCoreSample(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.CAN_HAVE_ROLE_REL_TYPE_UID,
        visibleCollections,
      );

      const nearestFirst = await nearestFirstOf(
        this.archivistService,
        uid,
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "physical-object",
        definitive_kinds_of_aspects: await definingAspectsOf(
          this.archivistService,
          uid,
          nearestFirst,
          visibleCollections,
        ),
        possible_kinds_of_roles: grantsOf(
          possibleRolesResult,
          uid,
          nearestFirst,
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
