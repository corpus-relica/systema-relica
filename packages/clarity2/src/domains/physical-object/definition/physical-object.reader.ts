import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfPhysicalObject } from "../shared/physical-object.types";
import { PHYSICAL_OBJECT_RELATION_UIDS } from "../shared/physical-object.constants";
import { DefiningAspect, RoleGrant } from "../../../types/semantic-models";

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

      // The kind, then its supertypes, nearest first: the order the grants
      // are listed in.
      const nearestFirst = [
        uid,
        ...(await this.archivistService.getAncestors(uid, visibleCollections)),
      ];
      const possibleRoles = grantsOf(possibleRolesResult, uid, nearestFirst);

      return {
        ...baseModel,
        category: "physical-object",
        definitive_kinds_of_aspects: await this.withValues(
          grantsOf(
            [
              ...definitiveQualAspects,
              ...definitiveQuantAspects,
              ...definitiveIntrnAspects,
            ],
            uid,
            nearestFirst,
          ),
          visibleCollections,
        ),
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

  /**
   * Each defining aspect with the value it is by definition qualified as,
   * `aspect > 5283 > value` ("colour of a red car" is red), or null (#1201).
   */
  private async withValues(
    aspects: RoleGrant[],
    visibleCollections: number[],
  ): Promise<DefiningAspect[]> {
    const values = new Map<number, { uid: number; name: string } | null>();
    await Promise.all(
      [...new Set(aspects.map((aspect) => aspect.uid))].map(async (uid) => {
        const [fact] = await this.archivistService.getRelatedFacts(
          uid,
          PHYSICAL_OBJECT_RELATION_UIDS.QUALIFIED_BY_DEFINITION_UID,
          visibleCollections,
        );
        values.set(
          uid,
          fact
            ? {
                uid: Number(fact.rh_object_uid),
                name: fact.rh_object_name ?? "",
              }
            : null,
        );
      }),
    );
    return aspects.map((aspect) => ({
      ...aspect,
      value: values.get(aspect.uid) ?? null,
    }));
  }
}

/**
 * Core-sample facts as grants (roles, or defining aspects), with names
 * (#1201): ordered by their grantor in `nearestFirst` (the kind, then its
 * supertypes up to "anything"), and by name within one grantor.
 */
export function grantsOf(
  facts: any[],
  kindUid: number,
  nearestFirst: number[],
): RoleGrant[] {
  const nearness = (grantor: number) => {
    const rank = nearestFirst.indexOf(grantor);
    return rank === -1 ? nearestFirst.length : rank;
  };

  return facts
    .filter((fact) => fact.rh_object_uid)
    .map((fact) => ({
      uid: Number(fact.rh_object_uid),
      name: fact.rh_object_name ?? "",
      grantedBy: {
        uid: Number(fact.lh_object_uid),
        name: fact.lh_object_name ?? "",
      },
      own: Number(fact.lh_object_uid) === Number(kindUid),
      factUid: Number(fact.fact_uid),
    }))
    .sort(
      (a, b) =>
        nearness(a.grantedBy.uid) - nearness(b.grantedBy.uid) ||
        a.name.localeCompare(b.name),
    );
}
