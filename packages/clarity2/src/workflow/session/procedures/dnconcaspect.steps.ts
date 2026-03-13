/**
 * DNConcAsp — Define New Conceptual Aspect
 *
 * Ported from the Reflex workflow `newConceptualAspectWorkflow` in
 * definitions/workflow-defs.ts + definitions/step-specs.ts.
 *
 * Single terminal step: name the conceptual aspect and select a
 * supertype aspect. Invoked as a child procedure from:
 *   - DNKPO's discriminating-aspect step
 *   - DNQualAsp's conceptual-aspect field
 *
 * The supertype field also carries a recursive child-procedure source
 * so the user can define a parent conceptual aspect inline if needed.
 */

import type { StepSpec } from '@relica/types';

export const DNCONCASP_PROCEDURE_ID = 'DNConcAsp';

export const DNCONCASP_STEPS: StepSpec[] = [
  {
    id: 'dnconcasp-define',
    label: 'Define Conceptual Aspect',
    description: 'Define a new conceptual aspect',
    terminal: true,
    fields: [
      {
        id: 'conceptual-aspect',
        label: 'Conceptual Aspect Name',
        required: true,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'supertype-aspect',
        label: 'Supertype Aspect',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Supertype Aspect > 1146.is a specialization of > 790229.aspect',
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
    createPatterns: ['?conceptual-aspect 1146 ?supertype-aspect'],
  },
];
