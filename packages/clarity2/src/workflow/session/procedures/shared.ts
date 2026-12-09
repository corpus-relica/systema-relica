/**
 * Steps and fields the procedures share (#1164–#1168). Every procedure fills
 * a #1106 payload; the Modelling forms' writers turn it into facts, so what a
 * session writes is what the matching form writes
 * (docs/dev/modelling-expressions.md).
 */
import { markedUid } from "../payload-builder";
import type {
  CollectionRef,
  FieldSourceSpec,
  FieldSpec,
  StepSpec,
} from "@relica/types";
import { article } from "../../../domains/kind-definition";
import type { FinalizeContext } from "../../types/session-model.types";
import { Uid } from "@relica/types";

/** The quintessential roots a search starts from. */
export const ROOTS = {
  anything: "730000",
  physicalObject: "730044",
  aspect: "790229",
  role: "160170",
  relation: "2850",
  occurrence: "193671",
} as const;

/** Where facts go until the person picks a collection at commit (null: none, #31). */
export const NO_COLLECTION: CollectionRef = { uid: null, name: "" };

export const emptyMeta = () => ({ collection: { ...NO_COLLECTION } });

/** Search for kinds under a root, the root itself included. */
export const searchKinds = (uid: Uid, label: string): FieldSourceSpec => ({
  kind: "search",
  search: { type: "constraint", uid, label },
});

/**
 * "Define new" with a child procedure. `reading` is what the field states
 * about the new entity, shown in the child (see FieldSourceSpec).
 */
export const defineNew = (
  procedureId: string,
  label: string,
  reading?: string,
  readingFallback?: string,
): FieldSourceSpec => ({
  kind: "child-procedure",
  procedureId,
  label,
  ...(reading ? { reading } : {}),
  ...(readingFallback ? { readingFallback } : {}),
});

export const drafts = (...categories: string[]): FieldSourceSpec => ({
  kind: "draft",
  categories,
});

const typed: FieldSourceSpec = { kind: "context" };

/**
 * "What it is": the new kind's name, its supertype and the discriminator
 * clause of its definition (#1110 split: "that …"). One supertype: the forms
 * take more, a session keeps the common case simple.
 */
export function whatItIsStep(input: {
  id: string;
  kindLabel: string;
  root: Uid;
  rootLabel: string;
  example: string;
}): StepSpec {
  return {
    id: input.id,
    label: "What it is",
    description: `Name the new ${input.kindLabel} and place it under the kind it is a special case of. ${input.example}`,
    fields: [
      {
        id: "name",
        label: "Name",
        required: true,
        description: `What the new ${input.kindLabel} is called, singular, lower case unless a proper name.`,
        valueType: "text",
        sources: [typed],
        payloadPath: "name",
      },
      {
        id: "supertype",
        label: "Supertype",
        required: true,
        description: `The existing ${input.rootLabel} it is a special case of. Search for the most specific one that fits, and check its definition: the library has homonyms in other senses.`,
        valueType: "entity",
        sources: [searchKinds(input.root, input.rootLabel)],
        payloadPath: "supertypes.0",
      },
      {
        id: "definition",
        label: "Definition",
        required: true,
        description:
          'Finish the sentence "a <name> is a <supertype> …": what sets it apart from the supertype\'s other subtypes, starting with "that".',
        valueType: "text",
        sources: [typed],
        payloadPath: "definitions.0",
        suggestDefinition: { supertypeField: "supertype", nameField: "name" },
      },
    ],
  };
}

/** Synonyms, abbreviations and codes, plus any name forms a kind has. */
export function otherNamesStep(input: {
  id: string;
  terminal?: boolean;
  extra?: FieldSpec[];
}): StepSpec {
  const names = (
    id: string,
    label: string,
    path: string,
    description: string,
  ): FieldSpec => ({
    id,
    label,
    required: false,
    description,
    valueType: "text",
    many: true,
    sources: [typed],
    payloadPath: path,
  });
  return {
    id: input.id,
    label: "Other names",
    description:
      "Other names people use for it. Leave empty if there are none.",
    skippable: true,
    ...(input.terminal ? { terminal: true } : {}),
    fields: [
      names(
        "synonyms",
        "Synonyms",
        "alt_names.synonyms",
        "Other words for the same kind.",
      ),
      names(
        "abbreviations",
        "Abbreviations",
        "alt_names.abbrevs",
        'Short forms, e.g. "e-bike".',
      ),
      names(
        "codes",
        "Codes",
        "alt_names.codes",
        "Codes from a standard or a catalogue.",
      ),
      ...(input.extra ?? []),
    ],
  };
}

