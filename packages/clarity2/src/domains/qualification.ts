/**
 * A value of a kind: `value > 1726 > kind`, "teal is a qualification of
 * colour" (#1122). Qualify Aspect, Kind of Aspect's values (#1111) and the
 * defining aspects' new values (#1110) write and check values here, so they
 * can't drift apart. The facts are in docs/dev/modelling-expressions.md
 * ("Qualitative subtype").
 */
import type { NewValue } from "@relica/types";
import type { Fact } from "../types/fact-generation.types";
import { Named, Relation, definitionOf } from "./kind-definition";

/** Qualifier first: the value on the left, the kind it qualifies on the right. */
export const QUALIFICATION = {
  uid: 1726,
  phrase: "is a qualification of",
} as const;

export type FactOf = (
  lh: Named,
  rel: Relation,
  rh: Named,
  extra?: Partial<Fact>,
) => Fact;

/**
 * `value > 1726 > kind`, with the library's definition split: "between green
 * and blue" and "is a colour between green and blue".
 */
export const qualificationFact = (
  fact: FactOf,
  value: Named,
  kind: Named,
  clause: string,
): Fact => fact(value, QUALIFICATION, kind, definitionOf(kind.name, clause));

/**
 * The problems with the values a form adds to a kind, one message per
 * problem: a row with no name, a name already in the list, the kind's own
 * name, or a name the kind already has (`existing`, case-insensitive).
 */
export function newValueErrors(
  values: NewValue[],
  {
    kindName,
    noun = "aspect",
    existing = [],
  }: { kindName: string; noun?: string; existing?: string[] },
): string[] {
  const errors: string[] = [];
  const kindKey = kindName.trim().toLowerCase();
  const taken = new Set(existing.map((name) => name.trim().toLowerCase()));
  const seen = new Set<string>();
  values.forEach((value, i) => {
    const which = `Value ${i + 1}`;
    const name = value.name.trim();
    const key = name.toLowerCase();
    if (!name) errors.push(`${which}: give it a name, or remove the row.`);
    else if (kindKey && key === kindKey) {
      errors.push(`${which}: a value can't have the ${noun}'s own name.`);
    } else if (seen.has(key)) {
      errors.push(`${which}: "${name}" is already in the list.`);
    } else if (taken.has(key)) {
      errors.push(
        `${which}: ${kindName.trim()} already has a value called "${name}".`,
      );
    }
    seen.add(key);
  });
  return errors;
}
