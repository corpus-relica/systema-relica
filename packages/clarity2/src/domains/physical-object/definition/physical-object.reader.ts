import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfPhysicalObject } from "../shared/physical-object.types";
import { PHYSICAL_OBJECT_RELATION_UIDS } from "../shared/physical-object.constants";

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

      // Get definitive aspects using different relation types
      const definitiveQualAspects = await this.archivistService.getCoreSample(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.QUAL_ASP_REL_TYPE_UID,
        visibleCollections,
      );

      const definitiveQuantAspects = await this.archivistService.getCoreSample(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.QUANT_ASP_REL_TYPE_UID,
        visibleCollections,
      );

      const definitiveIntrnAspects = await this.archivistService.getCoreSample(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.INTRN_ASP_REL_TYPE_UID,
        visibleCollections,
      );

      // Get possible roles
      const possibleRolesResult = await this.archivistService.getCoreSample(
        uid,
        PHYSICAL_OBJECT_RELATION_UIDS.CAN_HAVE_ROLE_REL_TYPE_UID,
        visibleCollections,
      );

      const possibleRoles: number[] = [];
      possibleRolesResult.forEach((role: any) => {
        if (role.rh_object_uid) {
          possibleRoles.push(role.rh_object_uid);
        }
      });

      return {
        ...baseModel,
        category: "physical-object",
        definitive_kinds_of_aspects: [
          ...definitiveQualAspects,
          ...definitiveQuantAspects,
          ...definitiveIntrnAspects,
        ],
        possible_kinds_of_roles: possibleRoles,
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
