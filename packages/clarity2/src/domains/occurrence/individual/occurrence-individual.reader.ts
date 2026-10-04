import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualOccurrence } from "../shared/occurrence.types";
import { OCCURRENCE_RELATION_UIDS } from "../shared/occurrence.constants";
import type { NamedRef, OccurrenceInvolvement } from "@relica/types";

/** occurrence > 4872 > period: the period it actually occurs during. */
const OCCURS_DURING = 4872;
/** occurrence > 4800 > point: its location in time, a point (#1015). */
const LOCATION_IN_TIME = 4800;
/** occurrence > 5083 > place: in the 4767 cone, but not an involvement. */
const PLACE_OF_OCCURRENCE = 5083;

const byFactUid = (a: any, b: any) => Number(a.fact_uid) - Number(b.fact_uid);

/**
 * Where the occurrence is in time (#1226): its exact 4872 period, else its
 * exact 4800 point. Both are under 4800 with 4871 (a deadline) beside them,
 * so the cone would mix them (the 4800-family lore). Lowest fact UID first.
 */
export function locationInTimeOf(uid: number, facts: any[]): NamedRef | null {
  for (const rel of [OCCURS_DURING, LOCATION_IN_TIME]) {
    const fact = facts
      .filter(
        (f) =>
          Number(f.rel_type_uid) === rel && Number(f.lh_object_uid) === uid,
      )
      .sort(byFactUid)[0];
    if (fact) {
      return {
        uid: Number(fact.rh_object_uid),
        name: fact.rh_object_name ?? "",
      };
    }
  }
  return null;
}

/**
 * What is involved in the occurrence (#1226): occurrence > R > thing, from
 * the facts of the 4767 cone (the occurrence on the left, as every form and
 * method writes them), each fact once, place (5083) left out: it is in the
 * cone, but where an occurrence happens isn't something involved in it.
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
        Number(f.rel_type_uid) !== PLACE_OF_OCCURRENCE,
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

      const occurrenceModel: IndividualOccurrence = {
        uid: baseModel.uid,
        name: baseModel.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: baseModel.classifiers || [],
        location_in_time: locationInTimeOf(uid, facts),
        involvements: involvementsOf(uid, involvementFacts),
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
