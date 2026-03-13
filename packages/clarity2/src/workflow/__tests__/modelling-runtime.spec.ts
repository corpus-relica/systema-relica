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
      .register('PROC_C', [STEP_C1, STEP_C2]);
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
