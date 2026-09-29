import type { Cardinality, CollectionRef, PayloadOf } from "@relica/types";

/**
 * A defining aspect as the form edits it: the aspect kind and its value, with
 * their names for display, and the name of the kind's own aspect ("colour of
 * a red car"). An empty name means the suggested one. `newValue` is a value
 * the form adds to the aspect kind instead of picking one (#1110).
 */
export interface DefiningAspectRow {
  aspect: number;
  aspectName: string;
  value: number;
  valueName: string;
  name: string;
  newValue: { name: string; definition: string } | null;
}

/**
 * A defining part as the form edits it, with its counts as typed: parts per
 * whole and wholes per part, each a minimum and a maximum ("n" or empty for
 * no maximum).
 */
export interface DefiningPartRow {
  part: number;
  partName: string;
  perWholeMin: string;
  perWholeMax: string;
  perPartMin: string;
  perPartMax: string;
}

/** What the Define Kind of Physical Object form edits (#1110). */
export interface KindOfPhysicalObjectFormValues {
  uid: number;
  name: string;
  nature: "kind";
  category: "physical-object";
  definitions: string[];
  supertypes: number[];
  supertypeNames: string[];
  defining_aspects: DefiningAspectRow[];
  defining_components: DefiningPartRow[];
  intended_functions: number[];
  intended_functions_names: string[];
  defining_roles: number[];
  defining_roles_names: string[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  inverses: string[];
  collection: CollectionRef;
}

export const kindOfPhysicalObjectInitialValues = (
  collection: CollectionRef
): KindOfPhysicalObjectFormValues => ({
  uid: 1,
  name: "",
  nature: "kind",
  category: "physical-object",
  definitions: [""],
  supertypes: [730044], // "physical object"
  supertypeNames: ["physical object"],
  defining_aspects: [],
  defining_components: [],
  intended_functions: [],
  intended_functions_names: [],
  defining_roles: [],
  defining_roles_names: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  inverses: [],
  collection,
});

/** "a" or "an" before a name. */
export const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/** The suggested name of a kind's own aspect: "colour of a red car". */
export const suggestedAspectName = (aspectName: string, kindName: string) =>
  aspectName.trim() && kindName.trim()
    ? `${aspectName.trim()} of ${article(kindName.trim())} ${kindName.trim()}`
    : "";

/**
 * A count as typed, as the payload carries it: both empty is no count, an
 * empty minimum is 0, and an empty maximum or "n" is no maximum. Throws on
 * anything else that isn't a number (the form shows why).
 */
export function cardinalityOf(min: string, max: string): Cardinality | null {
  const low = min.trim();
  const high = max.trim().toLowerCase();
  if (!low && !high) return null;
  const minimum = low ? Number(low) : 0;
  const maximum = !high || high === "n" ? "n" : Number(high);
  if (Number.isNaN(minimum) || Number.isNaN(maximum)) {
    throw new Error('A count is a number, or "n" for no maximum');
  }
  return { min: minimum, max: maximum };
}

export const kindOfPhysicalObjectPayload = (
  values: KindOfPhysicalObjectFormValues
): PayloadOf<"kind-of-physical-object"> => ({
  modelType: "kind-of-physical-object",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  defining_aspects: values.defining_aspects.map((row) => ({
    name: row.name.trim() || suggestedAspectName(row.aspectName, values.name),
    aspect: row.aspect,
    value: row.value,
    newValue: row.newValue
      ? { name: row.newValue.name, definition: row.newValue.definition }
      : null,
  })),
  defining_components: values.defining_components.map((row) => ({
    part: row.part,
    perWhole: cardinalityOf(row.perWholeMin, row.perWholeMax),
    perPart: cardinalityOf(row.perPartMin, row.perPartMax),
  })),
  intended_functions: values.intended_functions,
  defining_roles: values.defining_roles,
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
    inverses: values.inverses,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
