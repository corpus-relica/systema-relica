/**
 * What the individual forms' writers share (#1118, #1117, #1119; #1120 and
 * #1121 to follow): an individual is classified under its kind, may have
 * synonyms, abbreviations and codes, and its picks are checked the same
 * way. See docs/dev/modelling-expressions.md ("Classification of an
 * individual").
 */
import type { NonRelationAltNames } from "@relica/types";
import type { Fact } from "../types/fact-generation.types";
import type { Named } from "./kind-definition";
import type { FactOf } from "./qualification";

export const CLASSIFICATION = {
  uid: "1225",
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

/** An individual's alternative names; inverses belong to relations. */
export const INDIVIDUAL_ALT_NAME_RELATIONS = {
  synonyms: { uid: "1981", phrase: "is a synonym of" },
  abbrevs: { uid: "1982", phrase: "is an abbreviation of" },
  codes: { uid: "1983", phrase: "is a code for" },
} as const;

/**
 * `'x' > 1981/1982/1983 > individual`, the name in lh_object_name, both
 * definition columns empty and proposed, as the kind forms write them.
 * Empty names are skipped.
 */
export function altNameFacts(
  fact: FactOf,
  individual: Named,
  altNames: NonRelationAltNames,
): Fact[] {
  return Object.entries(INDIVIDUAL_ALT_NAME_RELATIONS).flatMap(([key, rel]) =>
    altNames[key as keyof NonRelationAltNames]
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name) =>
        fact({ uid: individual.uid, name }, rel, individual, {
          approval_status: "proposed",
        }),
      ),
  );
}

type Metadata = { nature: string; category: string } | undefined;

/** "an occurrence", "a physical object", … for an individual's category. */
const anIndividualOf = (category: string) => {
  const words = category.replace("-", " ");
  return `${/^[aeiou]/i.test(words) ? "an" : "a"} ${words}`;
};

/** "a kind of aspect", "a role", … for a kind's category. */
const aKindOf = (category: string) =>
  category === "role" ? "a role" : `a kind of ${category.replace("-", " ")}`;

/**
 * Why a pick can't be what an individual is classified as, if it can't:
 * it must be a kind of `category` ("physical-object", "occurrence").
 */
export function individualKindProblem(
  name: string,
  m: Metadata,
  category: string,
): string | null {
  const wanted = aKindOf(category);
  if (m?.nature === "kind" && m.category === category) return null;
  if (m?.nature === "individual") {
    return `${name} is an individual, not a kind; pick what kind of thing it is.`;
  }
  if (m?.nature === "qualification") {
    return `${name} is a value, not ${wanted}.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    return `${name} is ${aKindOf(m.category)}, not ${wanted}.`;
  }
  return `${name} is not ${wanted}.`;
}

/**
 * Why a pick can't be an individual of `category`, if it can't; with no
 * category, any individual will do.
 */
export function individualProblem(
  name: string,
  m: Metadata,
  category?: string,
): string | null {
  const what = category ? anIndividualOf(category) : "an individual";
  if (m?.nature === "individual" && (!category || m.category === category)) {
    return null;
  }
  if (m?.nature === "kind") {
    return `${name} is a kind, not an individual; pick ${what} itself.`;
  }
  if (!category && m?.nature === "qualification") {
    return `${name} is a value, not an individual.`;
  }
  return `${name} is not ${what}.`;
}

/** The items of `list` that appear more than once, each once. */
export const repeats = <T>(list: T[]) => [
  ...new Set(list.filter((x, i) => list.indexOf(x) !== i)),
];
