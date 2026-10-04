import { Logger } from "@nestjs/common";
import {
  ORIENTATION_EXCEPTIONS,
  type OrientationExceptionKind,
} from "@relica/types";
import type { ArchivistService } from "../archivist/archivist.service";
import { type FactOrientation, orientationOf } from "./fact-orientation";
import {
  type RelationReadings,
  exceptionKindOf,
  phraseFrom,
  readingsOf,
  relationReadings,
} from "./relation-readings";

/**
 * The readings of the relations one model read meets (#1248), looked up
 * once and then asked synchronously: which end of a fact plays which role.
 */
export interface ReadingsBook {
  /** A relation's readings; one the book wasn't loaded with reads as stored. */
  readingsOf(relation: number): RelationReadings;
  orientationOf(fact: any): FactOrientation;
  /** The role `uid` plays in `fact` (1 or 2), or null when it plays none. */
  roleOf(uid: number, fact: any): 1 | 2 | null;
  /**
   * How a fact of `relation` reads from the thing playing `role`, else
   * `fallback` (e.g. the phrase stored on the fact) when nothing is known.
   */
  phraseFrom(relation: number, role: 1 | 2, fallback: string): string;
}

export type ReadingsSource = Pick<
  ArchivistService,
  "getFactsWithExactRelation" | "getDefinitiveFactsBatch" | "getConeUids"
>;

const logger = new Logger("FactOrientation");
/** Relations already reported for an unmatched phrase, once per process. */
const reportedUnmatched = new Set<number>();

/** A book that knows no phrases: every fact reads as stored, exceptions aside. */
export const asStoredBook = (): ReadingsBook => bookOf(new Map());

/** A book of readings already known (specs, and callers that have them). */
export const bookFrom = (readings: RelationReadings[]): ReadingsBook =>
  bookOf(new Map(readings.map((r) => [r.relation, r])));

/**
 * Looks up `relations`' names (one batch) and 1981/1986 phrases (two reads
 * each), in the caller's collections, and the subtypes of each exception
 * that covers its subtypes (5138: one read). A failed lookup degrades to
 * reading as stored, which is what every reader did before #1248.
 */
export async function loadReadings(
  archivist: ReadingsSource,
  relations: Iterable<unknown>,
  scope: number[],
): Promise<ReadingsBook> {
  const uids = [
    ...new Set(
      [...relations].map(Number).filter((uid) => Number.isFinite(uid) && uid),
    ),
  ];
  if (uids.length === 0) return asStoredBook();

  const [names, kinds] = await Promise.all([
    namesOf(archivist, uids, scope),
    kindsOf(archivist, uids, scope),
  ]);
  const entries = await Promise.all(
    uids.map(async (uid): Promise<[number, RelationReadings]> => {
      const name = names.get(uid) ?? "";
      const kind = kinds.get(uid);
      try {
        return [uid, await readingsOf(archivist, uid, name, scope, kind)];
      } catch (error) {
        logger.warn(
          `No phrases for relation ${uid}, read as stored: ${error?.message ?? error}`,
        );
        return [uid, relationReadings(uid, name, [], [], kind)];
      }
    }),
  );
  return bookOf(new Map(entries));
}

function bookOf(known: Map<number, RelationReadings>): ReadingsBook {
  const readings = (relation: number) =>
    known.get(relation) ??
    relationReadings(relation, "", [], [], exceptionKindOf(relation));
  const orientation = (fact: any) => {
    const relation = Number(fact.rel_type_uid);
    const result = orientationOf(fact, readings(relation));
    if (
      result.basis === "unmatched" &&
      known.has(relation) &&
      !reportedUnmatched.has(relation)
    ) {
      reportedUnmatched.add(relation);
      logger.warn(
        `Relation ${relation}: "${fact.rel_type_name ?? ""}" (fact ${fact.fact_uid}) is none of its phrases; read as stored, role 1 on the left`,
      );
    }
    return result;
  };
  return {
    readingsOf: readings,
    orientationOf: orientation,
    roleOf: (uid, fact) => {
      const { role1, role2 } = orientation(fact);
      if (role1 === uid) return 1;
      if (role2 === uid) return 2;
      return null;
    },
    phraseFrom: (relation, role, fallback) =>
      phraseFrom(readings(relation), role) || fallback,
  };
}

/** The relations' names, from their defining facts; none on failure. */
async function namesOf(
  archivist: ReadingsSource,
  uids: number[],
  scope: number[],
): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  try {
    const results = await archivist.getDefinitiveFactsBatch(uids, scope);
    for (const result of Array.isArray(results) ? results : []) {
      const name = (result?.facts ?? [])
        .map((fact: any) => String(fact.lh_object_name ?? "").trim())
        .find((candidate: string) => candidate);
      if (name) names.set(Number(result.uid), name);
    }
  } catch (error) {
    logger.warn(`No relation names: ${error?.message ?? error}`);
  }
  return names;
}

/**
 * Each relation's exception kind: its own entry, else that of a listed
 * relation whose subtypes follow it and whose cone holds it.
 */
async function kindsOf(
  archivist: ReadingsSource,
  uids: number[],
  scope: number[],
): Promise<Map<number, OrientationExceptionKind>> {
  const kinds = new Map<number, OrientationExceptionKind>();
  for (const uid of uids) {
    const own = exceptionKindOf(uid);
    if (own) kinds.set(uid, own);
  }
  const open = uids.filter((uid) => !kinds.has(uid));
  for (const exception of ORIENTATION_EXCEPTIONS.filter((e) => e.subtypes)) {
    if (open.length === 0) break;
    try {
      const cone = await archivist.getConeUids(exception.relation, scope);
      for (const uid of open) {
        if (cone.has(uid)) kinds.set(uid, exception.kind);
      }
    } catch (error) {
      logger.warn(
        `No subtypes of relation ${exception.relation}: ${error?.message ?? error}`,
      );
    }
  }
  return kinds;
}
