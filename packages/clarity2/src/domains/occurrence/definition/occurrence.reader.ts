import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  DEFINING_ASPECT_REL_UIDS,
  definingAspectsOf,
  nearestFirstOf,
} from "../../kind-grants";
import { otherRelations, related } from "../../one-step";
import type { RelatedRef } from "@relica/types";

/**
 * "conceptual involvement in an occurrence": how a kind of occurrence
 * involves things by definition (kind > R > x, R in its cone: can have as
 * input, can involve as tool, is by definition concerning, …).
 */
const CONCEPTUAL_INVOLVEMENT = 4648;
/**
 * "by definition being qualitative information about objects of a
 * specified kind", stored information first as the library stores all its
 * facts (lore: 5620 is written the library's way).
 */
const INFORMATION_ABOUT_KIND = 5620;

/**
 * A kind of occurrence's involvements by definition (#1230): the 4648 cone's
 * facts with the kind on the left, each once, with the phrase they are
 * stored with. 5530 and 5795 are stored that way by the library on purpose
 * (their tags are swapped, lore), so the stored phrase is the one that
 * reads right.
 */
export function involvementsByDefinition(
  uid: number,
  coneFacts: any[],
): RelatedRef[] {
  const seen = new Set<number>();
  return coneFacts
    .filter((f) => Number(f.lh_object_uid) === uid)
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: f.rel_type_name ?? "" },
      thing: { uid: Number(f.rh_object_uid), name: f.rh_object_name ?? "" },
      factUid: Number(f.fact_uid),
    }));
}
import { KindOfOccurrence } from "../shared/occurrence.types";

/**
 * Occurrence Definition Reader: the model of a kind of occurrence. An
 * individual occurrence's is OccurrenceIndividualReader's.
 */
@Injectable()
export class OccurrenceReader {
  private readonly logger = new Logger(OccurrenceReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Retrieve kind of occurrence model
   */
  async retrieveKindOfOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<KindOfOccurrence> {
    try {
      this.logger.debug(`Retrieving kind of occurrence model for UID: ${uid}`);

      const [baseModel, nearestFirst, coneFacts, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        nearestFirstOf(this.archivistService, uid, visibleCollections),
        this.archivistService.getRelatedFacts(
          uid,
          CONCEPTUAL_INVOLVEMENT,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      // The base kind model (values, subtypes, individuals, names: #1226,
      // #1227) with the occurrence category, and its one-step facts (#1230).
      const occurrenceModel: KindOfOccurrence = {
        ...baseModel,
        category: "occurrence" as const,
        definitive_kinds_of_aspects: await definingAspectsOf(
          this.archivistService,
          uid,
          nearestFirst,
          visibleCollections,
        ),
        involvements_by_definition: involvementsByDefinition(uid, coneFacts),
        information_about: related(uid, facts, INFORMATION_ABOUT_KIND, "rh"),
        // The rest (#1228): the involvements are the 4648 cone's facts with
        // the kind on the left.
        other_relations: otherRelations(
          uid,
          facts,
          [
            { rels: INFORMATION_ABOUT_KIND, selfOn: "rh" },
            { rels: DEFINING_ASPECT_REL_UIDS, selfOn: "lh" },
          ],
          new Set(
            coneFacts
              .filter((f: any) => Number(f.lh_object_uid) === uid)
              .map((f: any) => Number(f.fact_uid)),
          ),
        ),
      };

      return occurrenceModel;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
