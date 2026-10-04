import type { CollectionRef, PayloadOf } from "@relica/types";

/** What the Define Kind of Relation form edits (#1113). */
export interface KindOfRelationFormValues {
  uid: number;
  name: string;
  nature: "kind";
  category: "relation";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: number[];
  supertypeNames: string[];
  definitions: string[];
  /** The role the relation narrows on side 1 or 2; 0 keeps the inherited one. */
  role1: number;
  role1Name: string;
  role2: number;
  role2Name: string;
  /**
   * How a fact with the relation reads: "has as inspector" (1981). These are
   * its alternative names: a synonym is a forward phrase.
   */
  forwardPhrases: string[];
  /** And read backwards: "is inspector in" (1986). */
  inversePhrases: string[];
  collection: CollectionRef;
}

export const kindOfRelationInitialValues = (
  collection: CollectionRef,
): KindOfRelationFormValues => ({
  uid: 1,
  name: "",
  nature: "kind",
  category: "relation",
  supertypes: [2850], // "relation"
  supertypeNames: ["relation"],
  definitions: [""],
  role1: 0,
  role1Name: "",
  role2: 0,
  role2Name: "",
  forwardPhrases: [],
  inversePhrases: [],
  collection,
});

export const kindOfRelationPayload = (
  values: KindOfRelationFormValues,
): PayloadOf<"kind-of-relation"> => ({
  modelType: "kind-of-relation",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  role1: values.role1,
  role2: values.role2,
  phrases: {
    forward: values.forwardPhrases,
    inverse: values.inversePhrases,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
