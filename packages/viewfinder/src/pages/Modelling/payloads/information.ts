import type { CollectionRef, PayloadOf } from "@relica/types";
import type { Uid } from "@relica/types";

/** Something the information is about, and how (described in first). */
export interface AboutRowFormValues {
  subject: Uid | null;
  subjectName: string;
  relation: Uid | null;
  relationName: string;
}

/**
 * What the Information form edits (#1121): one piece of information, a kind
 * of information the Gellish way, with its text, what it is about and what
 * it is presented on.
 */
export interface InformationFormValues {
  /** The information's temporary UID. */
  uid: Uid;
  name: string;
  kinds: (Uid | null)[];
  kindNames: string[];
  /** Stored split, as the library does: see `fullDefinition`. */
  text: string;
  about: AboutRowFormValues[];
  /** The individual physical objects it is presented on. */
  carriers: (Uid | null)[];
  carrierNames: string[];
  collection: CollectionRef;
}

/** 5046 "is described in": how an about row starts. */
export const DESCRIBED_IN = {
  uid: "5046",
  name: "inclusion of information about an individual thing",
};

export const emptyAboutRow = (): AboutRowFormValues => ({
  subject: null,
  subjectName: "",
  relation: DESCRIBED_IN.uid,
  relationName: DESCRIBED_IN.name,
});

export const informationInitialValues = (
  collection: CollectionRef,
): InformationFormValues => ({
  uid: "1",
  name: "",
  kinds: [null],
  kindNames: [""],
  text: "",
  about: [],
  carriers: [],
  carrierNames: [],
  collection,
});

export const informationPayload = (
  values: InformationFormValues,
): PayloadOf<"piece-of-information"> => ({
  modelType: "piece-of-information",
  uid: values.uid,
  name: values.name,
  kinds: values.kinds,
  text: values.text,
  about: values.about.map(({ subject, relation }) => ({ subject, relation })),
  carriers: values.carriers,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
