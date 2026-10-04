/**
 * Facts as named refs (#1225): the pure helpers the base models and the
 * domain readers share (`domains/one-step.ts` re-exports them).
 */
import type { NamedRef } from "@relica/types";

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
