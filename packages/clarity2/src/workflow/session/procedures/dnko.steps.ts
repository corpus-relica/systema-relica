/**
 * DNKO — Define New Kind of Occurrence (#1168).
 *
 * Fills the Kind of Occurrence payload (#1114): what it involves by
 * definition (occurrence first, one of the offered "by definition involved
 * as" relations), what sets it apart, and its name forms. Intent review: see
 * the comment on #1168.
 */
import { DEFINING_INVOLVEMENTS } from "@relica/types";
import type { ProcedureDefinition } from "../../types/session-model.types";
import {
  ROOTS,
  defineNew,
  definingAspectsStep,
  drafts,
  emptyMeta,
  finalizeDefiningAspects,
  otherNamesStep,
  searchKinds,
  whatItIsStep,
} from "./shared";

export const DNKO_PROCEDURE_ID = "DNKO";

const nameForms = (
  id: string,
  label: string,
  path: string,
  description: string,
) => ({
  id,
  label,
  required: false,
  description,
  valueType: "text" as const,
  many: true,
  payloadPath: path,
  sources: [{ kind: "context" as const }],
});

export const DNKO: ProcedureDefinition = {
  id: DNKO_PROCEDURE_ID,
  label: "Define Kind of Occurrence",
  description:
    "A new kind of occurrence (an activity, process or event): what it involves and what sets it apart.",
  category: "occurrence",
  payloadType: "kind-of-occurrence",
  rootable: true,
  steps: [
    whatItIsStep({
      id: "dnko-what",
      kindLabel: "kind of occurrence",
      root: ROOTS.occurrence,
      rootLabel: "kinds of occurrence",
      example: "E-bike charging is a battery charging that …",
    }),
    {
      id: "dnko-involvements",
      label: "What it involves",
      description:
        "What every occurrence of this kind involves, and how: e-bike charging is by definition concerning an e-bike battery.",
      skippable: true,
      fields: [
        {
          id: "defining-involvements",
          label: "Involvements",
          required: false,
          payloadPath: "defining_involvements",
          sources: [],
          columns: [
            {
              id: "relation",
              label: "Involved as",
              required: true,
              valueType: "entity",
              payloadPath: "relation",
              sources: [{ kind: "context" }],
              options: DEFINING_INVOLVEMENTS.map((i) => ({
                value: { uid: i.relation, name: i.phrase, isDraft: false },
                label: i.involvedAs,
              })),
            },
            {
              id: "kind",
              label: "Kind",
              required: true,
              valueType: "entity",
              payloadPath: "kind",
              sources: [
                searchKinds(ROOTS.anything, "kinds"),
                drafts("physical-object", "role", "aspect", "occurrence"),
                defineNew(
                  "DNKPO",
                  "Define a new kind of physical object",
                  "{parent} {row.relation} {new}",
                  "{parent} by definition involves a {new}, in the way picked in its row",
                ),
              ],
            },
          ],
        },
      ],
    },
    definingAspectsStep("dnko-aspects"),
    otherNamesStep({
      id: "dnko-names",
      terminal: true,
      extra: [
        nameForms(
          "noun-forms",
          "Noun forms",
          "alt_names.noun_forms",
          'e.g. "turn" for "turning".',
        ),
        nameForms(
          "active-forms",
          "Active forms",
          "alt_names.active_forms",
          'e.g. "acceptance testing" for "acceptance test".',
        ),
      ],
    }),
  ],
  emptyPayload: () => ({
    modelType: "kind-of-occurrence",
    uid: null,
    name: "",
    nature: "kind",
    category: "occurrence",
    definitions: [],
    supertypes: [],
    defining_aspects: [],
    defining_involvements: [],
    alt_names: {
      synonyms: [],
      abbrevs: [],
      codes: [],
      noun_forms: [],
      active_forms: [],
    },
    meta: emptyMeta(),
  }),
  finalizePayload: (payload, context) => ({
    ...payload,
    defining_aspects: finalizeDefiningAspects(
      payload.defining_aspects,
      context,
    ),
    defining_involvements: (payload.defining_involvements ?? []).map(
      (row: any) => ({
        relation: row.relation ?? null,
        kind: row.kind ?? null,
      }),
    ),
  }),
};
