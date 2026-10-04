import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualOccurrence } from "../shared/occurrence.types";
import { OCCURRENCE_RELATION_UIDS } from "../shared/occurrence.constants";
import {
  ASPECT_VALUE_RELATIONS,
  type ReadingsBook,
  aspectRefsOf,
  factsPlaying,
  firstRelatedAs,
  loadReadings,
  otherEnd,
  otherRelations,
  phraseAs,
  readAspects,
  readTimedPeriod,
  relatedAs,
  relationsIn,
} from "../../one-step";
import type {
  NamedRef,
  OccurrenceInvolvement,
  TimedPoint,
} from "@relica/types";

/**
 * The relations an occurrence's panel reads (#1226, #1230), each matched
 * exactly; in each the occurrence plays role 1 unless said otherwise, and
 * its facts are read by role, whichever way they are stored (#1248).
 */
export const OCCURRENCE_READ = {
  /** 4872: the period it actually occurs during. */
  DURING: 4872,
  /** 4871: the period it is due within (a deadline, #1015). */
  WITHIN: 4871,
  /** 4800: its location in time, a point. */
  AT: 4800,
  /** 5083: its place (role 2); in the 4767 cone, but not an involvement. */
  PLACE: 5083,
  /** 1254: part (role 1) of a whole (role 2). */
  PART_OF: 1254,
  /** 1388: the earlier (role 1) and the later (role 2). */
  BEFORE: 1388,
  /** 4671 / 4672: it began or ended a state (role 2). */
  BEGINS_STATE: 4671,
  ENDS_STATE: 4672,
  /** 1273 / 5046 / 5586: the subject (role 1) and the information. */
  DESCRIBED_IN: [1273, 5046, 5586],
  /** 1922: the cause (role 1) and the effect (role 2). */
  CAUSES: 1922,
} as const;

/**
 * What is involved in the occurrence (#1226): the 4767 cone with the
 * occurrence as role 1 (as every form and method writes them), each fact
 * once, place (5083) left out: it is in the cone, but where an occurrence
 * happens isn't something involved in it. Each relation reads from the
 * occurrence's end (#1230): 5644 "has as participant".
 */
export function involvementsOf(
  uid: number,
  facts: any[],
  involvementCone: ReadonlySet<number>,
  book: ReadingsBook,
): OccurrenceInvolvement[] {
  const seen = new Set<number>();
  return factsPlaying(uid, facts, involvementCone, 1, book)
    .filter((f) => Number(f.rel_type_uid) !== OCCURRENCE_READ.PLACE)
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: phraseAs(uid, f, book) },
      thing: otherEnd(uid, f),
      factUid: Number(f.fact_uid),
    }));
}

/**
 * Occurrence Individual Reader Service
 *
 * BREAKING CHANGE: Now returns IndividualOccurrence from quintessential schemas
 *
 * Handles retrieval operations for individual occurrences.
 * Individual occurrences are specific instances (e.g., "the meeting on 2025-01-14")
 * as opposed to kinds of occurrences (e.g., "meeting" as a type).
 */
@Injectable()
export class OccurrenceIndividualReader {
  private readonly logger = new Logger(OccurrenceIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    private readonly pointInTimeReader: PointInTimeReader,
    private readonly periodInTimeReader: PeriodInTimeReader,
  ) {}

