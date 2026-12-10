import type { CollectionRef, NewValue, PayloadOf } from "@relica/types";
import type { Uid } from "@relica/types";

/**
 * What a Qualify form's "Add values" part edits: Qualify Aspect (#1122) and
 * Qualify Information (#1123) share the form, so they share these values.
 */
export interface QualifyFormValues {
  /** The first new value's temporary UID; the others follow. */
  uid: Uid;
  /** The kind whose values are added. */
  kind: Uid | null;
  kindName: string;
  /** New values, each with an optional definition clause. */
  values: NewValue[];
  collection: CollectionRef;
}

export const qualifyInitialValues = (
  collection: CollectionRef,
): QualifyFormValues => ({
  uid: "1",
  kind: null,
  kindName: "",
  values: [{ name: "", definition: "" }],
  collection,
});

const newValues = (values: QualifyFormValues) => ({
  uid: values.uid,
  values: values.values.map((v) => ({
    name: v.name,
    definition: v.definition,
  })),
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});

export const qualifyAspectPayload = (
  values: QualifyFormValues,
): PayloadOf<"qualify-aspect"> => ({
  modelType: "qualify-aspect",
  aspect: values.kind,
  ...newValues(values),
});

export const qualifyInformationPayload = (
  values: QualifyFormValues,
): PayloadOf<"qualify-information"> => ({
  modelType: "qualify-information",
  information: values.kind,
  ...newValues(values),
});

/**
 * What the value list shows under a value's name: its definition clause
 * ("for the testing of widget pumps"), or else its full definition, unless
 * that is only the bare "is a <kind>", as on most library standards.
 */
export const valueDefinition = (
  value: {
    partial_definition?: string | null;
    full_definition?: string | null;
  },
  kindName: string,
): string => {
  const clause = (value.partial_definition ?? "").trim();
  if (clause) return clause;
  const full = (value.full_definition ?? "").trim();
  const kind = kindName.trim().toLowerCase();
  const bare = [`is a ${kind}`, `is an ${kind}`];
  return bare.includes(full.toLowerCase()) ? "" : full;
};
