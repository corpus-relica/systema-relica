import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { KindOfRole } from "../shared/role.types";
import { nearestFirstOf } from "../../kind-grants";
import { otherRelations, rowsOf } from "../../one-step";
import type { KindGrant, NamedRef, RelatedRef } from "@relica/types";

/** "can be a role played by": player > 4714 > role. */
const CAN_PLAY = 4714;
/** A relation's required roles: relation > 4731 / 4733 > role. */
const REQUIRES_ROLE = [4731, 4733] as const;
/** "can by definition have a role as a": player > 5343 > role. */
const BY_DEFINITION_ROLE = 5343;
/** 5343's inverse phrase: the library stores 25 of its 27 facts role first. */
const ROLE_FIRST_PHRASE = "is by definition a role of a";

/**
 * The kinds that can play the role (#1232), as Archivist's playability check
 * finds them: the role's own 1146 chain, nearest first, stops at the first
 * level with any grant (`player > 4714 > level`), so a nearer grant hides
 * the levels above it (the lore's "nearest grant first"). `levels` and
 * `factsPerLevel` are parallel; each level's facts are its own.
 */
export function possiblePlayers(
  uid: number,
  levels: number[],
  factsPerLevel: any[][],
): KindGrant[] {
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    const grants = rowsOf(factsPerLevel[i] ?? [], CAN_PLAY).filter(
      (f) => Number(f.rh_object_uid) === level,
    );
    if (grants.length === 0) continue;
    const seen = new Set<number>();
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
        grantedBy: { uid: level, name: f.rh_object_name ?? "" },
        own: level === uid,
        factUid: Number(f.fact_uid),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return [];
}

/** The relations that require the role (relation > 4731 / 4733 > role). */
export function requiredBy(uid: number, facts: any[]): RelatedRef[] {
  const seen = new Set<number>();
  return rowsOf(facts, REQUIRES_ROLE)
    .filter((f) => Number(f.rh_object_uid) === uid)
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: f.rel_type_name ?? "" },
      thing: { uid: Number(f.lh_object_uid), name: f.lh_object_name ?? "" },
      factUid: Number(f.fact_uid),
    }));
}

/**
 * What the role is by definition a role of (5343), read by its phrase: the
 * library's facts are role first ("line width is by definition a role of a
 * width"), Relica's player first ("colour can by definition have a role as
 * a colour of a red test car") (lore: 11% of library facts are inverse).
 */
export function byDefinitionRoleOf(uid: number, facts: any[]): NamedRef[] {
  const things = new Map<number, NamedRef>();
  for (const f of rowsOf(facts, BY_DEFINITION_ROLE)) {
    const roleFirst = f.rel_type_name === ROLE_FIRST_PHRASE;
    const role = Number(roleFirst ? f.lh_object_uid : f.rh_object_uid);
    if (role !== uid) continue;
    const thing = roleFirst
      ? { uid: Number(f.rh_object_uid), name: f.rh_object_name ?? "" }
      : { uid: Number(f.lh_object_uid), name: f.lh_object_name ?? "" };
    if (!things.has(thing.uid)) things.set(thing.uid, thing);
  }
  return Array.from(things.values());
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

      const [baseModel, levels, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        nearestFirstOf(this.archivistService, uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);
      // Each level's own facts (a few dozen even for the roots).
      const factsPerLevel = await Promise.all(
        levels.map((level) =>
          level === uid
            ? facts
            : this.archivistService.getAllRelatedFacts(
                level,
                visibleCollections,
              ),
        ),
      );

      return {
        ...baseModel,
        category: "role",
        possible_players: possiblePlayers(uid, levels, factsPerLevel),
        required_by: requiredBy(uid, facts),
        by_definition_role_of: byDefinitionRoleOf(uid, facts),
        other_relations: otherRelations(uid, facts, [
          { rels: [CAN_PLAY, ...REQUIRES_ROLE], selfOn: "rh" },
          { rels: BY_DEFINITION_ROLE, selfOn: "both" },
        ]),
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
