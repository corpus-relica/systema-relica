import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRelation } from "../shared/relation.types";
import { otherRelations, related } from "../../one-step";
import type { RequiredRole } from "@relica/types";

/** "can be a realization of a": realization > 5091 > conceptual relation. */
const REALIZATION_OF = 5091;

/**
 * Relation Definition Reader
 * A kind of relation's model: the common kind model, its required roles
 * (#841: inherited up the 1146 hierarchy; #1232: named, with the kind that
 * declares each), and its realizations both ways (5091). Its reading
 * phrases (1981 forward, 1986 backward) are its names (#1113, #1227).
 */
@Injectable()
export class RelationReader {
  private readonly logger = new Logger(RelationReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  async retrieveKindOfRelationModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfRelation> {
    try {
      this.logger.debug(`Retrieving kind of relation model for UID: ${uid}`);

      const [baseModel, roles, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getRequiredRoleKinds(uid),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      const named = async (
        role: { uid: number; name: string; definedOn: number } | null,
      ): Promise<RequiredRole | null> =>
        role && {
          uid: role.uid,
          name: role.name,
          definedOn: {
            uid: role.definedOn,
            name:
              role.definedOn === uid
                ? baseModel.name
                : await this.archivistService.getEntityName(
                    role.definedOn,
                    visibleCollections,
                  ),
          },
        };

      const [role1, role2] = await Promise.all([
        named(roles.role1),
        named(roles.role2),
      ]);

      return {
        ...baseModel,
        category: "relation",
        required_role1: roles.role1?.uid ?? null,
        required_role2: roles.role2?.uid ?? null,
        required_roles: { role1, role2 },
        realization_of: related(uid, facts, REALIZATION_OF, "lh"),
        realized_by: related(uid, facts, REALIZATION_OF, "rh"),
        // Its own required-role declarations are its required roles.
        other_relations: otherRelations(uid, facts, [
          { rels: REALIZATION_OF, selfOn: "both" },
          { rels: [4731, 4733], selfOn: "lh" },
        ]),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of relation model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
