/**
 * DNKA — Define New Kind of Aspect (#1165).
 *
 * Replaces DNQualAsp, DNConcAsp and EstDiscAsp: one child procedure on the
 * Kind of Aspect payload (#1111), whose values are its qualifications. A
 * supertype's discriminating aspect (5652) is no longer a step of its own:
 * the defining-aspect code writes it, once, when a kind names an aspect that
 * sets it apart. Intent review: see the comment on #1165.
 */
import type { ProcedureDefinition } from "../../types/session-model.types";
import { ROOTS, emptyMeta, otherNamesStep, whatItIsStep } from "./shared";

export const DNKA_PROCEDURE_ID = "DNKA";

export const DNKA: ProcedureDefinition = {
  id: DNKA_PROCEDURE_ID,
  label: "Define Kind of Aspect",
  description:
    "A new kind of aspect (a property such as propulsion or colour), with the values it can have.",
  category: "aspect",
  payloadType: "kind-of-aspect",
  rootable: true,
  steps: [
    whatItIsStep({
      id: "dnka-what",
      kindLabel: "kind of aspect",
      root: ROOTS.aspect,
      rootLabel: "kinds of aspect",
      example: "Propulsion is a physical property that …",
    }),
    {
      id: "dnka-values",
      label: "Its values",
      description:
        "The values it can have, e.g. electric and pedal for propulsion. Leave empty to add them later.",
      skippable: true,
      fields: [
        {
          id: "values",
          label: "Values",
          required: false,
          payloadPath: "values",
          sources: [],
          columns: [
            {
              id: "name",
              label: "Value",
              required: true,
              valueType: "text",
              payloadPath: "name",
              sources: [{ kind: "context" }],
            },
            {
              id: "definition",
              label: "Definition",
              required: false,
              description:
                'Finish "<value> is a <aspect> …", starting with "that".',
              valueType: "text",
              payloadPath: "definition",
              sources: [{ kind: "context" }],
            },
          ],
        },
      ],
    },
    otherNamesStep({ id: "dnka-names", terminal: true }),
  ],
  emptyPayload: () => ({
    modelType: "kind-of-aspect",
    uid: null,
    name: "",
    nature: "kind",
    category: "aspect",
    definitions: [],
    supertypes: [],
    values: [],
    alt_names: { synonyms: [], abbrevs: [], codes: [] },
    meta: emptyMeta(),
  }),
  finalizePayload: (payload) => ({
    ...payload,
    values: (payload.values ?? [])
      .map((row: any) => ({
        name: typeof row.name === "string" ? row.name : "",
        definition: typeof row.definition === "string" ? row.definition : "",
      }))
      .filter((row: any) => row.name),
  }),
};
