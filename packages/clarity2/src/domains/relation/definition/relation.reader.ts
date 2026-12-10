import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRelation } from "../shared/relation.types";
import {
  loadReadings,
  otherRelations,
  relatedAs,
  relationsIn,
} from "../../one-step";
import type { RequiredRole } from "@relica/types";
import { REQUIRES_ROLE_1, REQUIRES_ROLE_2, Uid } from "@relica/types";

/** "can be a realization of a": realization > 5091 > conceptual relation. */
const REALIZATION_OF = "5091";
/** The relation (role 1) requires a role (role 2): relation > 5944 / 5945 > role (#16). */
const REQUIRED_ROLES = [REQUIRES_ROLE_1, REQUIRES_ROLE_2];

/**
 * Relation Definition Reader
 * A kind of relation's model: the common kind model, its required roles
 * (#841: inherited up the 1146 hierarchy; #1232: named, with the kind that
 * declares each), and its realizations both ways (5091). Its reading
 * phrases (6066 forward, 1986 backward, #17) are its names (#1113, #1227).
 */
@Injectable()
export class RelationReader {
  private readonly logger = new Logger(RelationReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  async retrieveKindOfRelationModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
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
        role: { uid: Uid; name: string; definedOn: Uid } | null,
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

      const book = await loadReadings(
        this.archivistService,
        relationsIn(facts, REALIZATION_OF, REQUIRED_ROLES),
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "relation",
        required_roles: { role1, role2 },
        // 5091: the relator (role 1) realizes the related (role 2).
        realization_of: relatedAs(uid, facts, REALIZATION_OF, 1, book),
        realized_by: relatedAs(uid, facts, REALIZATION_OF, 2, book),
        // Its own required-role declarations are its required roles.
        other_relations: otherRelations(
          uid,
          facts,
          [
            { rels: REALIZATION_OF, plays: "either" },
            { rels: REQUIRED_ROLES, plays: 1 },
          ],
          new Set(),
          book,
        ),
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
