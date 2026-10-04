import type { CollectionRef, PayloadOf } from "@relica/types";

/**
 * What the Create Binary Fact form edits (#1124): two things, kinds or
 * individuals, a relation, and the expression the author reads it with,
 * with names for display. Clarity2 stores the fact oriented (role 1 on the
 * left), so an inverse expression swaps the sides in the preview.
 */
export interface BinaryFactFormValues {
  left: number;
  leftName: string;
  relation: number;
  relationName: string;
  /** The relation's name, a synonym (1981) or an inverse term (1986). */
  expression: string;
  right: number;
  rightName: string;
  collection: CollectionRef;
}

export const binaryFactInitialValues = (
  collection: CollectionRef,
): BinaryFactFormValues => ({
  left: 0,
  leftName: "",
  relation: 0,
  relationName: "",
  expression: "",
  right: 0,
  rightName: "",
  collection,
});

export const binaryFactPayload = (
  values: BinaryFactFormValues,
): PayloadOf<"binary-fact"> => ({
  modelType: "binary-fact",
  left: values.left,
  relation: values.relation,
  expression: values.expression,
  right: values.right,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
