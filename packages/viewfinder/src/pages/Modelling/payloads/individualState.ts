import type { CollectionRef, PayloadOf } from "@relica/types";
import type { AspectRowFormValues } from "./aspectRows";
import { aspectRowsPayload } from "./aspectRows";
import type { Uid } from "@relica/types";

export interface IndividualStateFormValues {
  uid: Uid;
  name: string;
  object: Uid | null;
  objectName: string;
  kind: Uid | null;
  kindName: string;
  description: string;
  aspects: AspectRowFormValues[];
  collection: CollectionRef;
}

export const individualStateInitialValues = (
  collection: CollectionRef,
): IndividualStateFormValues => ({
  uid: "1",
  name: "",
  object: null,
  objectName: "",
  kind: null,
  kindName: "",
  description: "",
  aspects: [],
  collection,
});

export const suggestedIndividualStateName = (
  objectName: string,
  kindName: string,
) =>
  objectName.trim() && kindName.trim()
    ? `${objectName.trim()} - ${kindName.trim()}`
    : "";

export const individualStatePayload = (
  values: IndividualStateFormValues,
): PayloadOf<"individual-state"> => ({
  modelType: "individual-state",
  uid: values.uid,
  name: values.name,
  nature: "individual",
  category: "state",
  object: values.object,
  kind: values.kind,
  description: values.description,
  aspects: aspectRowsPayload(values.aspects),
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
