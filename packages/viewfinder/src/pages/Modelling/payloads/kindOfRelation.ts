import { type CollectionRef, type PayloadOf, RELATION } from "@relica/types";
import type { Uid } from "@relica/types";

/** What the Define Kind of Relation form edits (#1113). */
export interface KindOfRelationFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "relation";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  /** The role the relation narrows on side 1 or 2; 0 keeps the inherited one. */
  role1: Uid | null;
  role1Name: string;
  role2: Uid | null;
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
  uid: "1",
  name: "",
  nature: "kind",
  category: "relation",
  supertypes: [RELATION], // "relation"
  supertypeNames: ["relation"],
  definitions: [""],
  role1: null,
  role1Name: "",
  role2: null,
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
