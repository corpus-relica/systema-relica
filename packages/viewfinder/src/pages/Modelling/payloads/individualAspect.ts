import type {
  AspectValue,
  CollectionRef,
  NewValue,
  PayloadOf,
} from "@relica/types";

/**
 * An aspect's value as the form edits it (#1118): which kind of value, and
 * the fields of each kind kept while switching, with names for display.
 * Individual Physical Object's aspects (#1117) will edit it too.
 */
export interface AspectValueFormValues {
  mode: AspectValue["mode"];
  /** An existing value of the aspect kind… */
  quality: number;
  qualityName: string;
  /** … or a new one the form adds. */
  newQuality: NewValue | null;
  /** The number as typed. */
  number: string;
  unit: number;
  unitName: string;
}

export interface IndividualAspectFormValues {
  /** The aspect's temporary UID; a new quality or number takes the next. */
  uid: number;
  name: string;
  /** The aspect kind, e.g. mass. */
  kind: number;
  kindName: string;
  /** The individual that has the aspect. */
  possessor: number;
  possessorName: string;
  value: AspectValueFormValues;
  collection: CollectionRef;
}

export const emptyAspectValue = (): AspectValueFormValues => ({
  mode: "quality",
  quality: 0,
  qualityName: "",
  newQuality: null,
  number: "",
  unit: 0,
  unitName: "",
});

export const individualAspectInitialValues = (
  collection: CollectionRef,
): IndividualAspectFormValues => ({
  uid: 1,
  name: "",
  kind: 0,
  kindName: "",
  possessor: 0,
  possessorName: "",
  value: emptyAspectValue(),
  collection,
});

/**
 * The name the methods give an aspect: "<owner>-<kind>", e.g. "Marc's
 * phone-mass". Empty until both are picked.
 */
export const suggestedIndividualAspectName = (
  possessorName: string,
  kindName: string,
) =>
  possessorName.trim() && kindName.trim()
    ? `${possessorName.trim()}-${kindName.trim()}`
    : "";

/** Only the chosen kind of value is sent, by UID; names are display only. */
export const aspectValuePayload = (
  value: AspectValueFormValues,
): AspectValue => {
  switch (value.mode) {
    case "none":
      return { mode: "none" };
    case "number":
      return { mode: "number", number: value.number, unit: value.unit };
    case "quality":
      return value.newQuality
        ? {
            mode: "quality",
            quality: 0,
            newQuality: {
              name: value.newQuality.name,
              definition: value.newQuality.definition,
            },
          }
        : { mode: "quality", quality: value.quality, newQuality: null };
  }
};

export const individualAspectPayload = (
  values: IndividualAspectFormValues,
): PayloadOf<"individual-aspect"> => ({
  modelType: "individual-aspect",
  uid: values.uid,
  name: values.name,
  nature: "individual",
  category: "aspect",
  kind: values.kind,
  possessor: values.possessor,
  value: aspectValuePayload(values.value),
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