  /**
   * Retrieve individual occurrence model
   *
   * @param uid - The UID of the individual occurrence
   * @returns Individual occurrence model conforming to quintessential schema
   */
  async retrieveIndividualOccurrenceModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence> {
    try {
      this.logger.debug(
        `Retrieving individual occurrence model for UID: ${uid}`,
      );

      // One read of its facts, both sides, and the 4767 cone.
      const [baseModel, facts, involvementCone] = await Promise.all([
        this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        this.archivistService.getConeUids(
          OCCURRENCE_RELATION_UIDS.INVOLVEMENT_IN_OCCURRENCE_UID,
          visibleCollections,
        ),
      ]);
      const R = OCCURRENCE_READ;
      // Which role it plays in each fact (#1248).
      const book = await loadReadings(
        this.archivistService,
        [
          ...relationsIn(facts, involvementCone, R.DESCRIBED_IN, [
            R.DURING,
            R.WITHIN,
            R.AT,
            R.PLACE,
            R.PART_OF,
            R.BEFORE,
            R.BEGINS_STATE,
            R.ENDS_STATE,
            R.CAUSES,
            1727,
          ]),
          ...ASPECT_VALUE_RELATIONS,
        ],
        visibleCollections,
      );
      const involvements = involvementsOf(uid, facts, involvementCone, book);

      const [period, deadline, pointInTime, aspects] = await Promise.all([
        readTimedPeriod(
          this.periodInTimeReader,
          firstRelatedAs(uid, facts, R.DURING, 1, book),
          visibleCollections,
        ),
        readTimedPeriod(
          this.periodInTimeReader,
          firstRelatedAs(uid, facts, R.WITHIN, 1, book),
          visibleCollections,
        ),
        this.timedPoint(
          firstRelatedAs(uid, facts, R.AT, 1, book),
          visibleCollections,
        ),
        readAspects(
          this.archivistService,
          aspectRefsOf(uid, facts, book),
          visibleCollections,
          book,
        ),
      ]);

      const occurrenceModel: IndividualOccurrence = {
        ...baseModel,
        category: "occurrence" as const,
        involvements,
        period,
        deadline,
        point_in_time: pointInTime,
        place: firstRelatedAs(uid, facts, R.PLACE, 1, book),
        part_of: relatedAs(uid, facts, R.PART_OF, 1, book),
        parts: relatedAs(uid, facts, R.PART_OF, 2, book),
        previous: relatedAs(uid, facts, R.BEFORE, 2, book),
        next: relatedAs(uid, facts, R.BEFORE, 1, book),
        began_states: relatedAs(uid, facts, R.BEGINS_STATE, 1, book),
        ended_states: relatedAs(uid, facts, R.ENDS_STATE, 1, book),
        described_in: relatedAs(uid, facts, R.DESCRIBED_IN, 1, book),
        causes: relatedAs(uid, facts, R.CAUSES, 1, book),
        caused_by: relatedAs(uid, facts, R.CAUSES, 2, book),
        aspects,
        // The rest (#1228): the involvements are the cone's facts.
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [
                R.DURING,
                R.WITHIN,
                R.AT,
                R.PLACE,
                R.BEGINS_STATE,
                R.ENDS_STATE,
                ...R.DESCRIBED_IN,
                1727,
              ],
              plays: 1,
            },
            { rels: [R.PART_OF, R.BEFORE, R.CAUSES], plays: "either" },
          ],
          new Set(involvements.map((i) => i.factUid)),
          book,
        ),
      };

      return occurrenceModel;
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual occurrence model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /** A point with its time in ms (null when it has no readable value). */
  private async timedPoint(
    ref: NamedRef | null,
    visibleCollections: number[],
  ): Promise<TimedPoint | null> {
    if (!ref) return null;
    const point = await this.pointInTimeReader.enrichPointInTimeAspect(
      { uid: ref.uid },
      visibleCollections,
    );
    return { ...ref, ms: point.unix_time_ms };
  }

  /**
   * List all individual occurrences of a specific kind
   *
   * @param kindUid - The UID of the kind of occurrence
   * @returns Array of individual occurrence models conforming to quintessential schema
   */
  async listIndividualOccurrencesOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence[]> {
    try {
      this.logger.debug(`Listing individual occurrences of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      // Retrieve full models for each individual
      const occurrenceModels = await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualOccurrenceModel(ind.uid, visibleCollections),
        ),
      );

      return occurrenceModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual occurrences of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual occurrence
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual occurrence
   */
  async isIndividualOccurrence(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<boolean> {
    try {
      // First check if it's an individual
      const isIndividual = await this.individualBaseService.isIndividual(
        uid,
        visibleCollections,
      );
      if (!isIndividual) {
        return false;
      }

      // Then check if its kind is an occurrence type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has the occurrence root (193671) as a supertype.
      // NB: 970002 was used here before #893 — that UID is INFORMATION, not
      // occurrence (established as its own quintessential category in #866).
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // orientation-policy: 1146/1225 (spine), the specific thing first.
      return supertypes.some((st: any) => Number(st.rh_object_uid) === 193671);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual occurrence`,
        error,
      );
      throw error;
    }
  }

  /**
   * Retrieve multiple individual occurrence models
   *
   * @param uids - Array of UIDs to retrieve
   * @returns Array of individual occurrence models
   */
  async retrieveIndividualOccurrenceModels(
    uids: number[],
    visibleCollections: number[] = [],
  ): Promise<IndividualOccurrence[]> {
    const models: IndividualOccurrence[] = [];

    for (const uid of uids) {
      try {
        const model = await this.retrieveIndividualOccurrenceModel(
          uid,
          visibleCollections,
        );
        models.push(model);
      } catch (error) {
        this.logger.warn(
          `Failed to retrieve individual occurrence model for UID: ${uid}`,
          error,
        );
        // Continue with other UIDs even if one fails
      }
    }

    return models;
  }
}
