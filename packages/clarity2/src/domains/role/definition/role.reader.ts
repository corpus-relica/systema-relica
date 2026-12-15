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

const REQUIRES_ROLE = [REQUIRES_ROLE_1, REQUIRES_ROLE_2] as const;

export function playersFrom(uid: Uid, grants: any[]): KindGrant[] {
  const seen = new Set<Uid>();
  // orientation-policy: Archivist's role-player walk answers each grant player on the left, granting level on the right (#1246, #16).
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
