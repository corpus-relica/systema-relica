import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualAspect } from "../shared/aspect.types";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import {
  POINT_IN_TIME_UID,
  PERIOD_IN_TIME_UID,
  BEGINS_AT,
  TERMINATES_AT,
} from "../../../constants/temporal-entities.constants";
import { otherRelations } from "../../../foundation/core/entity/other-relations";
import type {
  AspectValueRef,
  CalendarDate,
  NamedRef,
  RelatedRef,
} from "@relica/types";

const HAS_ASPECT = 1727;
const IS_QUALIFIED_AS = 5020;
const IS_QUANTIFIED_AS = 5025;

/**
 * What anchors a thing to a time, read from the time's side (#1231), each
 * matched exactly (the 4800 family lore: 4872 and 4871 are under 4800):
 * thing > 4872 > period (it occurs during it), > 4871 > period (it is due
 * within it), > 4800 > point (its location in time), > 4866 > date (born).
 */
export const TIME_OF_RELATIONS = [4872, 4871, 4800, 4866] as const;

/** The kinds a date-like UID is classified as (#1125, #1231). */
const CALENDAR_KINDS = new Set([
  550571, // date
  553136, // day in time
  553135, // month in time
  553134, // year in time
]);

const byFactUid = (a: any, b: any) => Number(a.fact_uid) - Number(b.fact_uid);

/** What a time is the time of: thing > R > self, R exact (#1231). */
export function timeOf(uid: number, facts: any[]): RelatedRef[] {
  const seen = new Set<number>();
  return facts
    .filter(
      (f) =>
        Number(f.rh_object_uid) === uid &&
        (TIME_OF_RELATIONS as readonly number[]).includes(
          Number(f.rel_type_uid),
        ),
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
      thing: { uid: Number(f.lh_object_uid), name: f.lh_object_name ?? "" },
      factUid: Number(f.fact_uid),
    }));
}

/**
 * The periods that begin (1384) or end (1281) at a point: period > R >
 * point, each once (#1231).
 */
export function periodsAt(uid: number, facts: any[], rel: number): NamedRef[] {
  const named = new Map<number, string>();
  for (const f of [...facts].sort(byFactUid)) {
    if (Number(f.rel_type_uid) !== rel || Number(f.rh_object_uid) !== uid) {
      continue;
    }
    const period = Number(f.lh_object_uid);
    if (!named.has(period)) named.set(period, f.lh_object_name ?? "");
  }
  return [...named].map(([period, name]) => ({ uid: period, name }));
}

/**
 * A date's day, month or year, from its UID (#1125): YYYYMMDD a day,
 * YYYYMM00 a month, YYYY0000 a year, for UIDs of 15,000,000 to 30,000,000
 * (the years 1500–2999, as Archivist reads them). Null otherwise.
 */
export function calendarDateOf(uid: number): CalendarDate | null {
  if (!Number.isInteger(uid) || uid < 15000000 || uid >= 30000000) {
    return null;
  }
  const year = Math.floor(uid / 10000);
  const month = Math.floor(uid / 100) % 100;
  const day = uid % 100;
  if (month > 12 || day > 31 || (month === 0 && day !== 0)) return null;
  return {
    year,
    month: month === 0 ? null : month,
    day: day === 0 ? null : day,
  };
}

/** The aspect's possessors (possessor > 1727 > aspect), each once. */
export function aspectPossessors(uid: number, facts: any[]): NamedRef[] {
  const seen = new Set<number>();
  const possessors: NamedRef[] = [];
  for (const fact of facts) {
    if (Number(fact.rel_type_uid) !== HAS_ASPECT) continue;
    if (Number(fact.rh_object_uid) !== uid) continue;
    const possessor = Number(fact.lh_object_uid);
    if (seen.has(possessor)) continue;
    seen.add(possessor);
    possessors.push({ uid: possessor, name: fact.lh_object_name ?? "" });
  }
  return possessors;
}

/**
 * The aspect's value: a quality (aspect > 5020 > quality) or a number
 * (aspect > 5025 > number, with the unit). The lowest fact UID wins if
 * there are several.
 */
export function aspectValue(uid: number, facts: any[]): AspectValueRef | null {
  const fact = facts
    .filter(
      (f) =>
        Number(f.lh_object_uid) === uid &&
        [IS_QUALIFIED_AS, IS_QUANTIFIED_AS].includes(Number(f.rel_type_uid)),
    )
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))[0];
  if (!fact) return null;
  const unitUid = fact.uom_uid == null ? NaN : Number(fact.uom_uid);
  return {
    uid: Number(fact.rh_object_uid),
    name: fact.rh_object_name ?? "",
    kind: Number(fact.rel_type_uid) === IS_QUALIFIED_AS ? "quality" : "number",
    unit:
      Number.isFinite(unitUid) && unitUid > 0
        ? { uid: unitUid, name: fact.uom_name ?? "" }
        : null,
  };
}

