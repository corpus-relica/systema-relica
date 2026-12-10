/**
 * DNKR — Define New Kind of Role (#1166).
 *
 * Fills the Kind of Role payload (#1112): the player is written player first
 * (`player kind > 5343 > role kind`), with the phrase Archivist accepts,
 * because the Kind of Role writer writes it. Intent review: see the comment
 * on #1166.
 */
import type { ProcedureDefinition } from "../../types/session-model.types";
import {
  ROOTS,
  defineNew,
  drafts,
  emptyMeta,
  otherNamesStep,
  searchKinds,
  whatItIsStep,
} from "./shared";

export const DNKR_PROCEDURE_ID = "DNKR";

export const DNKR: ProcedureDefinition = {
  id: DNKR_PROCEDURE_ID,
  label: "Define Kind of Role",
  description:
    "A new kind of role: what plays it, and which relations require it on which side.",
  category: "role",
  payloadType: "kind-of-role",
  rootable: true,
  steps: [
    whatItIsStep({
      id: "dnkr-what",
      kindLabel: "kind of role",
      root: ROOTS.role,
      rootLabel: "kinds of role",
      example: "A rider is a user that …",
    }),
    {
      id: "dnkr-player",
      label: "Who plays it",
      description:
        'The kind that plays this role by definition (a rider is a person). For a role of an aspect, such as "pipe diameter", also the kind whose aspect it is.',
      skippable: true,
      fields: [
        {
          id: "player",
          label: "Player",
          required: false,
          description: "The kind that by definition plays the role.",
          valueType: "entity",
          payloadPath: "player",
          sources: [
            searchKinds(ROOTS.anything, "kinds"),
            drafts("physical-object", "occurrence", "aspect"),
            defineNew(
              "DNKPO",
              "Define a new kind of physical object",
              "{new} can by definition possibly play a role as a {parent}",
            ),
          ],
        },
        {
          id: "possessor",
          label: "Possessor",
          required: false,
          description:
            "Only for a role of an aspect: the kind it is an aspect of (pipe, for pipe diameter).",
          valueType: "entity",
          payloadPath: "possessor",
          sources: [
            searchKinds(ROOTS.anything, "kinds"),
            drafts("physical-object", "occurrence"),
          ],
        },
      ],
    },
    {
      id: "dnkr-relations",
      label: "Relations that require it",
      description:
        'Relations with this role on their first or second side, e.g. "is ridden by" requires a rider on its second side.',
      skippable: true,
      fields: [
        {
          id: "requiring-relations",
          label: "Relations",
          required: false,
          payloadPath: "requiring_relations",
          sources: [],
          columns: [
            {
              id: "relation",
              label: "Relation",
              required: true,
              valueType: "entity",
              payloadPath: "relation",
              sources: [
                searchKinds(ROOTS.relation, "kinds of relation"),
                drafts("relation"),
              ],
            },
            {
              id: "position",
              label: "Side",
              required: true,
              valueType: "text",
              payloadPath: "position",
              sources: [{ kind: "context" }],
              options: [
                { value: "role-1", label: "first side (role-1)" },
                { value: "role-2", label: "second side (role-2)" },
              ],
            },
          ],
        },
      ],
    },
    otherNamesStep({ id: "dnkr-names", terminal: true }),
  ],
  emptyPayload: () => ({
    modelType: "kind-of-role",
    uid: null,
    name: "",
    nature: "kind",
    category: "role",
    definitions: [],
    supertypes: [],
    player: null,
    possessor: null,
    requiring_relations: [],
    alt_names: { synonyms: [], abbrevs: [], codes: [] },
    meta: emptyMeta(),
  }),
  finalizePayload: (payload) => ({
    ...payload,
    requiring_relations: (payload.requiring_relations ?? []).map(
      (row: any) => ({
        relation: row.relation ?? null,
        position: row.position === "role-1" ? "role-1" : "role-2",
      }),
    ),
  }),
};
