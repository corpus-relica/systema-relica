import { GellishStepSpec } from "../types/workflow.types";

// ---------------------------------------------------------------------------
// Step specifications — ported from clarity-core stepDefs.ts
// Active steps only (6 for physical object + 2 sub-workflow steps)
// ---------------------------------------------------------------------------

export const defineSupertypePhysicalObject: GellishStepSpec = {
  id: "define-supertype-physical-object",
  description:
    "Choose or define a new physical object as a supertype of the new concept, and define the new concept",
  create: [
    "@full_definition:?definition",
    "?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept",
  ],
  fieldSources: [
    { field: "New Concept", sources: [{ type: "context" }] },
    {
      field: "Supertype Concept",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 1394.whole individual thing",
          ],
          matchVar: 1,
        },
      ],
    },
    { field: "definition", sources: [{ type: "context" }] },
  ],
};

export const defineSynonymsCodesAndAbbreviations: GellishStepSpec = {
  id: "define-synonyms-codes-and-abbreviations",
  description: "Define synonyms, codes, and abbreviations for the new concept",
  create: [
    "?1.Syn > 1981.is a synonym of > ?1.New Concept",
    "?1.Abbrv > 1982.is an abbreviation of > ?1.New Concept",
    "?1.Code > 1983.is a code for > ?1.New Concept",
  ],
  fieldSources: [
    { field: "New Concept", sources: [{ type: "context" }] },
    { field: "Syn", sources: [{ type: "context" }] },
    { field: "Abbrv", sources: [{ type: "context" }] },
    { field: "Code", sources: [{ type: "context" }] },
  ],
};

export const specifyDefiningIntrinsicAspect: GellishStepSpec = {
  id: "specify-defining-intrinsic-aspect",
  description:
    "Specify the distinguishing qualitative aspects of the new concept",
  create: [
    "?1.Concept > 5652.has subtypes that have as discriminating aspect a > ?2.Conceptual Aspect",
  ],
  fieldSources: [
    {
      field: "Concept",
      sources: [
        { type: "context" },
        {
          type: "knowledge-graph",
          match: [
            "?1.Concept > 1146.is a specialization of > 1394.whole individual thing",
          ],
          matchVar: 1,
        },
      ],
    },
    {
      field: "Conceptual Aspect",
      sources: [
        { type: "context" },
        {
          type: "knowledge-graph",
          match: ["?1.Aspect > 1146.is a specialization of > 790229.aspect"],
          matchVar: 1,
        },
      ],
    },
  ],
};

export const specifyDistinguishingQualitativeAspect: GellishStepSpec = {
  id: "specify-distinguishing-qualitative-aspects",
  description:
    "Specify the distinguishing qualitative aspects of the new concept",
  create: [
    "?4.New Concept > 5283.is by definition qualified as > ?3.qualitative aspect",
  ],
  fieldSources: [
    { field: "New Concept", sources: [{ type: "context" }] },
    {
      field: "qualitative aspect",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 730000.anything",
            "?2.Conceptual Aspect > 1146.is a specialization of > 790229.aspect",
            "?1.Supertype Concept > 5652.has subtypes that have as discriminating aspect a > ?2.Conceptual Aspect",
            "?3.qualitative aspect > 1726.is a qualitative subtype of > ?2.Conceptual Aspect",
          ],
          matchVar: 3,
        },
        {
          type: "workflow",
          thatField: "qualitative aspect",
          workflowId: "new-qualitative-aspect",
        },
      ],
    },
  ],
};

export const defineQualitativeAspect: GellishStepSpec = {
  id: "define-qualitative-aspect",
  description: "Define the qualitative subtype of the conceptual aspect",
  create: [
    "?3.qualitative aspect > 1726.is a qualification of > ?2.Conceptual Aspect",
  ],
  fieldSources: [
    { field: "qualitative aspect", sources: [{ type: "context" }] },
    {
      field: "Conceptual Aspect",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 730000.anything",
            "?2.Conceptual Aspect > 1146.is a specialization of > 790229.aspect",
            "?1.Supertype Concept > 5652.has subtypes that have as discriminating aspect a > ?2.Conceptual Aspect",
          ],
          matchVar: 2,
        },
        {
          type: "workflow",
          thatField: "Conceptual Aspect",
          workflowId: "new-conceptual-aspect",
        },
      ],
    },
  ],
};

export const defineConceptualAspect: GellishStepSpec = {
  id: "define-conceptual-aspect",
  description: "Define the conceptual aspect",
  create: [
    "?2.Conceptual Aspect > 1146.is a specialization of > ?1.Supertype Concept",
  ],
  fieldSources: [
    { field: "Conceptual Aspect", sources: [{ type: "context" }] },
    {
      field: "Supertype Concept",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 790229.aspect",
          ],
          matchVar: 1,
        },
        {
          type: "workflow",
          thatField: "Conceptual Aspect",
          workflowId: "new-conceptual-aspect",
        },
      ],
    },
  ],
};

export const specifyIntendedFunction: GellishStepSpec = {
  id: "specify-intended-function",
  description: "Specify the intended function of the new concept",
  create: [
    "?3.New Concept > 5536.has by definition as intended function > ?2.Function",
  ],
  fieldSources: [
    { field: "New Concept", sources: [{ type: "context" }] },
    {
      field: "Function",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 730000.anything",
            "?2.Function > 1146.is a specialization of > 193671.occurrence",
          ],
          matchVar: 2,
        },
      ],
    },
  ],
};

export const specifyDefiningComponentsOfPhysicalObject: GellishStepSpec = {
  id: "specify-defining-components-of-physical-object",
  description:
    "Specify the defining component(s) of the new concept physical object",
  create: ["?3.Part Object > 1190.is a part of > ?2.New Concept"],
  fieldSources: [
    {
      field: "Part Object",
      sources: [
        {
          type: "knowledge-graph",
          match: [
            "?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object",
            "?3.Part Object > 1146.is a specialization of > 730044.Physical Object",
          ],
          matchVar: 3,
        },
        {
          type: "workflow",
          thatField: "New Concept",
          workflowId: "new-physical-object",
        },
      ],
    },
    { field: "New Concept", sources: [{ type: "context" }] },
  ],
};

// ---------------------------------------------------------------------------
// Step lookup by ID — maps stepDef export names to their step IDs
// ---------------------------------------------------------------------------

export const stepSpecsById: Record<string, GellishStepSpec> = {
  "define-supertype-physical-object": defineSupertypePhysicalObject,
  "define-synonyms-codes-and-abbreviations":
    defineSynonymsCodesAndAbbreviations,
  "specify-defining-intrinsic-aspect": specifyDefiningIntrinsicAspect,
  "specify-distinguishing-qualitative-aspects":
    specifyDistinguishingQualitativeAspect,
  "define-qualitative-aspect": defineQualitativeAspect,
  "define-conceptual-aspect": defineConceptualAspect,
  "specify-intended-function": specifyIntendedFunction,
  "specify-defining-components-of-physical-object":
    specifyDefiningComponentsOfPhysicalObject,
};

// All step specs as an array for iteration
export const allStepSpecs: GellishStepSpec[] = Object.values(stepSpecsById);
