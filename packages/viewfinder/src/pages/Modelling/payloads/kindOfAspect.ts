import type { CollectionRef, PayloadOf } from "@relica/types";

/** What the Define Kind of Aspect form edits. */
export interface KindOfAspectFormValues {
  uid: number;
  name: string;
  nature: "kind";
  category: "aspect";
  type: "standard" | "qualitative";
  definitions: string[];
  supertypes: number[];
  supertypeNames: string[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  inverses: string[];
  collection: CollectionRef;
}

export const kindOfAspectInitialValues = (
  collection: CollectionRef
): KindOfAspectFormValues => ({
  uid: 1,
  name: "",
  nature: "kind",
  category: "aspect",
  type: "standard",
  definitions: [""],
  supertypes: [790229], // "aspect"
  supertypeNames: ["aspect"],
  synonyms: [],
  abbreviations: [],
  codes: [],
  inverses: [],
  collection,
});

export const kindOfAspectPayload = (
  values: KindOfAspectFormValues
): PayloadOf<"kind-of-aspect"> => ({
  modelType: "kind-of-aspect",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  type: values.type,
  definitions: values.definitions,
  supertypes: values.supertypes,
  supertypeNames: values.supertypeNames,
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
