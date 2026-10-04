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
import {
  KindOfOccurrence,
  IndividualOccurrence,
  OccurrenceModel,
} from "../shared/occurrence.types";

/**
 * Occurrence Definition Reader
 * Handles retrieval operations for occurrences
 *
 * BREAKING CHANGE: Now returns quintessential schema structures
 * KindOfOccurrence and IndividualOccurrence from @relica/types
 */
@Injectable()
export class OccurrenceReader {
  private readonly logger = new Logger(OccurrenceReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Retrieve occurrence model (auto-detects kind vs individual)
   */
  async retrieveOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<OccurrenceModel> {
    try {
      this.logger.debug(`Retrieving occurrence model for UID: ${uid}`);

      // Try to retrieve as individual first, if that fails, try as kind
      try {
        const individualModel =
          await this.entityModelService.retrieveIndividualEntityModel(
            uid,
            visibleCollections,
          );
        if (individualModel) {
          return this.retrieveIndividualOccurrenceModel(
            uid,
            visibleCollections,
          );
        }
      } catch (error) {
        // Not an individual, try as kind
      }

      // Try as kind
      return this.retrieveKindOfOccurrenceModel(uid, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to retrieve occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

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

  /**
   * Retrieve individual occurrence model
   */
  async retrieveIndividualOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(
        `Retrieving individual occurrence model for UID: ${uid}`,
      );

      // Get base entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // Ensure it conforms to IndividualOccurrence structure
      const occurrenceModel: IndividualOccurrence = {
        uid: baseModel.uid,
        name: baseModel.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: baseModel.classifiers || [],
        // These fields would need to be populated from additional fact queries
        location_in_time: undefined, // TODO: Query for temporal relationships
        involvements: undefined, // TODO: Query for involvement relationships
      };

      // TODO: Query for temporal context (location_in_time)
      // This would involve querying for facts with rel_type_uid = PERIOD_OF_OCCURRENCE_UID

      // TODO: Query for involved entities
      // This would involve querying for facts with rel_type_uid = INVOLVES_UID

      return occurrenceModel;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve multiple occurrence models
   */
  async retrieveOccurrenceModels(uids: number[]): Promise<OccurrenceModel[]> {
    const models: OccurrenceModel[] = [];

    for (const uid of uids) {
      try {
        const model = await this.retrieveOccurrenceModel(uid);
        models.push(model);
      } catch (error) {
        this.logger.warn(
          `Failed to retrieve occurrence model for UID: ${uid}`,
          error,
        );
        // Continue with other UIDs even if one fails
      }
    }

    return models;
  }
}
