import type { CollectionRef, PayloadOf } from "@relica/types";
import type { AspectValueFormValues } from "./individualAspect";
import {
  aspectValuePayload,
  emptyAspectValue,
  suggestedIndividualAspectName,
} from "./individualAspect";

/**
 * An aspect the object gets (#1117): a new aspect individual, as Individual
 * Aspect makes one, owned by the object. Its name is suggested
 * "<object>-<kind>" until edited.
 */
export interface AspectRowFormValues {
  name: string;
  kind: number;
  kindName: string;
  value: AspectValueFormValues;
}

/** An occurrence the object takes part in, and how (participant first). */
export interface InvolvementRowFormValues {
  occurrence: number;
  occurrenceName: string;
  relation: number;
  relationName: string;
}

/** What the Individual Physical Object form edits (#1117). */
export interface IndividualPhysicalObjectFormValues {
  /** The object's temporary UID; its aspects and new values take the next. */
  uid: number;
  name: string;
  kinds: number[];
  kindNames: string[];
  description: string;
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  aspects: AspectRowFormValues[];
  involvements: InvolvementRowFormValues[];
  /** The individual physical objects it is a part of. */
  wholes: number[];
  wholeNames: string[];
  collection: CollectionRef;
}

/** "involvement as participant": how an involvement row starts. */
export const PARTICIPANT = { uid: 5644, name: "involvement as participant" };

export const emptyAspectRow = (): AspectRowFormValues => ({
  name: "",
  kind: 0,
  kindName: "",
  value: emptyAspectValue(),
});

export const emptyInvolvementRow = (): InvolvementRowFormValues => ({
  occurrence: 0,
  occurrenceName: "",
  relation: PARTICIPANT.uid,
  relationName: PARTICIPANT.name,
});

export const individualPhysicalObjectInitialValues = (
  collection: CollectionRef
): IndividualPhysicalObjectFormValues => ({
  uid: 1,
  name: "",
  kinds: [0],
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

/**
 * The aspect rows after the object is renamed: a row whose name is still
 * the suggested one follows the new name; an edited name stays.
 */
export const renamedAspectRows = (
  rows: AspectRowFormValues[],
  before: string,
  after: string
): AspectRowFormValues[] =>
  rows.map((row) =>
    !row.name.trim() ||
    row.name === suggestedIndividualAspectName(before, row.kindName)
      ? { ...row, name: suggestedIndividualAspectName(after, row.kindName) }
      : row
  );

/**
 * An aspect row with a new kind: the name follows unless edited, and the
 * quality, which belonged to the old kind, is dropped (the mode stays).
 */
export const rekindedAspectRow = (
  row: AspectRowFormValues,
  objectName: string,
  kind: { uid: number; name: string }
): AspectRowFormValues => ({
  name:
    !row.name.trim() ||
    row.name === suggestedIndividualAspectName(objectName, row.kindName)
      ? suggestedIndividualAspectName(objectName, kind.name)
      : row.name,
  kind: kind.uid,
  kindName: kind.name,
  value:
    kind.uid === row.kind
      ? row.value
      : { ...emptyAspectValue(), mode: row.value.mode },
});

export const individualPhysicalObjectPayload = (
  values: IndividualPhysicalObjectFormValues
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
  aspects: values.aspects.map((row) => ({
    name: row.name,
    kind: row.kind,
    value: aspectValuePayload(row.value),
  })),
  involvements: values.involvements.map(({ occurrence, relation }) => ({
    occurrence,
    relation,
  })),
  wholes: values.wholes,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
