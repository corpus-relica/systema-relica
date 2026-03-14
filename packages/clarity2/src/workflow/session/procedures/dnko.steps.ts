/**
 * DNKO — Define New Kind of Occurrence
 *
 * Defines a new kind of occurrence (activity, process, event, or function).
 * Based on the ontological spec: _test-occurrence-procedure-layer1.md
 *
 * MVP Steps (1–4 of 9):
 *   1. Base definition (name + supertype)
 *   2. Definitional subject — 4888 (skippable)
 *   3. Intended performer — 4731 (skippable)
 *   4. Subject — 4746 (skippable, terminal)
 *
 * Deferred to follow-up: enablers (4768), part occurrences,
 * inputs (4773), outputs (4774), involvements (4767).
 */

import type { StepSpec } from '@relica/types';

export const DNKO_PROCEDURE_ID = 'DNKO';

export const DNKO_STEPS: StepSpec[] = [
  // -----------------------------------------------------------------------
  // Step 1: Base Definition (Establish Specialization)
  // -----------------------------------------------------------------------
  {
    id: 'dnko-base-definition',
    label: 'Base Definition',
    description:
      'Choose a supertype and name the new occurrence concept',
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
              '?1.Supertype Concept > 1146.is a specialization of > 193671.occurrence',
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
  // Step 2: Definitional Subject (4888)
  // -----------------------------------------------------------------------
  {
    id: 'dnko-definitional-subject',
    label: 'Definitional Subject',
    description:
      'Specify the physical object kind that is by definition the subject of this occurrence',
    skippable: true,
    fields: [
      {
        id: 'definitional-subject',
        label: 'Subject Kind',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Subject Kind > 1146.is a specialization of > 730044.physical object',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKPO',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 4888 ?definitional-subject'],
  },

  // -----------------------------------------------------------------------
  // Step 3: Intended Performer (4731)
  // -----------------------------------------------------------------------
  {
    id: 'dnko-performer',
    label: 'Intended Performer',
    description:
      'Specify which kind of physical object is by definition the performer of this occurrence',
    skippable: true,
    fields: [
      {
        id: 'performer',
        label: 'Performer Kind',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Performer Kind > 1146.is a specialization of > 730044.physical object',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKPO',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 4731 ?performer'],
  },

  // -----------------------------------------------------------------------
  // Step 4: Subject (4746) — terminal
  // -----------------------------------------------------------------------
  {
    id: 'dnko-subject',
    label: 'Subject',
    description:
      'Specify which kind of physical object can be the subject of this occurrence',
    skippable: true,
    terminal: true,
    fields: [
      {
        id: 'subject-entity',
        label: 'Subject Kind',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Subject Kind > 1146.is a specialization of > 730044.physical object',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKPO',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 4746 ?subject-entity'],
  },
];
