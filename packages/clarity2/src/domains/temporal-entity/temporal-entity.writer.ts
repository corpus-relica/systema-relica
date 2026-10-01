import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../types/interfaces/fact-generator.interface";
import {
  Fact,
  FactGenerationOptions,
  ModelType,
  ValidationResult,
} from "../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import { ArchivistService } from "../../foundation/core/archivist/archivist.service";
import { MAX_TEMP_UID, Named } from "../kind-definition";
import type { FactOf } from "../qualification";
import {
  POINT_IN_TIME,
  ResolvedPoint,
  findTimeInMsKind,
  newPeriodErrors,
  periodFacts,
  periodName,
  pointFacts,
  pointName,
  resolvePoint,
} from "../temporal";

type TemporalEntityPayload = PayloadOf<"temporal-entity">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Create Temporal Entity form's payload (#1126). Clarity2 refuses a
 * model with this tag whose shape doesn't match it before any writer runs,
 * so the tag is enough here.
 */
const isTemporalEntityPayload = (
  model: unknown,
): model is TemporalEntityPayload =>
  (model as { modelType?: unknown })?.modelType === ModelType.TEMPORAL_ENTITY;

const UNTAGGED =
  "A point or period in time is written from the Create Temporal Entity form's payload (modelType temporal-entity)";

const isTime = (t: number | null): t is number =>
  t !== null && Number.isInteger(t);

/**
 * The problems with a point's time, one message each, and the existing
 * point at that time, if the caller can see one: making it again would
 * write nothing, so it is refused, naming the point (#1126).
 */
export function pointErrors(
  at: number | null,
  existing: Named | null,
): string[] {
  if (at === null) return ["Give the point's time."];
  if (!isTime(at)) return ["The point's time is not a time."];
  return existing
    ? [
        `There's already a point at this time: ${existing.name} (${existing.uid}).`,
      ]
    : [];
}

/**
 * Create Temporal Entity Writer
 *
 * One point in time, or one standalone period in time (#1126,
 * docs/dev/modelling-expressions.md "Temporal"), written as the methods
 * write them, through the shared `domains/temporal.ts`:
 *
 * - a point: `point > 1225 > 550023`, its value `value > 1726 > time in
 *   milliseconds` (unless that value exists) and `point > 5025 > value`;
 * - a period: `period > 1225 > 2064`, `period > 1384 > start point` and,
 *   with an end, `period > 1281 > end point`, each point written as above
 *   unless one with its name is visible to the caller.
 *
 * Nothing is named by the person: points are `<ms>·<time-in-ms UID>` and
 * periods `period·<start ms>`, so the methods find the points again.
 */
@Injectable()
export class TemporalEntityWriter implements FactGenerator {
  private readonly logger = new Logger(TemporalEntityWriter.name);

  constructor(private readonly archivistService: ArchivistService) {}

  canHandle(modelType: string): boolean {
    return modelType === ModelType.TEMPORAL_ENTITY;
  }

  getSupportedTypes(): string[] {
    return [ModelType.TEMPORAL_ENTITY];
  }

  validateModel(model: unknown): ValidationResult {
    return isTemporalEntityPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The times' checks, and for a point whether the caller can already see
   * one at that time. The time-in-ms kind is found in the caller's
   * collections; without it nothing can be made.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isTemporalEntityPayload(model)) return this.validateModel(model);

    const { times } = model;
    if (times.type === "period") {
      const errors = newPeriodErrors(times.start, times.end);
      return { valid: errors.length === 0, errors, warnings: [] };
    }

    let existing: Named | null = null;
    if (isTime(times.at)) {
      const scope = options.visibleCollections ?? [];
      try {
        const timeKind = await findTimeInMsKind(this.archivistService, scope);
        const name = pointName(times.at, timeKind.uid);
        const uid = await this.archivistService.findIndividualByName(
          POINT_IN_TIME.uid,
          name,
          scope,
        );
        existing = uid === null ? null : { uid, name };
      } catch (error) {
        return { valid: false, errors: [error.message], warnings: [] };
      }
    }
    const errors = pointErrors(times.at, existing);
    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * A point's or a period's facts, in the order of `pointFacts` and
   * `periodFacts`. Nothing is written for a missing or invalid time, or for
   * a point that exists already; the checks report those.
   */
  async generateFacts(
    model: TemporalEntityPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isTemporalEntityPayload(model)) throw new Error(UNTAGGED);

    const { times, meta } = model;
    const start = times.type === "point" ? times.at : times.start;
    if (!isTime(start)) return [];

    const { collection } = meta;
    const scope = options?.visibleCollections ?? [];
    const timeKind = await findTimeInMsKind(this.archivistService, scope);

    const fact: FactOf = (lh, rel, rh, extra = {}) => ({
      lh_object_uid: lh.uid,
      lh_object_name: lh.name,
      rel_type_uid: rel.uid,
      rel_type_name: rel.phrase,
      rh_object_uid: rh.uid,
      rh_object_name: rh.name,
      partial_definition: "",
      collection_uid: collection.uid,
      collection_name: collection.name,
      ...extra,
    });

    let nextUid = model.uid;
    const take = () => {
      if (nextUid > MAX_TEMP_UID) {
        throw new Error(
          `The points and their values need temporary UIDs up to ${MAX_TEMP_UID}; there are too many.`,
        );
      }
      return nextUid++;
    };
    const lookups = {
      findPoint: (name: string) =>
        this.archivistService.findIndividualByName(
          POINT_IN_TIME.uid,
          name,
          scope,
        ),
      findValue: (name: string) =>
        this.archivistService.findValueByName(timeKind.uid, name, scope),
      take,
    };

    let facts: Fact[];
    if (times.type === "point") {
      facts = pointFacts(
        fact,
        await resolvePoint(start, timeKind, lookups),
        timeKind,
      );
    } else {
      const period: Named = { uid: take(), name: periodName(start) };
      const startPoint = await resolvePoint(start, timeKind, lookups);
      const end: ResolvedPoint | null =
        isTime(times.end) && times.end > start
          ? await resolvePoint(times.end, timeKind, lookups)
          : null;
      facts = periodFacts(fact, { period, start: startPoint, end, timeKind });
    }

    this.logger.debug(
      `Generated ${facts.length} facts for a ${times.type} in time at ${start}`,
    );
    return facts;
  }
}
