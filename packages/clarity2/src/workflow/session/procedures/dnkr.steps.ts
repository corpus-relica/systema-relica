/**
 * DNKR — Define New Kind of Role
 *
 * Defines a new kind of role — a function or capacity that a physical object
 * fulfills in a particular context (within a relation or occurrence).
 * Based on the ontological spec: _test-role-procedure-layer1.md
 *
 * Steps:
 *   1. Base definition (name + supertype + role player)
 *   2. Requiring relation (skippable, terminal)
 */

import type { StepSpec } from '@relica/types';

export const DNKR_PROCEDURE_ID = 'DNKR';

export const DNKR_STEPS: StepSpec[] = [
  // -----------------------------------------------------------------------
  // Step 1: Base Definition (Specialization + Role Player)
  // -----------------------------------------------------------------------
  {
    id: 'dnkr-base-definition',
    label: 'Base Definition',
    description:
      'Name the new role, choose its supertype, and specify which kind of physical object can play it',
    fields: [
      {
        id: 'name',
        label: 'New Role Name',
        required: true,
        sources: [{ kind: 'context' }],
      },
      {
        id: 'supertype',
        label: 'Supertype Role',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Supertype Role > 1146.is a specialization of > 160170.role',
            matchVar: 1,
          },
        ],
      },
      {
        id: 'role-player',
        label: 'Role Player (Physical Object Kind)',
        required: true,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Physical Object Kind > 1146.is a specialization of > 730044.physical object',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKPO',
            returnField: 'name',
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
    createPatterns: [
      '?subject 1146 ?supertype',
      '?subject 5343 ?role-player',
    ],
  },

  // -----------------------------------------------------------------------
  // Step 2: Requiring Relation (terminal)
  // -----------------------------------------------------------------------
  {
    id: 'dnkr-requiring-relation',
    label: 'Requiring Relation',
    description:
      'Specify which relation type requires this role (optional)',
    skippable: true,
    terminal: true,
    fields: [
      {
        id: 'requiring-relation',
        label: 'Requiring Relation',
        required: false,
        sources: [
          {
            kind: 'knowledge-graph',
            gelQuery:
              '?1.Relation Kind > 1146.is a specialization of > 2850.relation',
            matchVar: 1,
          },
          {
            kind: 'child-procedure',
            procedureId: 'DNKRel',
            returnField: 'name',
          },
        ],
      },
    ],
    createPatterns: ['?requiring-relation 4731 ?subject'],
  },
];
