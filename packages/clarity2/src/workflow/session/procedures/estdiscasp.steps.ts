/**
 * EstDiscAsp — Establish Discriminating Conceptual Aspect
 *
 * Intermediate procedure invoked from DNQualAsp's conceptual-aspect
 * field. Creates the 5652 fact linking a conceptual aspect as
 * discriminating on the parent's supertype.
 *
 * Supports two paths:
 *   - Select an existing conceptual aspect from the KG
 *   - Define a brand new one via child DNConcAsp
 *
 * The `supertype` field is pre-seeded from the DNKPO ancestor frame
 * via the `seedFields` mechanism on PUSH_CHILD. It renders as a
 * read-only chip (context source with an EntityRef value).
 */

import type { StepSpec } from '@relica/types';

export const ESTDISCASP_PROCEDURE_ID = 'EstDiscAsp';

export const ESTDISCASP_STEPS: StepSpec[] = [
  {
    id: 'estdiscasp-establish',
    label: 'Establish Discriminating Conceptual Aspect',
    description:
      'Select or define a conceptual aspect to discriminate subtypes of the supertype',
    terminal: true,
    fields: [
      {
        id: 'supertype',
        label: 'Supertype',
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
    createPatterns: ['?supertype 5652 ?conceptual-aspect'],
  },
];
