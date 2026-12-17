import {
  ASPECT,
  type CollectionRef,
  type NewValue,
  type PayloadOf,
} from "@relica/types";
import type { Uid } from "@relica/types";

/** What the Define Kind of Aspect form edits (#1111). */
export interface KindOfAspectFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "aspect";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  /** Values of the new aspect kind, each with an optional definition. */
  values: NewValue[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  collection: CollectionRef;
}

export const kindOfAspectInitialValues = (
  collection: CollectionRef,
): KindOfAspectFormValues => ({
  uid: "1",
  name: "",
  nature: "kind",
  category: "aspect",
  supertypes: [ASPECT], // "aspect"
  supertypeNames: ["aspect"],
  definitions: [""],
  values: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  collection,
});

export const kindOfAspectPayload = (
  values: KindOfAspectFormValues,
): PayloadOf<"kind-of-aspect"> => ({
  modelType: "kind-of-aspect",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  values: values.values.map((v) => ({
    name: v.name,
    definition: v.definition,
  })),
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
