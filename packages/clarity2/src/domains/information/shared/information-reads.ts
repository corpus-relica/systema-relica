import type {
  InformationStatus,
  InformationVersionNode,
  NamedRef,
} from "@relica/types";
import type { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { aspectValue } from "../../aspect/individual/aspect-individual.reader";
import {
  type ReadingsBook,
  endRef,
  factsPlaying,
  otherEnd,
} from "../../one-step";
import { INFORMATION_RELATION_UIDS as R } from "./information.constants";

/**
 * The most versions one tree is read for: a guard against a runaway walk,
 * not a design limit.
 */
export const MAX_VERSIONS = 100;

type RelatedFactsSource = Pick<ArchivistService, "getAllRelatedFacts">;

/**
 * Status aspect possessed by this entity: exactly 1727 (its cone holds the
 * temporal anchors) with the entity as role 1, the possessor, read from the
 * entity's facts; the lowest fact UID if there are several, with its value's
 * name (aspect > 5020 > quality). Status semantics stay uninterpreted
 * (#885). The book must hold 1727 and the aspect value relations.
 */
export async function statusOf(
  archivist: RelatedFactsSource,
  uid: number,
  facts: any[],
  book: ReadingsBook,
  visibleCollections: number[],
): Promise<InformationStatus | null> {
  const statusFact = factsPlaying(uid, facts, R.POSSESSION, 1, book)[0];
  if (!statusFact) return null;

  const aspect = otherEnd(uid, statusFact);
  const value = aspectValue(
    aspect.uid,
    await archivist.getAllRelatedFacts(aspect.uid, visibleCollections),
    book,
  );
  return {
    uid: aspect.uid,
    name: aspect.name,
    value: value ? { uid: value.uid, name: value.name } : null,
  };
}

/**
 * The version tree a piece of information belongs to (#1186; Gellish Part 4
 * §7.1.4): everything linked to it through 1393 "is a next version of"
 * (version > 1393 > older, the version as role 1), either way, each with its
 * status and what it is a next version of. Oldest first: by the fewest steps
 * from a version that is a next version of nothing, then by UID; a loop is
 * cut where it closes, and its members come last.
 *
 * A version may have several next versions (a branch), so the current
 * versions are every END of the tree: the versions nothing is a next
 * version of (0, 1 or more). Empty when it takes part in no 1393 fact.
 *
 * `facts` are `uid`'s own; the other versions' facts are read here. The
 * book must hold 1393, 1727 and the aspect value relations.
 */
export async function versionTree(
  archivist: RelatedFactsSource,
  uid: number,
  facts: any[],
  book: ReadingsBook,
  visibleCollections: number[],
): Promise<{ versions: InformationVersionNode[]; current: NamedRef[] }> {
  const names = new Map<number, string>();
  const factsOf = new Map<number, any[]>([[uid, facts]]);
  const older = new Map<number, Set<number>>(); // version → what it succeeds
  const newer = new Map<number, Set<number>>(); // version → its next versions
  const link = (from: Map<number, Set<number>>, a: number, b: number) => {
    if (!from.has(a)) from.set(a, new Set());
    from.get(a)!.add(b);
  };

  const seen = new Set([uid]);
  const queue = [uid];
  while (queue.length > 0) {
    const version = queue.shift()!;
    let own = factsOf.get(version);
    if (own === undefined) {
      own = await archivist.getAllRelatedFacts(version, visibleCollections);
      factsOf.set(version, own);
    }
    for (const fact of factsPlaying(
      version,
      own,
      R.SUCCESSION,
      "either",
      book,
    )) {
      const { role1: next, role2: previous } = book.orientationOf(fact);
      if (next === previous) continue;
      names.set(version, endRef(fact, version).name);
      const other = otherEnd(version, fact);
      names.set(other.uid, other.name);
      link(older, next, previous);
      link(newer, previous, next);
      if (!seen.has(other.uid) && seen.size < MAX_VERSIONS) {
        seen.add(other.uid);
        queue.push(other.uid);
      }
    }
  }
  if (older.size === 0) return { versions: [], current: [] };

  // Steps from the oldest versions, along their next versions.
  const members = [...seen];
  const steps = new Map<number, number>();
  const frontier = members.filter((v) => !older.has(v));
  frontier.forEach((v) => steps.set(v, 0));
  while (frontier.length > 0) {
    const version = frontier.shift()!;
    for (const next of newer.get(version) ?? []) {
      if (!seen.has(next) || steps.has(next)) continue;
      steps.set(next, steps.get(version)! + 1);
      frontier.push(next);
    }
  }
  const order = (a: number, b: number) =>
    (steps.get(a) ?? Infinity) - (steps.get(b) ?? Infinity) || a - b;
  const named = (v: number): NamedRef => ({ uid: v, name: names.get(v) ?? "" });

  members.sort(order);
  const statuses = await Promise.all(
    members.map((v) =>
      statusOf(archivist, v, factsOf.get(v) ?? [], book, visibleCollections),
    ),
  );
  return {
    versions: members.map((v, i) => ({
      ...named(v),
      status: statuses[i],
      next_of: [...(older.get(v) ?? [])]
        .filter((p) => seen.has(p))
        .sort(order)
        .map(named),
    })),
    current: members
      .filter((v) => ![...(newer.get(v) ?? [])].some((n) => seen.has(n)))
      .map(named),
  };
}
