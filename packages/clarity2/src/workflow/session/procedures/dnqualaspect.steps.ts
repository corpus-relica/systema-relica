/**
 * DNQualAsp — Define New Qualitative Aspect
 *
 * Ported from the Reflex workflow `newQualitativeAspectWorkflow` in
 * definitions/workflow-defs.ts + definitions/step-specs.ts.
 *
 * Single terminal step: name the qualitative aspect and select which
 * conceptual aspect it qualifies. Invoked as a child procedure from
 * DNKPO's qualitative-aspect step (SpecDistQualAsp).
 *
 * The multi-hop gelQuery finds conceptual aspects that discriminate
 * the parent's supertype — requires `frame.invocation.parentSubject`
 * for scoping when invoked via PUSH_CHILD.
 */

import type { StepSpec } from '@relica/types';

export const DNQUALASP_PROCEDURE_ID = 'DNQualAsp';

export const DNQUALASP_STEPS: StepSpec[] = [
  {
    id: 'dnqualasp-define',
    label: 'Define Qualitative Aspect',
    description:
      'Define a qualitative subtype of a conceptual aspect',
    terminal: true,
    fields: [
      {
        id: 'qualitative-aspect',
        label: 'Qualitative Aspect Name',
        required: true,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'conceptual-aspect',
        label: 'Conceptual Aspect',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery: [
              '?1.Supertype Concept > 1146.is a specialization of > 730000.anything',
              '?2.Conceptual Aspect > 1146.is a specialization of > 790229.aspect',
              '?1.Supertype Concept > 5652.has subtypes that have as discriminating aspect a > ?2.Conceptual Aspect',
            ].join('\n'),
            matchVar: 2,
          },
          {
            kind: 'child-procedure',
            procedureId: 'EstDiscAsp',
            returnField: 'conceptual-aspect',
            seedFields: {
              supertype: { source: 'ancestor', fieldId: 'supertype' },
            },
          },
        ],
      },
    ],
    derivedFields: {
      'possessed-aspect': { template: '{conceptual-aspect} of {subject}' },
    },
    createPatterns: [
      '?qualitative-aspect 1726 ?conceptual-aspect',
      '?subject 5317 ?possessed-aspect',
      '?possessed-aspect 5283 ?qualitative-aspect',
    ],
  },
];
