import {
  type Cardinality,
  type CollectionRef,
  PHYSICAL_OBJECT,
  type PayloadOf,
} from "@relica/types";
import type { DefiningAspectRow } from "./definingAspects";
import { definingAspectsPayload } from "./definingAspects";
import type { Uid } from "@relica/types";

export type { DefiningAspectRow };
export { suggestedAspectName } from "./definingAspects";

/**
 * A defining part as the form edits it, with its counts as typed: parts per
 * whole and wholes per part, each a minimum and a maximum ("n" or empty for
 * no maximum).
 */
export interface DefiningPartRow {
  part: Uid | null;
  partName: string;
  perWholeMin: string;
  perWholeMax: string;
  perPartMin: string;
  perPartMax: string;
}

/**
 * What the Define Kind of Physical Object form edits (#1110). No inverses:
 * inverse phrases name relations (#1147).
 */
export interface KindOfPhysicalObjectFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "physical-object";
  definitions: string[];
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  defining_aspects: DefiningAspectRow[];
  defining_components: DefiningPartRow[];
  intended_functions: (Uid | null)[];
  intended_functions_names: string[];
  defining_roles: (Uid | null)[];
  defining_roles_names: string[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  collection: CollectionRef;
}

export const kindOfPhysicalObjectInitialValues = (
  collection: CollectionRef,
): KindOfPhysicalObjectFormValues => ({
  uid: "1",
  name: "",
  nature: "kind",
  category: "physical-object",
  definitions: [""],
  supertypes: [PHYSICAL_OBJECT], // "physical object"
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
  collection,
});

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
  values: KindOfPhysicalObjectFormValues,
): PayloadOf<"kind-of-physical-object"> => ({
  modelType: "kind-of-physical-object",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  defining_aspects: definingAspectsPayload(
    values.defining_aspects,
    values.name,
  ),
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
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
