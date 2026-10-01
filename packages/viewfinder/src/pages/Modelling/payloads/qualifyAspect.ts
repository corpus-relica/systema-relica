import type { CollectionRef, NewValue, PayloadOf } from "@relica/types";

/** What the Qualify Aspect form's "Add values" part edits (#1122). */
export interface QualifyAspectFormValues {
  /** The first new value's temporary UID; the others follow. */
  uid: number;
  /** The aspect kind whose values are added. */
  aspect: number;
  aspectName: string;
  /** New values, each with an optional definition clause. */
  values: NewValue[];
  collection: CollectionRef;
}

export const qualifyAspectInitialValues = (
  collection: CollectionRef
): QualifyAspectFormValues => ({
  uid: 1,
  aspect: 0,
  aspectName: "",
  values: [{ name: "", definition: "" }],
  collection,
});

export const qualifyAspectPayload = (
  values: QualifyAspectFormValues
): PayloadOf<"qualify-aspect"> => ({
  modelType: "qualify-aspect",
  uid: values.uid,
  aspect: values.aspect,
  values: values.values.map((v) => ({
    name: v.name,
    definition: v.definition,
  })),
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
