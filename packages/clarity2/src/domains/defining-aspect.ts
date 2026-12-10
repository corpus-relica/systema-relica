/**
 * A kind's defining aspects: "every red car's colour is red" (#1110). Kind
 * of Physical Object, Kind of Occurrence (#1114), Kind of State (#1115) and
 * Kind of Information (#1116) write and check them here, so the forms can't
 * drift apart. The facts are in
 * docs/dev/modelling-expressions.md ("The definition model of a kind of
 * physical object").
 */
import type { DefiningAspect } from "@relica/types";
import type { Fact } from "../types/fact-generation.types";
import { Named, article, definitionOf } from "./kind-definition";
import { tempAfter, tempTaker, tempsLeftAfter } from "./temp-uids";
import { FactOf, qualificationFact } from "./qualification";
import { Uid } from "@relica/types";

/** "intrinsic aspect" (⊂ role): the supertype of a kind's possessed aspects. */
export const INTRINSIC_ASPECT_UID = "4289";

/** Each relation with the DB phrase the forms write, role-1 on the left. */
export const DEFINING_ASPECT_RELATIONS = {
  SPECIALIZATION: { uid: "1146", phrase: "is a specialization of" },
  DISCRIMINATING_ASPECT: {
    uid: "5652",
    phrase: "has subtypes that have as discriminating aspect a",
  },
  INTRINSIC_ASPECT: {
    uid: "5738",
    phrase: "has by definition as possible intrinsic aspect a",
  },
  ROLE_BY_DEFINITION: {
    uid: "5343",
    phrase: "can by definition possibly play a role as a",
  },
  // Written possessed-aspect first, as the method and the library do.
  QUALIFIED_BY_DEFINITION: {
    uid: "5283",
    phrase: "is by definition qualified as",
  },
} as const;

/**
 * The rows that are written: an aspect, a name, and a picked value or a
 * named new one. The checks report the others.
 */
export const writtenAspects = (rows: DefiningAspect[]): DefiningAspect[] =>
  rows.filter(
    (a) =>
      a.aspect &&
      a.name.trim() &&
      (a.newValue ? a.newValue.name.trim() : a.value),
  );

/** The existing entities the rows name: each aspect kind and picked value. */
export const aspectEntities = (rows: DefiningAspect[]): Uid[] =>
  rows
    .flatMap((a) => (a.newValue ? [a.aspect] : [a.aspect, a.value]))
    .filter(Boolean);

/** The aspect kinds that get a new value, whose values the checks read. */
export const aspectsWithNewValues = (rows: DefiningAspect[]): Uid[] => [
  ...new Set(rows.filter((a) => a.aspect && a.newValue).map((a) => a.aspect)),
];

/**
 * Each possessed aspect and each new value takes a temp UID after the
 * kind's; they run out at "99" (MAX_TEMP_UID).
 */
export const assertTempUidsLeft = (kindUid: Uid, rows: DefiningAspect[]) => {
  const newValues = rows.filter((a) => a.newValue).length;
  if (rows.length + newValues > tempsLeftAfter(kindUid)) {
    throw new Error(
      `A kind can have at most ${tempsLeftAfter(kindUid)} new defining aspects and values in one submit`,
    );
  }
};

/**
 * `supertype > 5652 > aspect kind`: the supertype's subtypes are told apart
 * by these aspects (Part 2 §3.5 of the Gellish Modelling Method). Written
 * once: not when the supertype already has it.
 */
export async function discriminatingAspectFacts(
  supertypes: Uid[],
  rows: DefiningAspect[],
  existingOf: (supertype: Uid) => Promise<Uid[]>,
  named: (uid: Uid) => Named,
  fact: FactOf,
): Promise<Fact[]> {
  const aspectKinds = [...new Set(rows.map((a) => a.aspect))];
  if (!aspectKinds.length) return [];
  const facts: Fact[] = [];
  for (const uid of supertypes) {
    const existing = await existingOf(uid);
    for (const aspectKind of aspectKinds) {
      if (!existing.includes(aspectKind)) {
        facts.push(
          fact(
            named(uid),
            DEFINING_ASPECT_RELATIONS.DISCRIMINATING_ASPECT,
            named(aspectKind),
          ),
        );
      }
    }
  }
  return facts;
}

