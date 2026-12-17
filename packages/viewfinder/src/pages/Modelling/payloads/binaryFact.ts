import type { Uid } from "@relica/types";
import type { CollectionRef, PayloadOf } from "@relica/types";

/**
 * What the Create Binary Fact form edits (#1124): two things, kinds or
 * individuals, a relation, and the expression the author reads it with,
 * with names for display. Clarity2 stores the fact oriented (role 1 on the
 * left), so an inverse expression swaps the sides in the preview.
 */
export interface BinaryFactFormValues {
  left: Uid | null;
  leftName: string;
  relation: Uid | null;
  relationName: string;
  /** The relation's name, a synonym (1981) or an inverse term (1986). */
  expression: string;
  right: Uid | null;
  rightName: string;
  collection: CollectionRef;
}

export const binaryFactInitialValues = (
  collection: CollectionRef,
): BinaryFactFormValues => ({
  left: null,
  leftName: "",
  relation: null,
  relationName: "",
  expression: "",
  right: null,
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
