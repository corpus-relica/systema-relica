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
  relatedAs,
  relationsIn,
} from "../../one-step";
import type { KindGrant, NamedRef, RelatedRef } from "@relica/types";

/** "can be a role played by": player > 4714 > role. */
const CAN_PLAY = 4714;
/** A relation's required roles: relation > 4731 / 4733 > role. */
const REQUIRES_ROLE = [4731, 4733] as const;
/**
 * "can by definition have a role as a": the player (role 1) and the role
 * (role 2); the library stores 25 of its 27 facts role first, with the
 * backward phrase, so they are read by phrase (#1248).
 */
const BY_DEFINITION_ROLE = 5343;

/**
 * The kinds that can play the role (#1232), from Archivist's one walk
 * (#1246, `getPossibleRolePlayers`): its rows are the 4714 grants of the
 * nearest level of the role's chain that has any, the player on the LH and
 * the granting level on the RH. Listed once per player, by name.
 */
export function playersFrom(uid: number, grants: any[]): KindGrant[] {
  const seen = new Set<number>();
  // orientation-policy: Archivist's role-player walk answers its 4714 rows
  // player on the left, granting level on the right (#1246).
  return grants
    .filter((f) => {
      const player = Number(f.lh_object_uid);
      if (seen.has(player)) return false;
      seen.add(player);
      return true;
    })
    .map((f) => ({
      uid: Number(f.lh_object_uid),
      name: f.lh_object_name ?? "",
      grantedBy: {
        uid: Number(f.rh_object_uid),
        name: f.rh_object_name ?? "",
      },
      own: Number(f.rh_object_uid) === uid,
      factUid: Number(f.fact_uid),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The relations that require the role: 4731 / 4733 with the role as their
 * role 2 (relation > 4731 / 4733 > role).
 */
export function requiredBy(
  uid: number,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): RelatedRef[] {
  const seen = new Set<number>();
  return factsPlaying(uid, facts, REQUIRES_ROLE, 2, book)
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: f.rel_type_name ?? "" },
      thing: otherEnd(uid, f),
      factUid: Number(f.fact_uid),
    }));
}

/**
 * What the role is by definition a role of: the player of each 5343 fact
 * in which the role plays role 2, whichever way it is stored (the library's
 * "line width is by definition a role of a width", Relica's "colour can by
 * definition have a role as a colour of a red test car").
 */
export function byDefinitionRoleOf(
  uid: number,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef[] {
  return relatedAs(uid, facts, BY_DEFINITION_ROLE, 2, book);
}

/**
 * Role Reader
 * A kind of role's model (#1232): the common kind model, the kinds that can
 * play it (inherited, nearest grant first), the relations that require it,
 * and what it is by definition a role of. Roles are never instantiated
 * (lore), so there is no individual reader.
 */
@Injectable()
export class RoleReader {
  private readonly logger = new Logger(RoleReader.name);

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityBaseService,
  ) {}

  async retrieveKindOfRoleModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfRole> {
    try {
      this.logger.debug(`Retrieving kind of role model for UID: ${uid}`);

      const [baseModel, grants, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getPossibleRolePlayers(uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      const book = await loadReadings(
        this.archivistService,
        relationsIn(facts, CAN_PLAY, REQUIRES_ROLE, BY_DEFINITION_ROLE),
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "role",
        possible_players: playersFrom(uid, grants),
        required_by: requiredBy(uid, facts, book),
        by_definition_role_of: byDefinitionRoleOf(uid, facts, book),
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [CAN_PLAY, ...REQUIRES_ROLE, BY_DEFINITION_ROLE],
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
