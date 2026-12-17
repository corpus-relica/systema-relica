/**
 * Facts as named refs (#1225): the pure helpers the base models and the
 * domain readers share (`domains/one-step.ts` re-exports them).
 */
import { type NamedRef, type Uid, compareUids } from "@relica/types";

/** Relations to match: one, a list, or a cone read from Archivist. */
export type Rels = Uid | readonly Uid[] | ReadonlySet<Uid>;

/** The facts of exactly these relations, lowest fact UID first. */
export function rowsOf(facts: any[], rels: Rels) {
  const wanted =
    typeof rels === "string"
      ? new Set<Uid>([rels])
      : rels instanceof Set
        ? rels
        : new Set<Uid>(rels as readonly Uid[]);
  return facts
    .filter((f) => wanted.has(f.rel_type_uid))
    .sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
}

export const lhRef = (fact: any): NamedRef => ({
  uid: fact.lh_object_uid,
  name: fact.lh_object_name ?? "",
});

export const rhRef = (fact: any): NamedRef => ({
  uid: fact.rh_object_uid,
  name: fact.rh_object_name ?? "",
});
