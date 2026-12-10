import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRole } from "../shared/role.types";
import {
  type ReadingsBook,
  asStoredBook,
  factsPlaying,
  loadReadings,
  otherEnd,
  otherRelations,
  relationsIn,
} from "../../one-step";
import type { KindGrant, RelatedRef } from "@relica/types";
import {
  REQUIRES_ROLE_1,
  REQUIRES_ROLE_2,
  ROLE_GRANT,
  Uid,
} from "@relica/types";

/** A relation's required roles: relation > 5944 / 5945 > role (#16). */
const REQUIRES_ROLE = [REQUIRES_ROLE_1, REQUIRES_ROLE_2] as const;

/**
 * The kinds that can play the role (#1232), from Archivist's one walk
 * (#1246, `getPossibleRolePlayers`): its rows are the grants (5343 and its
 * subtypes, #16) of the nearest level of the role's chain that has any,
 * read by phrase, the player on the LH and the granting level on the RH.
 * Listed once per player, by name.
 */
export function playersFrom(uid: Uid, grants: any[]): KindGrant[] {
  const seen = new Set<Uid>();
  // orientation-policy: Archivist's role-player walk answers its grant rows
  // player on the left, granting level on the right (#1246, #16).
  return grants
    .filter((f) => {
      const player = f.lh_object_uid;
      if (seen.has(player)) return false;
      seen.add(player);
      return true;
    })
    .map((f) => ({
      uid: f.lh_object_uid,
      name: f.lh_object_name ?? "",
      grantedBy: {
        uid: f.rh_object_uid,
        name: f.rh_object_name ?? "",
      },
      own: f.rh_object_uid === uid,
      factUid: f.fact_uid,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The relations that require the role: 5944 / 5945 with the role as their
 * role 2 (relation > 5944 / 5945 > role).
 */
export function requiredBy(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): RelatedRef[] {
  const seen = new Set<Uid>();
  return factsPlaying(uid, facts, REQUIRES_ROLE, 2, book)
    .filter((f) => {
      const factUid = f.fact_uid;
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: f.rel_type_uid, name: f.rel_type_name ?? "" },
      thing: otherEnd(uid, f),
      factUid: f.fact_uid,
    }));
}

/**
 * Role Reader
 * A kind of role's model (#1232): the common kind model, the kinds that can
 * play it (inherited, nearest grant first) and the relations that require
 * it. On Gellish 2020 "by definition a role of" (5343) IS the grant, so it
 * is no longer listed apart (#16). Roles are never instantiated (lore), so
 * there is no individual reader.
 */
@Injectable()
export class RoleReader {
  private readonly logger = new Logger(RoleReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  async retrieveKindOfRoleModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<KindOfRole> {
    try {
      this.logger.debug(`Retrieving kind of role model for UID: ${uid}`);

      const [baseModel, grants, facts, grantRelations] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getPossibleRolePlayers(uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        this.archivistService.getConeUids(ROLE_GRANT, visibleCollections),
      ]);

      const book = await loadReadings(
        this.archivistService,
        relationsIn(facts, [...grantRelations], REQUIRES_ROLE),
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "role",
        possible_players: playersFrom(uid, grants),
        required_by: requiredBy(uid, facts, book),
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [...grantRelations, ...REQUIRES_ROLE],
              plays: 2,
            },
          ],
          new Set(),
          book,
        ),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of role model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