/**
 * Each defining aspect is the kind's own possessed aspect, a role of the
 * aspect kind, qualified by the value:
 * `A > 1146 > 4289`, `kind > 5738 > A`, `aspect kind > 5343 > A`,
 * `A > 5283 > value`. A value the form adds is a new qualification of the
 * aspect kind (`value > 1726 > aspect kind`, `qualification.ts`). A takes the temp UIDs after
 * the kind's, and new values the ones after those.
 */
export function possessedAspectFacts(
  kind: Named,
  rows: DefiningAspect[],
  named: (uid: Uid) => Named,
  fact: FactOf,
): Fact[] {
  if (!rows.length) return [];
  const R = DEFINING_ASPECT_RELATIONS;
  const intrinsicAspect = named(INTRINSIC_ASPECT_UID);
  const facts: Fact[] = [];
  // the aspects take the temp UIDs after the kind's, new values the ones after those
  const nextValueUid = tempTaker(
    kind.uid,
    "The kind's defining aspects and new values",
    1 + rows.length,
  );
  rows.forEach((row, i) => {
    const aspectKind = named(row.aspect);
    const possessed: Named = {
      uid: tempAfter(kind.uid, 1 + i),
      name: row.name.trim(),
    };
    facts.push(
      fact(
        possessed,
        R.SPECIALIZATION,
        intrinsicAspect,
        definitionOf(
          intrinsicAspect.name,
          `that is the ${aspectKind.name} of ${article(kind.name)} ${kind.name}`,
        ),
      ),
      fact(kind, R.INTRINSIC_ASPECT, possessed),
      fact(aspectKind, R.ROLE_BY_DEFINITION, possessed),
    );
    let value = named(row.value);
    if (row.newValue) {
      value = { uid: nextValueUid(), name: row.newValue.name.trim() };
      facts.push(
        qualificationFact(fact, value, aspectKind, row.newValue.definition),
      );
    }
    facts.push(fact(possessed, R.QUALIFIED_BY_DEFINITION, value));
  });
  return facts;
}

/** What the checks know about each pick. */
export interface AspectPicks {
  /** Is the entity a `nature` of this category ("kind" by default)? */
  is: (uid: Uid, category: string, nature?: string) => boolean;
  nameOf: (uid: Uid) => string;
  /** The names of each aspect kind's values, for rows adding a new one. */
  valuesOf?: Map<Uid, string[]>;
}

/** Each defining aspect's problems, one message per problem (#1110). */
export function definingAspectErrors(
  rows: DefiningAspect[],
  { is, nameOf, valuesOf }: AspectPicks,
): string[] {
  const errors: string[] = [];
  rows.forEach((row, i) => {
    const which = `Defining aspect ${i + 1}`;
    if (!row.aspect) errors.push(`${which}: pick the aspect.`);
    else if (!is(row.aspect, "aspect")) {
      errors.push(`${which}: ${nameOf(row.aspect)} is not a kind of aspect.`);
    }
    if (row.newValue) {
      const name = row.newValue.name.trim();
      const taken = (valuesOf?.get(row.aspect) ?? []).some(
        (existing) => existing.trim().toLowerCase() === name.toLowerCase(),
      );
      if (!name) errors.push(`${which}: give the new value a name.`);
      else if (taken) {
        errors.push(
          `${which}: ${nameOf(row.aspect)} already has a value called "${name}"; pick it instead.`,
        );
      }
    } else if (!row.value) errors.push(`${which}: pick its value.`);
    else if (!is(row.value, "aspect", "qualification")) {
      errors.push(
        `${which}: ${nameOf(row.value)} is not a value (a qualification of an aspect).`,
      );
    }
    if (!row.name.trim()) errors.push(`${which}: give it a name.`);
  });
  return errors;
}
