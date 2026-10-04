import type { CollectionRef, PayloadOf } from "@relica/types";
import type { DefiningAspectRow } from "./definingAspects";
import { definingAspectsPayload } from "./definingAspects";

/** What the Define Kind of State form edits (#1115). */
export interface KindOfStateFormValues {
  uid: number;
  name: string;
  nature: "kind";
  category: "state";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: number[];
  supertypeNames: string[];
  definitions: string[];
  defining_aspects: DefiningAspectRow[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  collection: CollectionRef;
}

export const kindOfStateInitialValues = (
  collection: CollectionRef,
): KindOfStateFormValues => ({
  uid: 1,
  name: "",
  nature: "kind",
  category: "state",
  supertypes: [790123], // "state"
  supertypeNames: ["state"],
  definitions: [""],
  defining_aspects: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  collection,
});

export const kindOfStatePayload = (
  values: KindOfStateFormValues,
): PayloadOf<"kind-of-state"> => ({
  modelType: "kind-of-state",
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
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
