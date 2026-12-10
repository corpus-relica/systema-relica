/**
 * DNKPO — Define New Kind of Physical Object (#1164).
 *
 * Fills the Kind of Physical Object payload (#1110), so a session writes what
 * the Kind of Physical Object form writes. Intent review (2026-09-30): see
 * the comment on #1164.
 */
import type { ProcedureDefinition } from "../../types/session-model.types";
import {
  ROOTS,
  defineNew,
  definingAspectsStep,
  drafts,
  emptyMeta,
  entityList,
  finalizeDefiningAspects,
  otherNamesStep,
  searchKinds,
  whatItIsStep,
} from "./shared";

export const DNKPO_PROCEDURE_ID = "DNKPO";

export const DNKPO: ProcedureDefinition = {
  id: DNKPO_PROCEDURE_ID,
  label: "Define Kind of Physical Object",
  description:
    "A new kind of physical object: what it is a special case of, what sets it apart, its parts, what it is for and the roles it plays.",
  category: "physical-object",
  payloadType: "kind-of-physical-object",
  rootable: true,
  steps: [
    whatItIsStep({
      id: "dnkpo-what",
      kindLabel: "kind of physical object",
      root: ROOTS.physicalObject,
      rootLabel: "kinds of physical object",
      example:
        "An e-bike is a bicycle that has an electric motor to assist pedalling.",
    }),
    otherNamesStep({ id: "dnkpo-names" }),
    definingAspectsStep("dnkpo-aspects"),
    {
      id: "dnkpo-parts",
      label: "Its parts",
      description:
        "The parts every one of these has by definition, with how many if it matters. A part that has no kind yet can be defined here.",
      skippable: true,
      fields: [
        {
          id: "defining-components",
          label: "Parts",
          required: false,
          payloadPath: "defining_components",
          sources: [],
          columns: [
            {
              id: "part",
              label: "Part",
              required: true,
              description: "The kind of part, e.g. battery.",
              valueType: "entity",
              payloadPath: "part",
              sources: [
                searchKinds(ROOTS.physicalObject, "kinds of physical object"),
                drafts("physical-object"),
                defineNew(
                  "DNKPO",
                  "Define a new kind of physical object",
                  "{new} is by definition a possible part of a {parent}",
                ),
              ],
            },
            {
              id: "per-whole",
              label: "How many per whole",
              required: false,
              description:
                'How many of these parts one whole has: min and max ("n" for no maximum).',
              valueType: "cardinality",
              payloadPath: "perWhole",
              sources: [{ kind: "context" }],
            },
            {
              id: "per-part",
              label: "Wholes per part",
              required: false,
              description:
                "How many wholes one part belongs to at the same time.",
              valueType: "cardinality",
              payloadPath: "perPart",
              sources: [{ kind: "context" }],
            },
          ],
        },
      ],
    },
    {
      id: "dnkpo-functions",
      label: "What it is for",
      description:
        "The kinds of occurrence it is by definition intended for, e.g. transport.",
      skippable: true,
      fields: [
        entityList({
          id: "intended-functions",
          label: "Intended functions",
          description:
            "Kinds of occurrence (activities, processes) it is made for.",
          payloadPath: "intended_functions",
          sources: [
            searchKinds(ROOTS.occurrence, "kinds of occurrence"),
            drafts("occurrence"),
            defineNew(
              "DNKO",
              "Define a new kind of occurrence",
              "{parent} is by definition intended to be suitable for a {new}",
            ),
          ],
        }),
      ],
    },
    {
      id: "dnkpo-roles",
      label: "Roles it plays",
      description:
        "The roles every one of these can play by definition, e.g. vehicle in a transport.",
      skippable: true,
      terminal: true,
      fields: [
        entityList({
          id: "defining-roles",
          label: "Roles",
          description: "Kinds of role.",
          payloadPath: "defining_roles",
          sources: [
            { kind: "suggestions", query: "roles-of-supertypes" },
            searchKinds(ROOTS.role, "kinds of role"),
            drafts("role"),
            defineNew(
              "DNKR",
              "Define a new kind of role",
              "{parent} can by definition possibly play a role as a {new}",
            ),
          ],
        }),
      ],
    },
  ],
  emptyPayload: () => ({
    modelType: "kind-of-physical-object",
    uid: null,
    name: "",
    nature: "kind",
    category: "physical-object",
    definitions: [],
    supertypes: [],
    defining_aspects: [],
    defining_components: [],
    intended_functions: [],
    defining_roles: [],
    alt_names: { synonyms: [], abbrevs: [], codes: [] },
    meta: emptyMeta(),
  }),
  finalizePayload: (payload, context) => ({
    ...payload,
    defining_aspects: finalizeDefiningAspects(
      payload.defining_aspects,
      context,
    ),
    defining_components: (payload.defining_components ?? []).map(
      (row: any) => ({
        part: row.part ?? null,
        perWhole: row.perWhole ?? null,
        perPart: row.perPart ?? null,
      }),
    ),
  }),
};
