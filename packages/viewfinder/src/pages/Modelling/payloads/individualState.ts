import type { CollectionRef, PayloadOf } from "@relica/types";
import type { AspectRowFormValues } from "./aspectRows";
import { aspectRowsPayload } from "./aspectRows";
import type { Uid } from "@relica/types";

/**
 * What the Individual State form edits (#1120): a physical object, the kind
 * of state it is in, the state's name and description, and the aspects the
 * state has, with names for display. No time and no order: how states are
 * timed and ordered is #1191.
 */
export interface IndividualStateFormValues {
  /** The state's temporary UID; its aspects and new values take the next. */
  uid: Uid;
  name: string;
  /** The physical object in the state, e.g. demoKettle. */
  object: Uid | null;
  objectName: string;
  /** The kind of state, e.g. Hot State. */
  kind: Uid | null;
  kindName: string;
  description: string;
  /** New aspects the state has, e.g. its temperature, 100 degC. */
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

/**
 * The name `enterState` gives a state: "<object> - <state kind>", e.g.
 * "demoKettle - Hot State". Empty until both are picked.
 */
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
