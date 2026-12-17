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
import {
  factsPlaying,
  otherEnd,
  relatedAs,
  relationsIn,
} from "../../../foundation/core/entity/by-role";
import {
  type ReadingsBook,
  asStoredBook,
  loadReadings,
} from "../../../foundation/core/entity/readings-book";
import type {
  AspectValueRef,
  CalendarDate,
  NamedRef,
  RelatedRef,
} from "@relica/types";
import { Uid, isDateUid, isUid } from "@relica/types";

const HAS_ASPECT = "1727";
const IS_QUALIFIED_AS = "5020";

export const TIME_OF_RELATIONS = ["4872", "4871", "4800", "4866"] as const;

export const ASPECT_VALUE_RELATIONS = ["5020", "5025"] as const;

const CALENDAR_KINDS = new Set(["550571", "553136", "553135", "553134"]);

export function timeOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): RelatedRef[] {
  const seen = new Set<Uid>();
  return factsPlaying(uid, facts, TIME_OF_RELATIONS, 2, book)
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

export function periodsAt(
  uid: Uid,
  facts: any[],
  rel: Uid,
  book: ReadingsBook = asStoredBook(),
): NamedRef[] {
  return relatedAs(uid, facts, rel, 2, book);
}

export function calendarDateOf(uid: Uid): CalendarDate | null {
  if (!isDateUid(uid)) return null;
  const year = Number(uid.slice(0, 4));
  const month = Number(uid.slice(4, 6));
  const day = Number(uid.slice(6, 8));
  if (month > 12 || day > 31 || (month === 0 && day !== 0)) return null;
  return {
    year,
    month: month === 0 ? null : month,
    day: day === 0 ? null : day,
  };
}

export function aspectPossessors(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef[] {
  return relatedAs(uid, facts, HAS_ASPECT, 2, book);
}

export function aspectValue(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): AspectValueRef | null {
  const fact = factsPlaying(uid, facts, ASPECT_VALUE_RELATIONS, 1, book)[0];
  if (!fact) return null;
  const value = otherEnd(uid, fact);
  return {
    uid: value.uid,
    name: value.name,
    kind: fact.rel_type_uid === IS_QUALIFIED_AS ? "quality" : "number",
    unit: isUid(fact.uom_uid)
      ? { uid: fact.uom_uid, name: fact.uom_name ?? "" }
      : null,
  };
}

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

  async retrieveIndividualAspectModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<IndividualAspect> {
    try {
      this.logger.debug(`Retrieving individual aspect model for UID: ${uid}`);

      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      const classifiers = (baseModel.classifiers ?? []).map((kind) => kind.uid);

      if (classifiers.includes(POINT_IN_TIME_UID)) {
        this.logger.debug(`Detected point-in-time aspect: ${uid}`);
        const basicAspectModel = await this.getBasicAspectModel(
          uid,
          baseModel,
          visibleCollections,
        );
        return await this.pointInTimeReader.enrichPointInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      if (classifiers.includes(PERIOD_IN_TIME_UID)) {
        this.logger.debug(`Detected period-in-time aspect: ${uid}`);
        const basicAspectModel = await this.getBasicAspectModel(
          uid,
          baseModel,
          visibleCollections,
        );
        return await this.periodInTimeReader.enrichPeriodInTimeAspect(
          basicAspectModel,
          visibleCollections,
        );
      }

      return await this.getBasicAspectModel(uid, baseModel, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual aspect model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  private async getBasicAspectModel(
    uid: Uid,
    baseModel: any,
    visibleCollections: Uid[],
  ): Promise<IndividualAspect> {
    const facts = await this.archivistService.getAllRelatedFacts(
      uid,
      visibleCollections,
    );
    const calendarKind = (baseModel.classifiers ?? []).some(
      (kind: { uid: Uid }) => CALENDAR_KINDS.has(kind.uid),
    );
    const book = await loadReadings(
      this.archivistService,
      relationsIn(
        facts,
        HAS_ASPECT,
        ASPECT_VALUE_RELATIONS,
        TIME_OF_RELATIONS,
        [BEGINS_AT, TERMINATES_AT],
      ),
      visibleCollections,
    );
    return {
      ...baseModel,
      category: "aspect",
      possessed_by: aspectPossessors(uid, facts, book),
      qualification_value: aspectValue(uid, facts, book),
      time_of: timeOf(uid, facts, book),
      start_of: periodsAt(uid, facts, BEGINS_AT, book),
      end_of: periodsAt(uid, facts, TERMINATES_AT, book),
      calendar_date: calendarKind ? calendarDateOf(uid) : null,
      other_relations: otherRelations(
        uid,
        facts,
        [
          { rels: [HAS_ASPECT, ...TIME_OF_RELATIONS], plays: 2 },
          { rels: ASPECT_VALUE_RELATIONS, plays: 1 },
          { rels: [BEGINS_AT, TERMINATES_AT], plays: "either" },
        ],
        new Set(),
        book,
      ),
    };
  }

  async listIndividualAspectsOfKind(
    kindUid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<IndividualAspect[]> {
    try {
      this.logger.debug(`Listing individual aspects of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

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

  async isIndividualAspect(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<boolean> {
    try {
      const isIndividual = await this.individualBaseService.isIndividual(
        uid,
        visibleCollections,
      );
      if (!isIndividual) {
        return false;
      }

      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // orientation-policy: 1146/1225 (spine), the specific thing first.
      return supertypes.some((st: any) => st.rh_object_uid === "790229");
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual aspect`,
        error,
      );
      throw error;
    }
  }
}
