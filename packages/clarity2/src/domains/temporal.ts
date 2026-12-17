/**
 * Points and periods in time, as the methods write them (#1119; Create
 * Temporal Entity #1126 and Individual State #1120 reuse it). See
 * docs/dev/modelling-expressions.md ("Temporal"):
 *
 * - a point: `point > 1225 > 550023`, named "<ms>·<time-in-ms UID>";
 *   `value > 1726 > time in milliseconds`, named "<ms>"; `point > 5025 >
 *   value`, with no unit (`findOrCreatePoint`);
 * - a period: `period > 1225 > 2064`, named "period·<start ms>"; `period >
 *   1384 > start point`; `period > 1281 > end point` (`openPeriod`,
 *   `closePeriod`).
 *
 * Points and values are interned by name in the caller's collections, so a
 * period starting where another ends shares its point.
 */
import type { Fact } from "../types/fact-generation.types";
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import type { Named } from "./kind-definition";
import { FactOf, qualificationFact } from "./qualification";
import { classificationFact } from "./individual";
import { Uid } from "@relica/types";

export const POINT_IN_TIME: Named = { uid: "550023", name: "point in time" };
export const PERIOD_IN_TIME: Named = { uid: "2064", name: "period in time" };

/**
 * The kind a point's value is a value of. Relica minted it, so its UID
 * differs per environment: it is found by name under its supertype.
 */
export const TIME_IN_MS = {
  name: "time in milliseconds",
  supertype: "4690", // representation of time
} as const;

export const TEMPORAL_RELATIONS = {
  NUMBER: { uid: "5025", phrase: "maps on scale to" },
  BEGINS_AT: { uid: "1384", phrase: "begins at" },
  TERMINATES_AT: { uid: "1281", phrase: "terminates at" },
} as const;

export const pointName = (ms: number, timeKind: Uid) => `${ms}·${timeKind}`;
export const periodName = (startMs: number) => `period·${startMs}`;

/**
 * A point in time with its value; `isNew` parts get written. An existing
 * point already has its value, which isn't looked up (null).
 */
export interface ResolvedPoint {
  point: Named;
  value: Named | null;
  isNewPoint: boolean;
  isNewValue: boolean;
}

/**
 * The point at `ms`: an existing one with that name, else a new one with a
 * temporary UID (`take`), and its value likewise. An existing point already
 * has its value.
 */
export async function resolvePoint(
  ms: number,
  timeKind: Named,
  {
    findPoint,
    findValue,
    take,
  }: {
    findPoint: (name: string) => Promise<Uid | null>;
    findValue: (name: string) => Promise<Uid | null>;
    take: () => Uid;
  },
): Promise<ResolvedPoint> {
  const name = pointName(ms, timeKind.uid);
  const existing = await findPoint(name);
  if (existing !== null) {
    return {
      point: { uid: existing, name },
      value: null,
      isNewPoint: false,
      isNewValue: false,
    };
  }
  const point: Named = { uid: take(), name };
  const existingValue = await findValue(String(ms));
  return existingValue !== null
    ? {
        point,
        value: { uid: existingValue, name: String(ms) },
        isNewPoint: true,
        isNewValue: false,
      }
    : {
        point,
        value: { uid: take(), name: String(ms) },
        isNewPoint: true,
        isNewValue: true,
      };
}

/** A new point's facts (none for an existing point). */
export function pointFacts(
  fact: FactOf,
  point: ResolvedPoint,
  timeKind: Named,
): Fact[] {
  if (!point.isNewPoint) return [];
  const facts = [classificationFact(fact, point.point, POINT_IN_TIME)];
  if (point.isNewValue) {
    facts.push(qualificationFact(fact, point.value!, timeKind, ""));
  }
  facts.push(fact(point.point, TEMPORAL_RELATIONS.NUMBER, point.value!));
  return facts;
}

/**
 * A new period's facts, in this order: its classification, its start
 * point, `period > 1384 > start`, and with an end, its end point and
 * `period > 1281 > end`.
 */
export function periodFacts(
  fact: FactOf,
  {
    period,
    start,
    end,
    timeKind,
  }: {
    period: Named;
    start: ResolvedPoint;
    end: ResolvedPoint | null;
    timeKind: Named;
  },
): Fact[] {
  const R = TEMPORAL_RELATIONS;
  const facts = [
    classificationFact(fact, period, PERIOD_IN_TIME),
    ...pointFacts(fact, start, timeKind),
    fact(period, R.BEGINS_AT, start.point),
  ];
  if (end) {
    facts.push(...pointFacts(fact, end, timeKind));
    facts.push(fact(period, R.TERMINATES_AT, end.point));
  }
  return facts;
}

/**
 * The time-in-milliseconds kind, found by name in the caller's
 * collections; a writer can't make points without it.
 */
export async function findTimeInMsKind(
  archivistService: Pick<ArchivistService, "findSubtypeByName">,
  visibleCollections: Uid[],
): Promise<Named> {
  const uid = await archivistService.findSubtypeByName(
    TIME_IN_MS.supertype,
    TIME_IN_MS.name,
    visibleCollections,
  );
  if (uid === null) {
    throw new Error(
      `No kind "${TIME_IN_MS.name}" under representation of time is visible, so no point in time can be made.`,
    );
  }
  return { uid, name: TIME_IN_MS.name };
}

/**
 * The problems with a new period's times, one message each: a start is
 * required, and an end must come after it. Times are milliseconds since
 * 1970.
 */
export function newPeriodErrors(
  start: number | null,
  end: number | null,
): string[] {
  const errors: string[] = [];
  const valid = (t: number | null) => t !== null && Number.isInteger(t);
  if (start === null) errors.push("Give the period's start time.");
  else if (!valid(start)) errors.push("The period's start time is not a time.");
  if (end !== null && !valid(end)) {
    errors.push("The period's end time is not a time.");
  } else if (valid(start) && valid(end) && end! <= start!) {
    errors.push("The period's end time must come after its start time.");
  }
  return errors;
}
