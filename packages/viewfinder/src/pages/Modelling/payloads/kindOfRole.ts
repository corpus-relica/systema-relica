import { type CollectionRef, type PayloadOf, ROLE } from "@relica/types";
import type { Uid } from "@relica/types";

export type RequiredSide = "role-1" | "role-2";

/** What the Define Kind of Role form edits (#1112). */
export interface KindOfRoleFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "role";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  /** The kind that by definition plays the role; 0 is none. */
  player: Uid | null;
  playerName: string;
  /** For a role of an aspect ("pipe diameter"), what it's an aspect of. */
  possessor: Uid | null;
  possessorName: string;
  /** Relations that require the role, each on one side. */
  requiring_relations: { relation: Uid | null; position: RequiredSide }[];
  requiringRelationNames: string[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  collection: CollectionRef;
}

export const kindOfRoleInitialValues = (
  collection: CollectionRef,
): KindOfRoleFormValues => ({
  uid: "1",
  name: "",
  nature: "kind",
  category: "role",
  supertypes: [ROLE], // "role"
  supertypeNames: ["role"],
  definitions: [""],
  player: null,
  playerName: "",
  possessor: null,
  possessorName: "",
  requiring_relations: [],
  requiringRelationNames: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  collection,
});

export const kindOfRolePayload = (
  values: KindOfRoleFormValues,
): PayloadOf<"kind-of-role"> => ({
  modelType: "kind-of-role",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  player: values.player,
  possessor: values.possessor,
  requiring_relations: values.requiring_relations.map((r) => ({
    relation: r.relation,
    position: r.position,
  })),
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
