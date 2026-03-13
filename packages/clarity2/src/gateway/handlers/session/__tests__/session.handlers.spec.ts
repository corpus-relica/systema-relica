import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import type { StepSpec, EntityRef, StepViewModel } from '@relica/types';

import { SessionHandlers } from '../session.handlers';
import { ModellingRuntime } from '../../../../workflow/session/modelling-runtime';
import { ProcedureRegistry } from '../../../../workflow/session/procedure-registry';
import { NullStepContextResolver } from '../../../../workflow/session/null-step-context-resolver';
import type { SemanticQueryService } from '../../../../workflow/types/session-model.types';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const STEP_1: StepSpec = {
  id: 'step-1',
  label: 'Name the kind',
  description: 'Enter a name for the new kind',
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

const STEP_2: StepSpec = {
  id: 'step-2',
  label: 'Select supertype',
  description: 'Pick a parent kind',
  createPatterns: [],
  fields: [
    {
      id: 'supertype',
      label: 'Supertype',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
  terminal: true,
};

const CHILD_STEP: StepSpec = {
  id: 'child-step',
  label: 'Define aspect',
  description: 'Pick the aspect',
  createPatterns: [],
  fields: [
    {
      id: 'aspect',
      label: 'Aspect',
      required: true,
      sources: [{ kind: 'context' }],
    },
  ],
  terminal: true,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const nullQueryService: SemanticQueryService = {
  queryCandidates: async () => [],
  directSupertypes: async () => [],
  discriminatingConceptualAspects: async () => [],
  qualifyingAspectsForSupertypeAxes: async () => [],
  candidateConceptualAspectsForNewQualification: async () => [],
};

function createRuntime(): ModellingRuntime {
  const registry = new ProcedureRegistry()
    .register('define-kind', [STEP_1, STEP_2])
    .register('define-aspect', [CHILD_STEP]);
  return new ModellingRuntime(
    registry,
    new NullStepContextResolver(),
    nullQueryService,
  );
}

function makeMockArchivistService() {
  return {
    createFactBatch: jest.fn(async (facts: any[]) => ({
      facts: facts.map((f: any, i: number) => ({
        ...f,
        fact_uid: 9000 + i,
      })),
    })) as any,
  };
}

const fakeClient = {} as any;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SessionHandlers', () => {
  let runtime: ModellingRuntime;
  let archivistService: ReturnType<typeof makeMockArchivistService>;
  let handlers: SessionHandlers;

  beforeEach(() => {
    runtime = createRuntime();
    archivistService = makeMockArchivistService();
    handlers = new SessionHandlers(runtime, archivistService as any);
  });

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------

  describe('handleSessionInit', () => {
    it('creates session and returns sessionId + viewModel', async () => {
      const result = await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as { sessionId: string; viewModel: StepViewModel };
      expect(resp.sessionId).toBeDefined();
      expect(typeof resp.sessionId).toBe('string');
      expect(resp.viewModel).toBeDefined();
      expect(resp.viewModel.currentStep.id).toBe('step-1');
    });

    it('returns error for unknown procedure', async () => {
      const result = await handlers.handleSessionInit(fakeClient, {
        procedureId: 'nonexistent',
      });

      expect(result).toHaveProperty('error');
    });
  });

  // -------------------------------------------------------------------------
  // Event — SET_FIELD
  // -------------------------------------------------------------------------

  describe('handleSessionEvent — SET_FIELD', () => {
    it('applies SET_FIELD and returns updated viewModel', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      const result = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: {
          type: 'SET_FIELD',
          fieldId: 'name',
          value: 'TestWidget',
        },
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as { sessionId: string; viewModel: StepViewModel };
      expect(resp.sessionId).toBe(init.sessionId);
      expect(resp.viewModel).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // Event — NEXT
  // -------------------------------------------------------------------------

  describe('handleSessionEvent — NEXT', () => {
    it('advances to next step', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      // Set required field first
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'TestWidget' },
      });

      const result = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as { sessionId: string; viewModel: StepViewModel };
      expect(resp.viewModel.currentStep.id).toBe('step-2');
    });
  });

  // -------------------------------------------------------------------------
  // Event — PUSH_CHILD
  // -------------------------------------------------------------------------

  describe('handleSessionEvent — PUSH_CHILD', () => {
    it('enters child procedure', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      // Navigate to step-2 first
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'TestWidget' },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });

      // Push child
      const result = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: {
          type: 'PUSH_CHILD',
          fieldId: 'supertype',
          procedureId: 'define-aspect',
        },
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as { sessionId: string; viewModel: StepViewModel };
      // Active frame should now be the child procedure
      expect(resp.viewModel.currentStep.id).toBe('child-step');
      expect(resp.viewModel.stack.length).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // Commit
  // -------------------------------------------------------------------------

  describe('handleSessionCommit', () => {
    it('calls createFactBatch with mapped facts', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      // Navigate through both steps
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'TestWidget' },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: {
          type: 'SET_FIELD',
          fieldId: 'supertype',
          value: { uid: 730044, name: 'Physical Object', isDraft: false },
        },
      });

      const result = await handlers.handleSessionCommit(fakeClient, {
        sessionId: init.sessionId,
        collectionUid: 500001,
        collectionName: 'Test Collection',
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as {
        sessionId: string;
        persistedFacts: any[];
      };
      expect(resp.sessionId).toBe(init.sessionId);
      // createFactBatch was called (may have 0 facts if createPatterns are empty in test fixtures)
      expect(archivistService.createFactBatch).toHaveBeenCalled();
    });

    it('keeps the session alive when persistence fails', async () => {
      archivistService.createFactBatch.mockRejectedValueOnce(
        new Error('persist failed'),
      );

      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'TestWidget' },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: {
          type: 'SET_FIELD',
          fieldId: 'supertype',
          value: { uid: 730044, name: 'Physical Object', isDraft: false },
        },
      });
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });

      const failedCommit = await handlers.handleSessionCommit(fakeClient, {
        sessionId: init.sessionId,
        collectionUid: 500001,
        collectionName: 'Test Collection',
      });
      expect(failedCommit).toHaveProperty('error');

      const followUp = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'BACK' },
      });
      expect(followUp).not.toHaveProperty('error');
      expect(
        (followUp as { viewModel: StepViewModel }).viewModel.currentStep.id,
      ).toBe('step-2');
    });
  });

  // -------------------------------------------------------------------------
  // Abort
  // -------------------------------------------------------------------------

  describe('handleSessionAbort', () => {
    it('cleans up the session', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      const result = await handlers.handleSessionAbort(fakeClient, {
        sessionId: init.sessionId,
      });

      expect(result).not.toHaveProperty('error');
      const resp = result as { sessionId: string };
      expect(resp.sessionId).toBe(init.sessionId);

      // Session should be gone — subsequent event should error
      const eventResult = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });
      expect(eventResult).toHaveProperty('error');
    });
  });

  // -------------------------------------------------------------------------
  // Error handling
  // -------------------------------------------------------------------------

  describe('error handling', () => {
    it('returns error for unknown sessionId on event', async () => {
      const result = await handlers.handleSessionEvent(fakeClient, {
        sessionId: 'nonexistent-session-id',
        event: { type: 'NEXT' },
      });

      expect(result).toHaveProperty('error');
    });

    it('returns error for unknown sessionId on commit', async () => {
      const result = await handlers.handleSessionCommit(fakeClient, {
        sessionId: 'nonexistent-session-id',
        collectionUid: 500001,
        collectionName: 'Test',
      });

      expect(result).toHaveProperty('error');
    });

    it('returns error for unknown sessionId on abort', async () => {
      const result = await handlers.handleSessionAbort(fakeClient, {
        sessionId: 'nonexistent-session-id',
      });

      expect(result).toHaveProperty('error');
    });
  });
});
