import { type CollectionRef, OCCURRENCE, type PayloadOf } from "@relica/types";
import type { DefiningAspectRow } from "./definingAspects";
import { definingAspectsPayload } from "./definingAspects";
import type { Uid } from "@relica/types";

/**
 * A defining involvement as the form edits it (#1114): how every occurrence
 * of the kind is involved with `kind` (one of DEFINING_INVOLVEMENTS, by
 * relation UID), with the kind's name for display.
 */
export interface DefiningInvolvementRow {
  relation: Uid | null;
  kind: Uid | null;
  kindName: string;
}

/** What the Define Kind of Occurrence form edits (#1114). */
export interface KindOfOccurrenceFormValues {
  uid: Uid;
  name: string;
  nature: "kind";
  category: "occurrence";
  /** `definitions[i]` is the "that …" clause under `supertypes[i]`. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  defining_aspects: DefiningAspectRow[];
  defining_involvements: DefiningInvolvementRow[];
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  /** "turn" for "turning" (1984). */
  noun_forms: string[];
  /** "acceptance testing" for "acceptance test" (1985). */
  active_forms: string[];
  collection: CollectionRef;
}

export const kindOfOccurrenceInitialValues = (
  collection: CollectionRef,
): KindOfOccurrenceFormValues => ({
  uid: "1",
  name: "",
  nature: "kind",
  category: "occurrence",
  supertypes: [OCCURRENCE], // "occurrence"
  supertypeNames: ["occurrence"],
  definitions: [""],
  defining_aspects: [],
  defining_involvements: [],
  synonyms: [],
  abbreviations: [],
  codes: [],
  noun_forms: [],
  active_forms: [],
  collection,
});

export const kindOfOccurrencePayload = (
  values: KindOfOccurrenceFormValues,
): PayloadOf<"kind-of-occurrence"> => ({
  modelType: "kind-of-occurrence",
  uid: values.uid,
  name: values.name,
  nature: values.nature,
  category: values.category,
  definitions: values.definitions,
  supertypes: values.supertypes,
  defining_aspects: definingAspectsPayload(
    values.defining_aspects,
    values.name,
  ),
  defining_involvements: values.defining_involvements.map((row) => ({
    relation: row.relation,
    kind: row.kind,
  })),
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
    noun_forms: values.noun_forms,
    active_forms: values.active_forms,
  },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
