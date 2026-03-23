/**
 * DNKRel — Define New Kind of Relation
 *
 * Defines a new kind of binary relation — a named connection between two
 * things, where each participant plays an explicit role.
 * Based on the ontological spec: _test-relation-procedure-layer1.md
 *
 * Steps (binary path):
 *   1. Base definition (name + supertype)
 *   2. Required role 1 (left-hand) — 4731
 *   3. Required role 2 (right-hand) — 4733 (terminal)
 *
 * Higher-order (N-ary) relations deferred to follow-up.
 */

import type { StepSpec } from '@relica/types';

export const DNKREL_PROCEDURE_ID = 'DNKRel';

export const DNKREL_STEPS: StepSpec[] = [
  // -----------------------------------------------------------------------
  // Step 1: Base Definition (Establish Specialization)
  // -----------------------------------------------------------------------
  {
    id: 'dnkrel-base-definition',
    label: 'Base Definition',
    description:
      'Choose a supertype and name the new relation type',
    fields: [
      {
        id: 'name',
        label: 'New Relation Name',
        required: true,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'supertype',
        label: 'Supertype Relation',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Supertype Relation > 1146.is a specialization of > 2850.relation',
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
  // Step 2: Required Role 1 (Left-Hand)
  // -----------------------------------------------------------------------
  {
    id: 'dnkrel-role-1',
    label: 'Required Role 1 (Left-Hand)',
    description:
      'Specify the role played by the left-hand object in this relation',
    fields: [
      {
        id: 'role-1',
        label: 'Role 1',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Role Kind > 1146.is a specialization of > 160170.role',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKR',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 4731 ?role-1'],
  },

  // -----------------------------------------------------------------------
  // Step 3: Required Role 2 (Right-Hand) — terminal
  // -----------------------------------------------------------------------
  {
    id: 'dnkrel-role-2',
    label: 'Required Role 2 (Right-Hand)',
    description:
      'Specify the role played by the right-hand object in this relation',
    terminal: true,
    fields: [
      {
        id: 'role-2',
        label: 'Role 2',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Role Kind > 1146.is a specialization of > 160170.role',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKR',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?subject 4733 ?role-2'],
  },
];
