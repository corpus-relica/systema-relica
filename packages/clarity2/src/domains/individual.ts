/**
 * What the individual forms' writers share (#1118; #1117, #1119–#1121 to
 * follow): an individual is classified under its kind. See
 * docs/dev/modelling-expressions.md ("Classification of an individual").
 */
import type { Fact } from "../types/fact-generation.types";
import type { Named } from "./kind-definition";
import type { FactOf } from "./qualification";

export const CLASSIFICATION = {
  uid: 1225,
  phrase: "is classified as a",
} as const;

/**
 * `individual > 1225 > kind`. A description goes into both definition
 * columns, since model views read the partial one; with none, both stay
 * empty. Never a generated "X is classified as a K" sentence.
 */
export const classificationFact = (
  fact: FactOf,
  individual: Named,
  kind: Named,
  description = "",
): Fact => {
  const text = description.trim();
  return fact(individual, CLASSIFICATION, kind, {
    partial_definition: text,
    full_definition: text,
  });
};
