/**
 * DNKPO — Define New Kind of Physical Object
 *
 * Ported from the Reflex workflow `newPhysicalObjectWorkflow` in
 * definitions/workflow-defs.ts + definitions/step-specs.ts.
 *
 * Steps:
 *   1. Base definition (name + supertype)
 *   2. Synonyms, abbreviations, codes (skippable)
 *   3. Distinguishing qualitative aspect — 5283 (skippable, child-procedure)
 *   4. Discriminating conceptual aspect — 5652 (skippable)
 *   5. Intended function (skippable)
 *   6. Defining components (skippable, terminal, recursive child-procedure)
 */

import type { StepSpec } from '@relica/types';

export const DNKPO_PROCEDURE_ID = 'DNKPO';

export const DNKPO_STEPS: StepSpec[] = [
  // -----------------------------------------------------------------------
  // Step 1: Base Definition
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-base-definition',
    label: 'Base Definition',
    description:
      'Choose a supertype and name the new physical object concept',
    fields: [
      {
        id: 'name',
        label: 'New Concept Name',
        required: true,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'supertype',
        label: 'Supertype Concept',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Supertype Concept > 1146.is a specialization of > 730044.physical object',
            matchVar: 1,
          },
        ],
      },
      {
        id: 'definition',
        label: 'Partial Definition',
        required: false,
        sources: [{ kind: 'context' }],
      },
    ],
    createPatterns: ['?subject 1146 ?supertype'],
  },

  // -----------------------------------------------------------------------
  // Step 2: Synonyms, Abbreviations, Codes
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-synonyms',
    label: 'Synonyms & Codes',
    description: 'Define synonyms, codes, and abbreviations for the new concept',
    skippable: true,
    fields: [
      {
        id: 'synonym',
        label: 'Synonym',
        required: false,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'abbreviation',
        label: 'Abbreviation',
        required: false,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'code',
        label: 'Code',
        required: false,
        sources: [{ kind: 'context' }],
      },
    ],
    createPatterns: [
      '?synonym 1981 ?subject',
      '?abbreviation 1982 ?subject',
      '?code 1983 ?subject',
    ],
  },

  // -----------------------------------------------------------------------
  // Step 3: Distinguishing Qualitative Aspect (5283)
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-qualitative-aspect',
    label: 'Qualitative Aspect',
    description:
      'Specify the distinguishing qualitative aspect of the new concept',
    skippable: true,
    fields: [
      {
        id: 'qualitative-aspect',
        label: 'Qualitative Aspect',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery: [
              '?1.Supertype Concept > 1146.is a specialization of > 730000.anything',
              '?2.Conceptual Aspect > 1146.is a specialization of > 790229.aspect',
              '?1.Supertype Concept > 5652.has subtypes that have as discriminating aspect a > ?2.Conceptual Aspect',
              '?3.qualitative aspect > 1726.is a qualitative subtype of > ?2.Conceptual Aspect',
            ].join('\n'),
            matchVar: 3,
            captureFields: { 'conceptual-aspect': 'rh_object' },
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNQualAsp',
            returnField: 'qualitative-aspect',
          },
        ],
      },
      {
        id: 'conceptual-aspect',
        label: 'Conceptual Aspect',
        required: false,
        sources: [{ kind: 'context' }],
      },
    ],
    derivedFields: {
      'possessed-aspect': { template: '{conceptual-aspect} of {subject}' },
    },
    createPatterns: [
      '?subject 5317 ?possessed-aspect',
      '?possessed-aspect 5283 ?qualitative-aspect',
    ],
  },

  // -----------------------------------------------------------------------
  // Step 4: Discriminating Conceptual Aspect (5652)
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-discriminating-aspect',
    label: 'Discriminating Aspect',
    description:
      'Specify which conceptual aspect discriminates subtypes of the supertype',
    skippable: true,
    fields: [
      {
        id: 'conceptual-aspect',
        label: 'Conceptual Aspect',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Conceptual Aspect > 1146.is a specialization of > 790229.aspect',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNConcAsp',
            returnField: 'conceptual-aspect',
          },
        ],
      },
    ],
    createPatterns: ['?subject 5652 ?conceptual-aspect'],
  },

  // -----------------------------------------------------------------------
  // Step 5: Intended Function
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-intended-function',
    label: 'Intended Function',
    description: 'Specify the intended function of the new concept',
    skippable: true,
    fields: [
      {
        id: 'function',
        label: 'Function',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery: [
              '?1.Supertype Concept > 1146.is a specialization of > 730000.anything',
              '?2.Function > 1146.is a specialization of > 193671.occurrence',
            ].join('\n'),
            matchVar: 2,
          },
        ],
      },
    ],
    createPatterns: ['?subject 5536 ?function'],
  },

  // -----------------------------------------------------------------------
  // Step 6: Defining Components (terminal)
  // -----------------------------------------------------------------------
  {
    id: 'dnkpo-components',
    label: 'Defining Components',
    description:
      'Specify the defining component(s) of the new physical object concept',
    skippable: true,
    terminal: true,
    fields: [
      {
        id: 'part-object',
        label: 'Part Object',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery: [
              '?1.Supertype Concept > 1146.is a specialization of > 730044.physical object',
              '?3.Part Object > 1146.is a specialization of > 730044.physical object',
            ].join('\n'),
            matchVar: 3,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKPO',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 5519 ?part-object'],
  },
];
