import type { CollectionRef, PayloadOf } from "@relica/types";
import type { AspectRowFormValues } from "./aspectRows";
import { aspectRowsPayload } from "./aspectRows";
import type { Uid } from "@relica/types";

/** An occurrence the object takes part in, and how (participant first). */
export interface InvolvementRowFormValues {
  occurrence: Uid | null;
  occurrenceName: string;
  relation: Uid | null;
  relationName: string;
}

/** What the Individual Physical Object form edits (#1117). */
export interface IndividualPhysicalObjectFormValues {
  /** The object's temporary UID; its aspects and new values take the next. */
  uid: Uid;
  name: string;
  kinds: (Uid | null)[];
  kindNames: string[];
  description: string;
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  aspects: AspectRowFormValues[];
  involvements: InvolvementRowFormValues[];
  /** The individual physical objects it is a part of. */
  wholes: (Uid | null)[];
  wholeNames: string[];
  collection: CollectionRef;
}

/** "involvement as participant": how an involvement row starts. */
export const PARTICIPANT = { uid: "5644", name: "involvement as participant" };

export const emptyInvolvementRow = (): InvolvementRowFormValues => ({
  occurrence: null,
  occurrenceName: "",
  relation: PARTICIPANT.uid,
  relationName: PARTICIPANT.name,
});

export const individualPhysicalObjectInitialValues = (
  collection: CollectionRef,
): IndividualPhysicalObjectFormValues => ({
  uid: "1",
  name: "",
  kinds: [null],
  kindNames: [""],
  description: "",
  synonyms: [],
  abbreviations: [],
  codes: [],
  aspects: [],
  involvements: [],
  wholes: [],
  wholeNames: [],
  collection,
});

export const individualPhysicalObjectPayload = (
  values: IndividualPhysicalObjectFormValues,
): PayloadOf<"individual-physical-object"> => ({
  modelType: "individual-physical-object",
  uid: values.uid,
  name: values.name,
  nature: "individual",
  category: "physical-object",
  kinds: values.kinds,
  description: values.description,
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
  },
  aspects: aspectRowsPayload(values.aspects),
  involvements: values.involvements.map(({ occurrence, relation }) => ({
    occurrence,
    relation,
  })),
  wholes: values.wholes,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