/**
 * Aspect Individual Reader Service
 *
 * Handles retrieval operations for individual aspects.
 * Individual aspects are specific instances (e.g., "the red color of John's car")
 * as opposed to kinds of aspects (e.g., "red" as a color type).
 */
@Injectable()
export class AspectIndividualReader {
  private readonly logger = new Logger(AspectIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    private readonly pointInTimeReader: PointInTimeReader,
    private readonly periodInTimeReader: PeriodInTimeReader,
  ) {}

  /**
   * Retrieve individual aspect model
   * Migrated from AspectReader
   *
   * @param uid - The UID of the individual aspect
   * @returns Individual aspect model with all properties
   */
  async retrieveIndividualAspectModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualAspect> {
    try {
      this.logger.debug(`Retrieving individual aspect model for UID: ${uid}`);

      // Get base individual entity model
      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      // A point or a period in time gets its times (its kinds come with
      // the base model, #1227).
      const classifiers = (baseModel.classifiers ?? []).map((kind) => kind.uid);

      // Handle point-in-time aspects
      if (classifiers.includes(POINT_IN_TIME_UID)) {
        this.logger.debug(`Detected point-in-time aspect: ${uid}`);
        // Get basic aspect properties first
        const basicAspectModel = await this.getBasicAspectModel(
          uid,
          baseModel,
          visibleCollections,
        );
        // Enrich with temporal data
        return await this.pointInTimeReader.enrichPointInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      // Handle period-in-time aspects
      if (classifiers.includes(PERIOD_IN_TIME_UID)) {
        this.logger.debug(`Detected period-in-time aspect: ${uid}`);
        // Get basic aspect properties first
        const basicAspectModel = await this.getBasicAspectModel(
          uid,
          baseModel,
          visibleCollections,
        );
        // Enrich with temporal data
        return await this.periodInTimeReader.enrichPeriodInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      // Default handling for non-temporal aspects
      return await this.getBasicAspectModel(uid, baseModel, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual aspect model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get the basic aspect model with standard properties
   *
   * One read of the aspect's facts, both sides (#1156):
   * - possessors: possessor > 1727 > aspect, so the aspect is on the RH, which
   *   the LH-anchored getRelatedFacts never sees; exactly 1727, since its cone
   *   holds the temporal anchors 4800/4872;
   * - value: aspect > 5020 > quality, or aspect > 5025 > number with the
   *   fact's unit of measure;
   * - for a time (#1231): what it is the time of (`timeOf`), the periods it
   *   starts and ends (`periodsAt`, a point's), and a date's day, month or
   *   year from its UID.
   *
   * @param uid - The UID of the aspect
   * @param baseModel - The base entity model
   * @returns Basic aspect model
   */
  private async getBasicAspectModel(
    uid: number,
    baseModel: any,
    visibleCollections: number[],
  ): Promise<IndividualAspect> {
    const facts = await this.archivistService.getAllRelatedFacts(
      uid,
      visibleCollections,
    );
    const calendarKind = (baseModel.classifiers ?? []).some(
      (kind: { uid: number }) => CALENDAR_KINDS.has(Number(kind.uid)),
    );
    return {
      ...baseModel,
      category: "aspect",
      possessed_by: aspectPossessors(uid, facts),
      qualification_value: aspectValue(uid, facts),
      time_of: timeOf(uid, facts),
      start_of: periodsAt(uid, facts, BEGINS_AT),
      end_of: periodsAt(uid, facts, TERMINATES_AT),
      calendar_date: calendarKind ? calendarDateOf(uid) : null,
      other_relations: otherRelations(uid, facts, [
        { rels: HAS_ASPECT, selfOn: "rh" },
        { rels: [IS_QUALIFIED_AS, IS_QUANTIFIED_AS], selfOn: "lh" },
        { rels: TIME_OF_RELATIONS, selfOn: "rh" },
        // a point's periods, and a period's own start and end points
        { rels: [BEGINS_AT, TERMINATES_AT], selfOn: "both" },
      ]),
    };
  }

  /**
   * List all individual aspects of a specific kind
   *
   * @param kindUid - The UID of the kind of aspect
   * @returns Array of individual aspect models
   */
  async listIndividualAspectsOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualAspect[]> {
    try {
      this.logger.debug(`Listing individual aspects of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      // Retrieve full models for each individual
      const aspectModels = await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualAspectModel(ind.uid, visibleCollections),
        ),
      );

      return aspectModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual aspects of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual aspect
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual aspect
   */
  async isIndividualAspect(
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

      // Then check if its kind is an aspect type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has aspect (790229) as a supertype
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // Check if any supertype is the aspect entity (790229)
      return supertypes.some((st: any) => st.rh_object_uid === 790229);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual aspect`,
        error,
      );
      throw error;
    }
  }
}
