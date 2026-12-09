import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  DEFINING_ASPECT_REL_UIDS,
  definingAspectsOf,
  nearestFirstOf,
} from "../../kind-grants";
import {
  type ReadingsBook,
  factsPlaying,
  loadReadings,
  otherEnd,
  otherRelations,
  phraseAs,
  relatedAs,
  relationsIn,
} from "../../one-step";
import type { RelatedRef } from "@relica/types";

/**
 * "conceptual involvement in an occurrence": how a kind of occurrence
 * (role 1) involves things (role 2) by definition, R in its cone: can have
 * as input, can involve as tool, is by definition concerning, …
 */
const CONCEPTUAL_INVOLVEMENT = "4648";
/**
 * "by definition being qualitative information about objects of a
 * specified kind": the subject kind (role 1) and the information (role 2),
 * which the library stores information first with the backward phrase.
 */
const INFORMATION_ABOUT_KIND = "5620";

/**
 * A kind of occurrence's involvements by definition (#1230): the 4648
 * cone's facts with the kind as role 1, each once, read from the kind's
 * end (#1248). The swapped-tag relations (5530, 5795, …) read by the one
 * exception list, so the library's occurrence-first facts and the Minecraft
 * lab's thing-first ones both show ("has by definition as output a").
 */
export function involvementsByDefinition(
  uid: Uid,
  facts: any[],
  cone: ReadonlySet<Uid>,
  book: ReadingsBook,
): RelatedRef[] {
  const seen = new Set<Uid>();
  return factsPlaying(uid, facts, cone, 1, book)
    .filter((f) => {
      const factUid = f.fact_uid;
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: f.rel_type_uid, name: phraseAs(uid, f, book) },
      thing: otherEnd(uid, f),
      factUid: f.fact_uid,
    }));
}
import { KindOfOccurrence } from "../shared/occurrence.types";
import { Uid } from "@relica/types";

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
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<KindOfOccurrence> {
    try {
      this.logger.debug(`Retrieving kind of occurrence model for UID: ${uid}`);

      const [baseModel, nearestFirst, cone, facts] = await Promise.all([
        this.entityModelService.retrieveKindOfEntityModel(
          uid,
          visibleCollections,
        ),
        nearestFirstOf(this.archivistService, uid, visibleCollections),
        this.archivistService.getConeUids(
          CONCEPTUAL_INVOLVEMENT,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);
      // Which role the kind plays in each fact (#1248).
      const book = await loadReadings(
        this.archivistService,
        relationsIn(
          facts,
          cone,
          INFORMATION_ABOUT_KIND,
          DEFINING_ASPECT_REL_UIDS,
        ),
        visibleCollections,
      );
      const involvements = involvementsByDefinition(uid, facts, cone, book);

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
        involvements_by_definition: involvements,
        information_about: relatedAs(
          uid,
          facts,
          INFORMATION_ABOUT_KIND,
          1,
          book,
        ),
        // The rest (#1228): the involvements are the 4648 cone's facts with
        // the kind as role 1.
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [INFORMATION_ABOUT_KIND, ...DEFINING_ASPECT_REL_UIDS],
              plays: 1,
            },
          ],
          new Set(involvements.map((i) => i.factUid)),
          book,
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