/**
 * "What sets it apart": the kind's defining aspects (#1110), each its own
 * possessed aspect of an aspect kind with a value: "every e-bike's
 * propulsion is electric". The aspect kind can be new (DNKA); the value is
 * picked among the aspect kind's values or typed as a new one.
 */
export function definingAspectsStep(id: string, terminal = false): StepSpec {
  return {
    id,
    label: "What sets it apart",
    description:
      "The aspects every one of these has by definition, with their value: every e-bike's propulsion is electric. The suggestions are the aspects the supertype tells its subtypes apart by.",
    skippable: true,
    ...(terminal ? { terminal: true } : {}),
    fields: [
      {
        id: "defining-aspects",
        label: "Defining aspects",
        required: false,
        payloadPath: "defining_aspects",
        sources: [],
        columns: [
          {
            id: "aspect",
            label: "Aspect",
            required: true,
            description: "The kind of aspect, e.g. propulsion, colour.",
            valueType: "entity",
            payloadPath: "aspect",
            sources: [
              {
                kind: "suggestions",
                query: "discriminating-aspects-of-supertypes",
              },
              searchKinds(ROOTS.aspect, "kinds of aspect"),
              drafts("aspect"),
              defineNew(
                "DNKA",
                "Define a new kind of aspect",
                "{parent} has by definition as possible intrinsic aspect a {new} of a {parent}, with the value picked in its row",
              ),
            ],
          },
          {
            id: "value",
            label: "Value",
            required: true,
            description:
              "One of the aspect's values (e.g. electric), or type the name of a new one.",
            valueType: "entity",
            payloadPath: "value",
            sources: [
              {
                kind: "search",
                search: {
                  type: "values-of",
                  fromColumn: "aspect",
                  label: "values of the aspect",
                },
              },
              typed,
            ],
          },
          {
            id: "value-definition",
            label: "New value's definition",
            required: false,
            description:
              'Only for a new value: finish "<value> is a <aspect> …", starting with "that".',
            valueType: "text",
            payloadPath: "valueDefinition",
            sources: [typed],
          },
          {
            id: "name",
            label: "Name",
            required: false,
            description:
              'The name of the kind\'s own aspect; empty for the usual "propulsion of an e-bike".',
            valueType: "text",
            payloadPath: "name",
            sources: [typed],
          },
        ],
      },
    ],
  };
}

/**
 * The defining aspects as the payload has them (#1110): a typed value is a
 * new value (`newValue`), and an empty name is the suggested one ("colour of
 * a red car"), as on the forms. A picked aspect or value comes as a marker
 * (`{pick}` or `{draft}`), typed text as a string (#31: on text UIDs the
 * two can't be told apart by `typeof`).
 */
export function finalizeDefiningAspects(
  rows: any[],
  context: FinalizeContext,
): any[] {
  return (rows ?? []).map((row) => {
    const typedValue = typeof row.value === "string" ? row.value.trim() : "";
    const aspectName = context.nameOf(markedUid(row.aspect));
    const kindName = context.subjectName;
    const suggested =
      aspectName && kindName
        ? `${aspectName} of ${article(kindName)} ${kindName}`
        : "";
    return {
      name: (typeof row.name === "string" && row.name.trim()) || suggested,
      aspect: markedUid(row.aspect) ? row.aspect : null,
      value: !typedValue && markedUid(row.value) ? row.value : null,
      newValue: typedValue
        ? {
            name: typedValue,
            definition:
              typeof row.valueDefinition === "string"
                ? row.valueDefinition.trim()
                : "",
          }
        : null,
    };
  });
}

/** A list field of entities picked with a search, drafts or a new one. */
export function entityList(input: {
  id: string;
  label: string;
  description: string;
  payloadPath: string;
  sources: FieldSourceSpec[];
}): FieldSpec {
  return {
    id: input.id,
    label: input.label,
    required: false,
    description: input.description,
    valueType: "entity",
    many: true,
    sources: input.sources,
    payloadPath: input.payloadPath,
  };
}
