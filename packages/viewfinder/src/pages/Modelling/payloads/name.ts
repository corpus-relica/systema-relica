import type { CollectionRef, PayloadOf } from "@relica/types";
import type { Uid } from "@relica/types";

/**
 * What the Add Name form edits (#1194): the thing being named, kind or
 * individual (with its name for display), the kind of name, the name as
 * typed and, optionally, its language (0 = English).
 */
export interface NameFormValues {
  thing: Uid | null;
  thingName: string;
  relation: Uid | null;
  name: string;
  language: Uid | null;
  collection: CollectionRef;
}

/**
 * The kinds of name the form offers, with the phrase each is written with.
 * Clarity2's `NAME_RELATIONS` (`relational/name/name.writer.ts`) holds the
 * same 8 and decides; change both together.
 */
export const NAME_RELATIONS: {
  uid: Uid;
  label: string;
  phrase: string;
  example: string;
}[] = [
  {
    uid: "1981",
    label: "Synonym",
    phrase: "is a synonym of",
    example: "tea kettle, for kettle",
  },
  {
    uid: "1982",
    label: "Abbreviation",
    phrase: "is an abbreviation of",
    example: "R&D, for research and development",
  },
  {
    uid: "1983",
    label: "Code",
    phrase: "is a code for",
    example: "971, for the Afghan afghani",
  },
  {
    uid: "1984",
    label: "Noun form (a kind of occurrence)",
    phrase: "is a noun form of",
    example: "turn, for turning",
  },
  {
    uid: "1985",
    label: "Active form (a kind of occurrence)",
    phrase: "is an active form of",
    example: "acceptance testing, for acceptance test",
  },
  {
    uid: "6066",
    label: "Forward phrase (a kind of relation)",
    phrase: "is a base phrase for",
    example: "is a piece of, for assembly of a part in a whole",
  },
  {
    uid: "1986",
    label: "Inverse (a kind of relation)",
    phrase: "is an inverse phrase for",
    example: "has as part, for is a part of",
  },
  {
    uid: "5523",
    label: "Symbol",
    phrase: "is a symbol for",
    example: "kg, for kilogram",
  },
];

export const nameInitialValues = (
  collection: CollectionRef,
): NameFormValues => ({
  thing: null,
  thingName: "",
  relation: null,
  name: "",
  language: null,
  collection,
});

export const namePayload = (values: NameFormValues): PayloadOf<"name"> => ({
  modelType: "name",
  thing: values.thing,
  relation: values.relation,
  name: values.name,
  language: values.language,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});
