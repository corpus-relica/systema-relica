/**
 * Reading a thing's facts by the role it plays (#1248), not by the side it
 * is stored on: the readings book says which end of each fact plays which
 * role, so a stored-inverse library fact, a swapped-tag fact and a 5138
 * fact read like any other.
 */
import type { NamedRef } from "@relica/types";
import { type Rels, lhRef, rhRef, rowsOf } from "./fact-refs";
import type { ReadingsBook } from "./readings-book";

/**
 * The relations among `facts` that match any of `rels`: what a reader
 * needs readings for (relations it doesn't read are never asked).
 */
export function relationsIn(facts: any[], ...rels: Rels[]): number[] {
  return [
    ...new Set(
      rels.flatMap((r) => rowsOf(facts, r)).map((f) => Number(f.rel_type_uid)),
    ),
  ];
}

/** The role a thing plays in a fact, or "either" for both. */
export type Plays = 1 | 2 | "either";

/** The named ref of `uid` at one end of `fact`. */
export const endRef = (fact: any, uid: number): NamedRef =>
  Number(fact.lh_object_uid) === uid ? lhRef(fact) : rhRef(fact);

/** Whether `uid` plays `plays` in `fact`. */
export const playsIn = (
  uid: number,
  fact: any,
  plays: Plays,
  book: ReadingsBook,
): boolean => {
  const role = book.roleOf(uid, fact);
  return role !== null && (plays === "either" || role === plays);
};

/**
 * The facts of exactly these relations in which `uid` plays `plays`,
 * lowest fact UID first.
 */
export function factsPlaying(
  uid: number,
  facts: any[],
  rels: Rels,
  plays: Plays,
  book: ReadingsBook,
): any[] {
  return rowsOf(facts, rels).filter((fact) => playsIn(uid, fact, plays, book));
}

/** The other end of a fact `uid` takes part in. */
export function otherEnd(uid: number, fact: any): NamedRef {
  return Number(fact.lh_object_uid) === uid ? rhRef(fact) : lhRef(fact);
}

/**
 * What `uid` is related to by exactly these relations while playing
 * `plays`: the other end of each fact, each thing once, in fact order.
 * E.g. a meeting's participants are `relatedAs(meeting, facts, 5644, 1)`,
 * what a person takes part in `relatedAs(person, facts, 5644, 2)`.
 */
export function relatedAs(
  uid: number,
  facts: any[],
  rels: Rels,
  plays: Plays,
  book: ReadingsBook,
): NamedRef[] {
  const things = new Map<number, NamedRef>();
  for (const fact of factsPlaying(uid, facts, rels, plays, book)) {
    const thing = otherEnd(uid, fact);
    if (!things.has(thing.uid)) things.set(thing.uid, thing);
  }
  return Array.from(things.values());
}

/** The first of them, or null. */
export function firstRelatedAs(
  uid: number,
  facts: any[],
  rels: Rels,
  plays: Plays,
  book: ReadingsBook,
): NamedRef | null {
  return relatedAs(uid, facts, rels, plays, book)[0] ?? null;
}

/**
 * How `fact` reads from `uid`'s end: its stored phrase when that is a
 * phrase reading `uid`'s role first (the author's wording, #1124), else
 * the relation's first phrase that does (5644 from the occurrence "has as
 * participant", from the participant "is participant in"), else the
 * relation's name, else the stored text. A stored relation name counts as
 * no phrase.
 */
export function phraseAs(uid: number, fact: any, book: ReadingsBook): string {
  const stored = String(fact.rel_type_name ?? "").trim();
  const role = book.roleOf(uid, fact);
  if (role === null) return stored;
  const readings = book.readingsOf(Number(fact.rel_type_uid));
  const fromRole = role === 1 ? readings.role1First : readings.role2First;
  return fromRole.includes(stored) && stored !== readings.name
    ? stored
    : book.phraseFrom(Number(fact.rel_type_uid), role, stored);
}
