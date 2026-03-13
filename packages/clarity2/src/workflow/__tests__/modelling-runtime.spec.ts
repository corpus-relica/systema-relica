import { describe, it, expect, beforeEach } from '@jest/globals';
import type { StepSpec, EntityRef } from '@relica/types';

import { ModellingRuntime } from '../session/modelling-runtime';
import { ProcedureRegistry } from '../session/procedure-registry';
import { NullStepContextResolver } from '../session/null-step-context-resolver';
import type { SemanticQueryService } from '../types/session-model.types';

// ---------------------------------------------------------------------------
// Test fixtures — minimal StepSpec arrays
// ---------------------------------------------------------------------------

const STEP_A1: StepSpec = {
  id: 'a1',
  label: 'Step A1',
  description: 'First step of PROC_A',
  createPatterns: [],
  fields: [
    {
      id: 'field1',
      label: 'Field 1',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_A2: StepSpec = {
  id: 'a2',
  label: 'Step A2',
  description: 'Second step of PROC_A',
  createPatterns: [],
  fields: [
    {
      id: 'field2',
      label: 'Field 2',
      required: false,
      sources: [
        { kind: 'context' },
        {
          kind: 'child-procedure',
          procedureId: 'PROC_B',
          returnField: 'resultField',
        },
      ],
    },
  ],
  terminal: true,
};

const STEP_B1: StepSpec = {
  id: 'b1',
  label: 'Step B1',
  description: 'Only step of PROC_B',
  createPatterns: [],
  fields: [
    {
      id: 'resultField',
      label: 'Result',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
  terminal: true,
};

const STEP_C1: StepSpec = {
  id: 'c1',
  label: 'Skippable Step',
  description: 'A skippable step',
  createPatterns: [],
  skippable: true,
  fields: [
    {
      id: 'optionalField',
      label: 'Optional',
      required: false,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_C2: StepSpec = {
  id: 'c2',
  label: 'Final Step',
  description: 'Terminal',
  createPatterns: [],
  terminal: true,
  fields: [],
};

const STEP_D1: StepSpec = {
  id: 'd1',
  label: 'Step D1',
  description: 'First duplicate field step',
  createPatterns: [],
  fields: [
    {
      id: 'shared',
      label: 'Shared',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_D2: StepSpec = {
  id: 'd2',
  label: 'Step D2',
  description: 'Second duplicate field step',
  createPatterns: [],
  terminal: true,
  fields: [
    {
      id: 'shared',
      label: 'Shared Again',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_E1: StepSpec = {
  id: 'e1',
  label: 'Entity Step',
  description: 'Creates the subject entity',
  createPatterns: ['?subject 1146 ?supertype'],
  fields: [
    {
      id: 'name',
      label: 'Name',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'supertype',
      label: 'Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_E2: StepSpec = {
  id: 'e2',
  label: 'Review',
  description: 'Terminal review step',
  createPatterns: [],
  terminal: true,
  fields: [],
};

const STEP_PARENT: StepSpec = {
  id: 'p1',
  label: 'Parent',
  description: 'Push child',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'child',
      label: 'Child',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_CHILD',
          returnField: 'grandchild',
        },
      ],
    },
  ],
};

const STEP_CHILD: StepSpec = {
  id: 'c1',
  label: 'Child',
  description: 'Push grandchild',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'grandchild',
      label: 'Grandchild',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_GRANDCHILD',
          returnField: 'name',
        },
      ],
    },
  ],
};

const STEP_GRANDCHILD: StepSpec = {
  id: 'g1',
  label: 'Grandchild',
  description: 'Creates draft output',
  terminal: true,
  createPatterns: ['?subject 1146 ?supertype'],
  fields: [
    {
      id: 'name',
      label: 'Name',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'supertype',
      label: 'Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_RETURN_PARENT: StepSpec = {
  id: 'rp1',
  label: 'Return Parent',
  description: 'Invokes a multi-step child',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'result',
      label: 'Result',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_MULTI_CHILD',
          returnField: 'name',
        },
      ],
    },
  ],
};

const STEP_MULTI_CHILD_1: StepSpec = {
  id: 'mc1',
  label: 'Name',
  description: 'Captures the child return value',
  createPatterns: [],
  fields: [
    {
      id: 'name',
      label: 'Name',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_MULTI_CHILD_2: StepSpec = {
  id: 'mc2',
  label: 'Review',
  description: 'Terminal child review',
  terminal: true,
  createPatterns: [],
  fields: [],
};

const STEP_F1: StepSpec = {
  id: 'f1',
  label: 'Step F1',
  description: 'First step',
  createPatterns: [],
  fields: [
    {
      id: 'first',
      label: 'First',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_F2: StepSpec = {
  id: 'f2',
  label: 'Step F2',
  description: 'Second step',
  createPatterns: [],
  fields: [
    {
      id: 'second',
      label: 'Second',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_F3: StepSpec = {
  id: 'f3',
  label: 'Step F3',
  description: 'Third step',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'third',
      label: 'Third',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_OVERWRITE_PARENT: StepSpec = {
  id: 'op1',
  label: 'Overwrite Parent',
  description: 'Receives a child-produced value',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'child-entity',
      label: 'Child Entity',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_CHILD_ENTITY',
          returnField: 'name',
        },
      ],
    },
  ],
};

const STEP_CHILD_ENTITY: StepSpec = {
  id: 'ce1',
  label: 'Create Entity',
  description: 'Creates a draft entity and returns it',
  terminal: true,
  createPatterns: ['?subject 1146 ?supertype'],
  fields: [
    {
      id: 'name',
      label: 'Name',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'supertype',
      label: 'Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_MULTI_BUNDLE_CHILD: StepSpec = {
  id: 'mb1',
  label: 'Create Two Bundles',
  description: 'Creates one returned entity and one unrelated draft entity',
  terminal: true,
  createPatterns: ['?subject 1146 ?supertype', '?extra 1146 ?extra-supertype'],
  fields: [
    {
      id: 'name',
      label: 'Name',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'supertype',
      label: 'Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'extra',
      label: 'Extra',
      required: true,
      sources: [{ kind: 'context' }],
    },
    {
      id: 'extra-supertype',
      label: 'Extra Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_PROPAGATION_PARENT: StepSpec = {
  id: 'pp1',
  label: 'Propagation Parent',
  description: 'Copies a child-created draft entity into another field',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'child-entity',
      label: 'Child Entity',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_CHILD_ENTITY',
          returnField: 'name',
        },
      ],
    },
    {
      id: 'mirrored-entity',
      label: 'Mirrored Entity',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_MULTI_BUNDLE_PARENT: StepSpec = {
  id: 'mbp1',
  label: 'Multi Bundle Parent',
  description: 'Adopts only part of a child frame output',
  terminal: true,
  createPatterns: [],
  fields: [
    {
      id: 'child-entity',
      label: 'Child Entity',
      required: false,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_MULTI_BUNDLE_CHILD',
          returnField: 'name',
        },
      ],
    },
    {
      id: 'mirrored-entity',
      label: 'Mirrored Entity',
      required: false,
      sources: [{ kind: 'context' }],
    },
  ],
};

const STEP_COMMIT_REVISE_PARENT: StepSpec = {
  id: 'cr1',
  label: 'Commit Revise Parent',
  description: 'Produces a fact from a returned child value',
  terminal: true,
  createPatterns: ['?subject 5652 ?child-entity'],
  fields: [
    {
      id: 'child-entity',
      label: 'Child Entity',
      required: true,
      sources: [
        {
          kind: 'child-procedure',
          procedureId: 'PROC_CHILD_ENTITY',
          returnField: 'name',
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntityRef(uid: number, name: string): EntityRef {
  return { uid, name, isDraft: uid < 0 };
}

const nullQueryService: SemanticQueryService = {
  queryCandidates: async () => [],
  directSupertypes: async () => [],
  discriminatingConceptualAspects: async () => [],
  qualifyingAspectsForSupertypeAxes: async () => [],
  candidateConceptualAspectsForNewQualification: async () => [],
};

function createRuntime(registry?: ProcedureRegistry): ModellingRuntime {
  const reg =
    registry ??
    new ProcedureRegistry()
      .register('PROC_A', [STEP_A1, STEP_A2])
      .register('PROC_B', [STEP_B1])
      .register('PROC_C', [STEP_C1, STEP_C2])
      .register('PROC_D', [STEP_D1, STEP_D2])
      .register('PROC_E', [STEP_E1, STEP_E2])
      .register('PROC_PARENT', [STEP_PARENT])
      .register('PROC_CHILD', [STEP_CHILD])
      .register('PROC_GRANDCHILD', [STEP_GRANDCHILD])
      .register('PROC_RETURN_PARENT', [STEP_RETURN_PARENT])
      .register('PROC_MULTI_CHILD', [STEP_MULTI_CHILD_1, STEP_MULTI_CHILD_2])
      .register('PROC_F', [STEP_F1, STEP_F2, STEP_F3])
      .register('PROC_OVERWRITE_PARENT', [STEP_OVERWRITE_PARENT])
      .register('PROC_CHILD_ENTITY', [STEP_CHILD_ENTITY])
      .register('PROC_MULTI_BUNDLE_CHILD', [STEP_MULTI_BUNDLE_CHILD])
      .register('PROC_PROPAGATION_PARENT', [STEP_PROPAGATION_PARENT])
      .register('PROC_MULTI_BUNDLE_PARENT', [STEP_MULTI_BUNDLE_PARENT])
      .register('PROC_COMMIT_REVISE_PARENT', [STEP_COMMIT_REVISE_PARENT]);
  return new ModellingRuntime(
    reg,
    new NullStepContextResolver(),
    nullQueryService,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ModellingRuntime', () => {
  let runtime: ModellingRuntime;

  beforeEach(() => {
    runtime = createRuntime();
  });

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------

  describe('init', () => {
    it('should return sessionId and viewModel at first step', async () => {
      const { sessionId, viewModel } = await runtime.init('PROC_A');
      expect(sessionId).toBeDefined();
      expect(viewModel.activeFrame.currentStepId).toBe('a1');
      expect(viewModel.status).toBe('in-progress');
    });

    it('should have a single frame in the stack', async () => {
      const { viewModel } = await runtime.init('PROC_A');
      expect(viewModel.stack).toHaveLength(1);
      expect(viewModel.stack[0].procedureId).toBe('PROC_A');
    });

    it('should pre-populate fieldValues from initialContext', async () => {
      const entity = makeEntityRef(100, 'TestEntity');
      const { sessionId } = await runtime.init('PROC_A', {
        field1: entity,
      });
      // The NullStepContextResolver doesn't expose fieldValues directly,
      // but we can verify by calling NEXT (which should pass since field1 is set)
      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.activeFrame.currentStepId).toBe('a2');
    });

    it('should throw for unknown procedureId', async () => {
      await expect(runtime.init('UNKNOWN')).rejects.toThrow(
        'Unknown procedure',
      );
    });
  });

  // -------------------------------------------------------------------------
  // SET_FIELD
  // -------------------------------------------------------------------------

  describe('SET_FIELD', () => {
    it('should set a field value', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      const entity = makeEntityRef(-1, 'Draft');
      const vm = await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: entity,
      });
      expect(vm.activeFrame.currentStepId).toBe('a1'); // still on same step
      expect(vm.status).toBe('in-progress');
    });

    it('should clear a field with null', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(-1, 'Draft'),
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: null,
      });
      // field1 is now null → NEXT should fail validation
      const vmNext = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmNext.activeFrame.currentStepId).toBe('a1');
      expect(vmNext.validationIssues.length).toBeGreaterThan(0);
    });
  });

  // -------------------------------------------------------------------------
  // NEXT — linear step advancement
  // -------------------------------------------------------------------------

  describe('NEXT', () => {
    it('should advance to next step when required fields are set', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.activeFrame.currentStepId).toBe('a2');
    });

    it('should reject NEXT with validation issues when required field is missing', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      // Don't set field1 (required)
      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.activeFrame.currentStepId).toBe('a1'); // did not advance
      expect(vm.validationIssues.length).toBeGreaterThan(0);
      expect(vm.validationIssues[0].code).toBe('REQUIRED_FIELD_MISSING');
    });

    it('should transition to pending-commit on terminal root step', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      // Fill step a1
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      // Now on step a2 (terminal, no required fields)
      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.status).toBe('pending-commit');
    });

    it('should not leak same-id field values into later steps', async () => {
      const { sessionId } = await runtime.init('PROC_D');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'shared',
        value: 'Step 1 value',
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.activeFrame.currentStepId).toBe('d2');
      expect(vm.validationIssues[0].code).toBe('REQUIRED_FIELD_MISSING');
    });
  });

  // -------------------------------------------------------------------------
  // SKIP
  // -------------------------------------------------------------------------

  describe('SKIP', () => {
    it('should advance on skippable step', async () => {
      const { sessionId } = await runtime.init('PROC_C');
      const vm = await runtime.apply(sessionId, { type: 'SKIP' });
      expect(vm.activeFrame.currentStepId).toBe('c2');
    });

    it('should not advance on non-skippable step', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      // step a1 is not skippable — SCION won't match the transition
      const vm = await runtime.apply(sessionId, { type: 'SKIP' });
      expect(vm.activeFrame.currentStepId).toBe('a1');
    });
  });

  // -------------------------------------------------------------------------
  // PUSH_CHILD
  // -------------------------------------------------------------------------

  describe('PUSH_CHILD', () => {
    it('should push a child frame onto the stack', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      // Move to step a2 first
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      const vm = await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'field2',
        procedureId: 'PROC_B',
      });
      expect(vm.stack).toHaveLength(2);
      expect(vm.activeFrame.procedureId).toBe('PROC_B');
      expect(vm.activeFrame.currentStepId).toBe('b1');
    });

    it('should set parentReturn on child frame', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      const vm = await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'field2',
        procedureId: 'PROC_B',
      });
      // Stack[1] is the child — verify it's the active frame with PROC_B
      expect(vm.stack[1].procedureId).toBe('PROC_B');
      expect(vm.stack[0].procedureId).toBe('PROC_A');
    });

    it('should not inherit the parent subject unless explicitly seeded', async () => {
      const { sessionId } = await runtime.init('PROC_OVERWRITE_PARENT', {
        subject: makeEntityRef(200, 'Pump'),
      });

      const vm = await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_CHILD_ENTITY',
      });

      expect(vm.stack).toHaveLength(2);
      expect(vm.activeFrame.procedureId).toBe('PROC_CHILD_ENTITY');
      expect(vm.draftEntities).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // RETURN (child completion via NEXT on terminal child step)
  // -------------------------------------------------------------------------

  describe('child return', () => {
    let sessionId: string;

    beforeEach(async () => {
      const result = await runtime.init('PROC_A');
      sessionId = result.sessionId;

      // Advance to a2
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      // Push child PROC_B
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'field2',
        procedureId: 'PROC_B',
      });
    });

    it('should pop child frame on NEXT at terminal child step', async () => {
      // Fill child required field
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'resultField',
        value: makeEntityRef(-1, 'NewAspect'),
      });
      const vm = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vm.stack).toHaveLength(1);
      expect(vm.activeFrame.procedureId).toBe('PROC_A');
      expect(vm.activeFrame.currentStepId).toBe('a2');
    });

    it('should inject return value into parent field', async () => {
      const childEntity = makeEntityRef(-1, 'NewAspect');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'resultField',
        value: childEntity,
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      // After return, parent can proceed to commit (a2 is terminal, field2 now has value)
      const vmCommit = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmCommit.status).toBe('pending-commit');
    });

    it('should return the child subject entity rather than a duplicate string identity', async () => {
      const { sessionId } = await runtime.init('PROC_OVERWRITE_PARENT');
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_CHILD_ENTITY',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });

      const vmAfterReturn = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAfterReturn.draftEntities).toHaveLength(1);
      expect(vmAfterReturn.draftEntities[0].uid).toBeLessThan(0);
      expect(vmAfterReturn.draftEntities[0].name).toBe('Drive Type');
    });

    it('should return values authored on an earlier child step', async () => {
      const { sessionId: multiSessionId } =
        await runtime.init('PROC_RETURN_PARENT');

      await runtime.apply(multiSessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'result',
        procedureId: 'PROC_MULTI_CHILD',
      });
      await runtime.apply(multiSessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Returned Name',
      });
      await runtime.apply(multiSessionId, { type: 'NEXT' });

      const vmAfterReturn = await runtime.apply(multiSessionId, {
        type: 'NEXT',
      });
      expect(vmAfterReturn.stack).toHaveLength(1);

      const vmPendingCommit = await runtime.apply(multiSessionId, {
        type: 'NEXT',
      });
      expect(vmPendingCommit.status).toBe('pending-commit');
    });
  });

  // -------------------------------------------------------------------------
  // BACK
  // -------------------------------------------------------------------------

  describe('BACK', () => {
    it('should retreat to previous step', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      expect(
        (await runtime.apply(sessionId, { type: 'BACK' })).activeFrame
          .currentStepId,
      ).toBe('a1');
    });

    it('should be a no-op on first step of root frame', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      const vm = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vm.activeFrame.currentStepId).toBe('a1');
      expect(vm.stack).toHaveLength(1);
    });

    it('should pop child frame on BACK from first step of child', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'field2',
        procedureId: 'PROC_B',
      });

      const vm = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vm.stack).toHaveLength(1);
      expect(vm.activeFrame.procedureId).toBe('PROC_A');
    });

    it('should preserve draft entities still referenced by step state on BACK', async () => {
      const { sessionId } = await runtime.init('PROC_E');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Centrifugal Pump',
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'supertype',
        value: makeEntityRef(730044, 'Physical Object'),
      });

      const vmAfterNext = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAfterNext.draftEntities).toHaveLength(1);
      expect(vmAfterNext.draftFacts).toHaveLength(1);

      const vmAfterBack = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vmAfterBack.activeFrame.currentStepId).toBe('e1');
      expect(vmAfterBack.draftFacts).toHaveLength(0);
      expect(vmAfterBack.draftEntities).toHaveLength(1);
    });

    it('should invalidate grandchild draft output when discarding a child frame', async () => {
      const { sessionId } = await runtime.init('PROC_PARENT');
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child',
        procedureId: 'PROC_CHILD',
      });
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'grandchild',
        procedureId: 'PROC_GRANDCHILD',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });
      const vmAfterGrandchild = await runtime.apply(sessionId, {
        type: 'NEXT',
      });
      expect(vmAfterGrandchild.draftEntities).toHaveLength(1);
      expect(vmAfterGrandchild.stack).toHaveLength(2);

      const vmAfterDiscardChild = await runtime.apply(sessionId, {
        type: 'BACK',
      });
      expect(vmAfterDiscardChild.stack).toHaveLength(1);
      expect(vmAfterDiscardChild.draftEntities).toHaveLength(0);
      expect(vmAfterDiscardChild.draftFacts).toHaveLength(0);
    });

    it('should clear later-step plain values when backing up', async () => {
      const { sessionId } = await runtime.init('PROC_F');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'first',
        value: 'one',
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'second',
        value: 'two',
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'third',
        value: 'three',
      });

      const vmAfterBack = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vmAfterBack.activeFrame.currentStepId).toBe('f2');

      await runtime.apply(sessionId, { type: 'NEXT' });
      const vmAtStepThree = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAtStepThree.activeFrame.currentStepId).toBe('f3');
      expect(vmAtStepThree.validationIssues[0].code).toBe(
        'REQUIRED_FIELD_MISSING',
      );
    });

    it('should invalidate child draft output when overwriting a returned value', async () => {
      const { sessionId } = await runtime.init('PROC_OVERWRITE_PARENT');
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_CHILD_ENTITY',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });

      const vmAfterReturn = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAfterReturn.stack).toHaveLength(1);
      expect(vmAfterReturn.draftEntities).toHaveLength(1);
      expect(vmAfterReturn.draftFacts).toHaveLength(1);

      const vmAfterOverwrite = await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'child-entity',
        value: makeEntityRef(100, 'Operating Principle'),
      });
      expect(vmAfterOverwrite.draftEntities).toHaveLength(0);
      expect(vmAfterOverwrite.draftFacts).toHaveLength(0);
    });

    it('should preserve a child subtree that is still referenced elsewhere', async () => {
      const { sessionId } = await runtime.init('PROC_PROPAGATION_PARENT');
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_CHILD_ENTITY',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'mirrored-entity',
        value: makeEntityRef(-1, 'Drive Type'),
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'child-entity',
        value: makeEntityRef(100, 'Operating Principle'),
      });

      const vmAfterOverwrite = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAfterOverwrite.status).toBe('pending-commit');
      expect(vmAfterOverwrite.draftEntities).toHaveLength(1);
      expect(vmAfterOverwrite.draftFacts).toHaveLength(1);
    });

    it('should preserve only the adopted portion of a child frame output', async () => {
      const { sessionId } = await runtime.init('PROC_MULTI_BUNDLE_PARENT');
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_MULTI_BUNDLE_CHILD',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
          extra: 'Auxiliary Aspect',
          'extra-supertype': makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });

      const vmAfterReturn = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmAfterReturn.draftEntities).toHaveLength(2);
      expect(vmAfterReturn.draftFacts).toHaveLength(2);

      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'mirrored-entity',
        value: makeEntityRef(-1, 'Drive Type'),
      });

      const vmAfterOverwrite = await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'child-entity',
        value: makeEntityRef(100, 'Operating Principle'),
      });

      expect(vmAfterOverwrite.draftEntities).toHaveLength(1);
      expect(vmAfterOverwrite.draftEntities[0].name).toBe('Drive Type');
      expect(vmAfterOverwrite.draftFacts).toHaveLength(1);
      expect(vmAfterOverwrite.draftFacts[0].lh_object_name).toBe('Drive Type');
    });
  });

  // -------------------------------------------------------------------------
  // Pending-commit lifecycle
  // -------------------------------------------------------------------------

  describe('pending-commit lifecycle', () => {
    let sessionId: string;

    beforeEach(async () => {
      const result = await runtime.init('PROC_A');
      sessionId = result.sessionId;

      // Navigate to pending-commit
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' }); // → a2
      await runtime.apply(sessionId, { type: 'NEXT' }); // → pending-commit
    });

    it('should be in pending-commit status', async () => {
      // Re-check by applying a no-op — but we can't since SCION doesn't
      // match unknown events. Instead verify from the last NEXT result.
      // Let's just use BACK to verify we were in pending-commit
      const vm = await runtime.apply(sessionId, { type: 'BACK' });
      // BACK from pending_commit returns to running at last step
      expect(vm.status).toBe('in-progress');
      expect(vm.activeFrame.currentStepId).toBe('a2');
    });

    it('should allow BACK to return to last step for revision', async () => {
      const vm = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vm.status).toBe('in-progress');
      expect(vm.activeFrame.currentStepId).toBe('a2');
    });

    it('should invalidate terminal-step facts when leaving pending-commit for revision', async () => {
      const { sessionId } = await runtime.init('PROC_COMMIT_REVISE_PARENT', {
        subject: makeEntityRef(200, 'Pump'),
      });
      await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'child-entity',
        procedureId: 'PROC_CHILD_ENTITY',
        seedContext: {
          supertype: makeEntityRef(790229, 'aspect'),
        },
      });
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'Drive Type',
      });
      await runtime.apply(sessionId, { type: 'NEXT' });

      const vmPendingCommit = await runtime.apply(sessionId, { type: 'NEXT' });
      expect(vmPendingCommit.status).toBe('pending-commit');
      expect(vmPendingCommit.draftFacts).toHaveLength(2);

      const vmAfterBack = await runtime.apply(sessionId, { type: 'BACK' });
      expect(vmAfterBack.status).toBe('in-progress');
      expect(vmAfterBack.activeFrame.currentStepId).toBe('cr1');
      expect(vmAfterBack.draftFacts).toHaveLength(1);
      expect(vmAfterBack.draftEntities).toHaveLength(1);
    });

    it('should allow ABORT from pending-commit', async () => {
      runtime.abort(sessionId);
      await expect(
        runtime.apply(sessionId, { type: 'NEXT' }),
      ).rejects.toThrow('Session not found');
    });
  });

  // -------------------------------------------------------------------------
  // Commit
  // -------------------------------------------------------------------------

  describe('commit', () => {
    it('should remove session after successful commit', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      await runtime.apply(sessionId, { type: 'NEXT' }); // → pending-commit

      const facts = await runtime.commit(sessionId, 500001, 'TestCollection');
      expect(facts).toBeDefined();

      await expect(
        runtime.apply(sessionId, { type: 'NEXT' }),
      ).rejects.toThrow('Session not found');
    });
  });

  // -------------------------------------------------------------------------
  // Abort
  // -------------------------------------------------------------------------

  describe('abort', () => {
    it('should remove session', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      runtime.abort(sessionId);
      await expect(
        runtime.apply(sessionId, { type: 'NEXT' }),
      ).rejects.toThrow('Session not found');
    });

    it('should throw for unknown session', () => {
      expect(() => runtime.abort('nonexistent')).toThrow('Session not found');
    });
  });

  // -------------------------------------------------------------------------
  // Frame stack invariants
  // -------------------------------------------------------------------------

  describe('frame stack invariants', () => {
    it('should maintain outermost-first ordering', async () => {
      const { sessionId } = await runtime.init('PROC_A');
      await runtime.apply(sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(sessionId, { type: 'NEXT' });
      const vm = await runtime.apply(sessionId, {
        type: 'PUSH_CHILD',
        fieldId: 'field2',
        procedureId: 'PROC_B',
      });
      expect(vm.stack[0].procedureId).toBe('PROC_A');
      expect(vm.stack[1].procedureId).toBe('PROC_B');
    });

    it('should correctly handle multiple unique sessions', async () => {
      const s1 = await runtime.init('PROC_A');
      const s2 = await runtime.init('PROC_A');
      expect(s1.sessionId).not.toBe(s2.sessionId);

      // Advance s1, leave s2 at start
      await runtime.apply(s1.sessionId, {
        type: 'SET_FIELD',
        fieldId: 'field1',
        value: makeEntityRef(100, 'Entity'),
      });
      await runtime.apply(s1.sessionId, { type: 'NEXT' });

      const vm1 = await runtime.apply(s1.sessionId, { type: 'BACK' });
      const vm2 = await runtime.apply(s2.sessionId, { type: 'BACK' });
      // s1 went to a2 then back to a1; s2 stayed at a1 (no-op BACK)
      expect(vm1.activeFrame.currentStepId).toBe('a1');
      expect(vm2.activeFrame.currentStepId).toBe('a1');
    });
  });
});
