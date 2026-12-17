/**
 * DNKRel — Define New Kind of Relation (#1167).
 *
 * Fills the Kind of Relation payload (#1113): the roles it narrows on each
 * side and how a fact with it reads (forward and inverse phrases, its only
 * alternative names). Binary relations only. Intent review: see the comment
 * on #1167.
 */
import type { ProcedureDefinition } from "../../types/session-model.types";
import {
  ROOTS,
  defineNew,
  drafts,
  emptyMeta,
  searchKinds,
  whatItIsStep,
} from "./shared";

export const DNKREL_PROCEDURE_ID = "DNKRel";

const role = (id: string, label: string, path: string, side: string) => ({
  id,
  label,
  required: false,
  description: `The role on its ${side} side, if narrower than the one it inherits; empty keeps the inherited one.`,
  valueType: "entity" as const,
  payloadPath: path,
  sources: [
    searchKinds(ROOTS.role, "kinds of role"),
    drafts("role"),
    defineNew(
      "DNKR",
      "Define a new kind of role",
      `{new} is the role every {parent} requires on its ${side} side`,
    ),
  ],
});

const phrases = (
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

export const DNKREL: ProcedureDefinition = {
  id: DNKREL_PROCEDURE_ID,
  label: "Define Kind of Relation",
  description:
    "A new kind of binary relation: the roles on its two sides and how a fact with it reads.",
  category: "relation",
  payloadType: "kind-of-relation",
  rootable: true,
  steps: [
    whatItIsStep({
      id: "dnkrel-what",
      kindLabel: "kind of relation",
      root: ROOTS.relation,
      rootLabel: "kinds of relation",
      example: "Riding is an involvement that …",
    }),
    {
      id: "dnkrel-roles",
      label: "Its two sides",
      description:
        "The roles it requires on each side. Most new relations narrow at least one of the roles their supertype requires.",
      skippable: true,
      fields: [
        role("role-1", "First side (role-1)", "role1", "first"),
        role("role-2", "Second side (role-2)", "role2", "second"),
      ],
    },
    {
      id: "dnkrel-phrases",
      label: "How it reads",
      description:
        'How a fact with it reads, first side first ("a rider rides a bicycle") and the other way round ("a bicycle is ridden by a rider").',
      skippable: true,
      terminal: true,
      fields: [
        phrases(
          "forward",
          "Reads as",
          "phrases.forward",
          'Phrases read from the first side, e.g. "rides".',
        ),
        phrases(
          "inverse",
          "Reads backwards as",
          "phrases.inverse",
          'Phrases read from the second side, e.g. "is ridden by".',
        ),
      ],
    },
  ],
  emptyPayload: () => ({
    modelType: "kind-of-relation",
    uid: null,
    name: "",
    nature: "kind",
    category: "relation",
    definitions: [],
    supertypes: [],
    role1: null,
    role2: null,
    phrases: { forward: [], inverse: [] },
    meta: emptyMeta(),
  }),
};
