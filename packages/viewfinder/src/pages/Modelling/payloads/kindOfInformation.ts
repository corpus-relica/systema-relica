import { type CollectionRef, INFORMATION, type PayloadOf } from "@relica/types";
import type { DefiningAspectRow } from "./definingAspects";
import { definingAspectsPayload } from "./definingAspects";
import type { Uid } from "@relica/types";

/** What the Define Kind of Information form edits (#1116). */
export interface KindOfInformationFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "information";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  /** What every piece of it is about, by definition; `aboutNames[i]` names `about[i]`. */
  about: (Uid | null)[];
  aboutNames: string[];
  defining_aspects: DefiningAspectRow[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  collection: CollectionRef;
}

export const kindOfInformationInitialValues = (
  collection: CollectionRef,
): KindOfInformationFormValues => ({
  uid: "1",
  name: "",
  nature: "kind",
  category: "information",
  supertypes: [INFORMATION], // "information"
  supertypeNames: ["information"],
  definitions: [""],
  about: [],
  aboutNames: [],
  defining_aspects: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  collection,
});

export const kindOfInformationPayload = (
  values: KindOfInformationFormValues,
): PayloadOf<"kind-of-information"> => ({
  modelType: "kind-of-information",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  about: values.about,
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
