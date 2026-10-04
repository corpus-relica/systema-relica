import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualOccurrence } from "../shared/occurrence.types";
import { OCCURRENCE_RELATION_UIDS } from "../shared/occurrence.constants";
import { forwardPhrase } from "../../forward-phrase";
import {
  aspectRefsOf,
  firstRelated,
  otherRelations,
  readAspects,
  readTimedPeriod,
  related,
} from "../../one-step";
import type {
  NamedRef,
  OccurrenceInvolvement,
  TimedPoint,
} from "@relica/types";

/**
 * The relations an occurrence's panel reads (#1226, #1230), each matched
 * exactly; the occurrence is first unless said otherwise.
 */
export const OCCURRENCE_READ = {
  /** > 4872 > period: the period it actually occurs during. */
  DURING: 4872,
  /** > 4871 > period: the period it is due within (a deadline, #1015). */
  WITHIN: 4871,
  /** > 4800 > point: its location in time, a point. */
  AT: 4800,
  /** > 5083 > place: in the 4767 cone, but not an involvement. */
  PLACE: 5083,
  /** part > 1254 > whole: part first. */
  PART_OF: 1254,
  /** earlier > 1388 > later. */
  BEFORE: 1388,
  /** > 4671 / 4672 > state: it began or ended the state. */
  BEGINS_STATE: 4671,
  ENDS_STATE: 4672,
  /** subject > 1273 / 5046 / 5586 > information: subject first. */
  DESCRIBED_IN: [1273, 5046, 5586],
  /** cause > 1922 > effect: cause first. */
  CAUSES: 1922,
} as const;

const byFactUid = (a: any, b: any) => Number(a.fact_uid) - Number(b.fact_uid);

/**
 * What is involved in the occurrence (#1226): occurrence > R > thing, from
 * the facts of the 4767 cone (the occurrence on the left, as every form and
 * method writes them), each fact once, place (5083) left out: it is in the
 * cone, but where an occurrence happens isn't something involved in it.
 * Each relation carries the fact's stored phrase; the reader replaces it
 * with R's first forward phrase (#1230).
 */
export function involvementsOf(
  uid: number,
  coneFacts: any[],
): OccurrenceInvolvement[] {
  const seen = new Set<number>();
  return coneFacts
    .filter(
      (f) =>
        Number(f.lh_object_uid) === uid &&
        Number(f.rel_type_uid) !== OCCURRENCE_READ.PLACE,
    )
    .sort(byFactUid)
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

      // One read of its facts, both sides, and the 4767 cone's facts with
      // the occurrence on the left.
      const [baseModel, facts, involvementFacts] = await Promise.all([
        this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        this.archivistService.getRelatedFacts(
          uid,
          OCCURRENCE_RELATION_UIDS.INVOLVEMENT_IN_OCCURRENCE_UID,
          visibleCollections,
        ),
      ]);
      const R = OCCURRENCE_READ;

      const [involvements, period, deadline, pointInTime, aspects] =
        await Promise.all([
          this.withForwardPhrases(
            involvementsOf(uid, involvementFacts),
            visibleCollections,
          ),
          readTimedPeriod(
            this.periodInTimeReader,
            firstRelated(uid, facts, R.DURING, "lh"),
            visibleCollections,
          ),
          readTimedPeriod(
            this.periodInTimeReader,
            firstRelated(uid, facts, R.WITHIN, "lh"),
            visibleCollections,
          ),
          this.timedPoint(
            firstRelated(uid, facts, R.AT, "lh"),
            visibleCollections,
          ),
          readAspects(
            this.archivistService,
            aspectRefsOf(uid, facts),
            visibleCollections,
          ),
        ]);

      const occurrenceModel: IndividualOccurrence = {
        ...baseModel,
        category: "occurrence" as const,
        involvements,
        period,
        deadline,
        point_in_time: pointInTime,
        place: firstRelated(uid, facts, R.PLACE, "lh"),
        part_of: related(uid, facts, R.PART_OF, "lh"),
        parts: related(uid, facts, R.PART_OF, "rh"),
        previous: related(uid, facts, R.BEFORE, "rh"),
        next: related(uid, facts, R.BEFORE, "lh"),
        began_states: related(uid, facts, R.BEGINS_STATE, "lh"),
        ended_states: related(uid, facts, R.ENDS_STATE, "lh"),
        described_in: related(uid, facts, R.DESCRIBED_IN, "lh"),
        causes: related(uid, facts, R.CAUSES, "lh"),
        caused_by: related(uid, facts, R.CAUSES, "rh"),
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
              selfOn: "lh",
            },
            { rels: [R.PART_OF, R.BEFORE, R.CAUSES], selfOn: "both" },
          ],
          new Set(involvementFacts.map((f: any) => Number(f.fact_uid))),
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

  /**
   * Each involvement read with its relation's first forward phrase (5644
   * "has as participant"), else the phrase stored on the fact; one lookup
   * per relation (#1230).
   */
  private async withForwardPhrases(
    involvements: OccurrenceInvolvement[],
    visibleCollections: number[],
  ): Promise<OccurrenceInvolvement[]> {
    const relations = new Map<number, string>();
    for (const i of involvements) {
      if (!relations.has(i.relation.uid)) {
        relations.set(i.relation.uid, i.relation.name);
      }
    }
    const phrases = new Map<number, string>(
      await Promise.all(
        [...relations].map(
          async ([rel, name]) =>
            [
              rel,
              await forwardPhrase(
                this.archivistService,
                rel,
                name,
                visibleCollections,
              ),
            ] as [number, string],
        ),
      ),
    );
    return involvements.map((i) => ({
      ...i,
      relation: { ...i.relation, name: phrases.get(i.relation.uid)! },
    }));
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
