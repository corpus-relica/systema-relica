/**
 * One-step reading for the details panels (#1225): what an entity is
 * directly related to, read from its facts once (`getAllRelatedFacts`, both
 * sides) on exact relation UIDs, as named refs. The state reader set the
 * pattern (#1155); occurrences (#1230) and physical objects (#1229) share
 * it.
 */
import type { NamedRef, StateAspect, StatePeriod } from "@relica/types";
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import type { PeriodInTimeReader } from "../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { aspectValue } from "./aspect/individual/aspect-individual.reader";

const HAS_ASPECT = 1727;
const CLASSIFICATION = 1225;

/** Relations to match: one, a list, or a cone read from Archivist. */
export type Rels = number | readonly number[] | ReadonlySet<number>;

/** The facts of exactly these relations, lowest fact UID first. */
export function rowsOf(facts: any[], rels: Rels) {
  const wanted =
    typeof rels === "number"
      ? new Set([rels])
      : rels instanceof Set
        ? rels
        : new Set(rels as readonly number[]);
  return facts
    .filter((f) => wanted.has(Number(f.rel_type_uid)))
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid));
}

export const lhRef = (fact: any): NamedRef => ({
  uid: Number(fact.lh_object_uid),
  name: fact.lh_object_name ?? "",
});

export const rhRef = (fact: any): NamedRef => ({
  uid: Number(fact.rh_object_uid),
  name: fact.rh_object_name ?? "",
});

/**
 * What the entity is related to by exactly these relations, with the entity
 * on the given side (`self > R > x` for "lh", `x > R > self` for "rh"): the
 * other end of each fact, each thing once, in fact order.
 */
export function related(
  uid: number,
  facts: any[],
  rels: Rels,
  selfOn: "lh" | "rh",
): NamedRef[] {
  const things = new Map<number, NamedRef>();
  for (const fact of rowsOf(facts, rels)) {
    if (Number(fact[`${selfOn}_object_uid`]) !== uid) continue;
    const thing = selfOn === "lh" ? rhRef(fact) : lhRef(fact);
    if (!things.has(thing.uid)) things.set(thing.uid, thing);
  }
  return Array.from(things.values());
}

/** The first of them, or null. */
export function firstRelated(
  uid: number,
  facts: any[],
  rels: Rels,
  selfOn: "lh" | "rh",
): NamedRef | null {
  return related(uid, facts, rels, selfOn)[0] ?? null;
}

/** The aspects the entity has (self > 1727 > aspect, exactly: its cone holds 4800/4872). */
export function aspectRefsOf(uid: number, facts: any[]): NamedRef[] {
  return related(uid, facts, HAS_ASPECT, "lh");
}

/** An aspect with its kind (its 1225) and its value, from its own facts. */
export function possessedAspect(aspect: NamedRef, facts: any[]): StateAspect {
  const classification = rowsOf(facts, CLASSIFICATION).find(
    (f) => Number(f.lh_object_uid) === aspect.uid,
  );
  return {
    ...aspect,
    classifier: classification ? rhRef(classification) : null,
    value: aspectValue(aspect.uid, facts),
  };
}

/** Each aspect's kind and value: one read of each aspect's facts. */
export function readAspects(
  archivistService: Pick<ArchivistService, "getAllRelatedFacts">,
  refs: NamedRef[],
  visibleCollections: number[],
): Promise<StateAspect[]> {
  return Promise.all(
    refs.map(async (ref) =>
      possessedAspect(
        ref,
        await archivistService.getAllRelatedFacts(ref.uid, visibleCollections),
      ),
    ),
  );
}

/** A period with its start and end in ms (null while it has none). */
export async function readTimedPeriod(
  periodInTimeReader: Pick<PeriodInTimeReader, "enrichPeriodInTimeAspect">,
  ref: NamedRef | null,
  visibleCollections: number[],
): Promise<StatePeriod | null> {
  if (!ref) return null;
  const period = await periodInTimeReader.enrichPeriodInTimeAspect(
    { uid: ref.uid },
    visibleCollections,
  );
  return {
    ...ref,
    start_ms: period.start_point?.unix_time_ms ?? null,
    end_ms: period.end_point?.unix_time_ms ?? null,
    duration_ms: period.duration_ms ?? null,
  };
}
