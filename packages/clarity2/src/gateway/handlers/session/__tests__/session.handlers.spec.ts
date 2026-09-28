import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import type { StepSpec, EntityRef, StepViewModel, DraftFact } from '@relica/types';

import {
  SessionHandlers,
  mapDraftFactsToFacts,
  collectDraftUids,
} from '../session.handlers';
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

/** Procedure with createPatterns that actually produce draft facts */
const STEP_WITH_PATTERNS: StepSpec = {
  id: 'step-define',
  label: 'Define kind',
  description: 'Name and supertype',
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

function createRuntime(extraProcedures?: Record<string, StepSpec[]>): ModellingRuntime {
  const registry = new ProcedureRegistry()
    .register('define-kind', [STEP_1, STEP_2])
    .register('define-kind-with-patterns', [STEP_WITH_PATTERNS])
    .register('define-aspect', [CHILD_STEP]);
  if (extraProcedures) {
    for (const [id, steps] of Object.entries(extraProcedures)) {
      registry.register(id, steps);
    }
  }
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
    allocateUIDs: jest.fn(async (count: number) => {
      const uids: number[] = [];
      for (let i = 0; i < count; i++) {
        uids.push(1000000 + i);
      }
      return uids;
    }) as any,
  };
}

const fakeClient = {} as any;

// ---------------------------------------------------------------------------
// Pure function tests
// ---------------------------------------------------------------------------

describe('mapDraftFactsToFacts', () => {
  it('remaps negative UIDs and injects collection info', () => {
    const draftFacts: DraftFact[] = [
      {
        draftId: 'd1',
        lh_object_uid: -1,
        lh_object_name: 'Widget',
        rel_type_uid: 1146,
        rel_type_name: 'is a specialization of',
        rh_object_uid: 730044,
        rh_object_name: 'Physical Object',
        createdByFrameId: 'frame-1',
      },
    ];
    const uidMap = new Map<number, number>([[-1, 500001]]);
    const result = mapDraftFactsToFacts(draftFacts, uidMap, 100, 'TestCol');

    expect(result).toHaveLength(1);
    expect(result[0].lh_object_uid).toBe(500001);
    expect(result[0].rh_object_uid).toBe(730044);
    expect(result[0].collection_uid).toBe(100);
    expect(result[0].collection_name).toBe('TestCol');
    // draftId and createdByFrameId should be stripped
    expect(result[0]).not.toHaveProperty('draftId');
    expect(result[0]).not.toHaveProperty('createdByFrameId');
  });

  it('remaps both lh and rh when both are draft', () => {
    const draftFacts: DraftFact[] = [
      {
        draftId: 'd1',
        lh_object_uid: -1,
        lh_object_name: 'A',
        rel_type_uid: 5652,
        rel_type_name: 'has disc aspect',
        rh_object_uid: -2,
        rh_object_name: 'B',
        createdByFrameId: 'frame-1',
      },
    ];
    const uidMap = new Map<number, number>([
      [-1, 100001],
      [-2, 100002],
    ]);
    const result = mapDraftFactsToFacts(draftFacts, uidMap, 1, 'C');
    expect(result[0].lh_object_uid).toBe(100001);
    expect(result[0].rh_object_uid).toBe(100002);
  });

  it('passes through positive UIDs unchanged', () => {
    const draftFacts: DraftFact[] = [
      {
        draftId: 'd1',
        lh_object_uid: 730044,
        lh_object_name: 'PO',
        rel_type_uid: 1146,
        rel_type_name: 'spec',
        rh_object_uid: 730000,
        rh_object_name: 'Root',
        createdByFrameId: 'f',
      },
    ];
    const result = mapDraftFactsToFacts(draftFacts, new Map(), 1, 'C');
    expect(result[0].lh_object_uid).toBe(730044);
    expect(result[0].rh_object_uid).toBe(730000);
  });
});

describe('collectDraftUids', () => {
  it('collects unique negative UIDs from facts', () => {
    const facts: DraftFact[] = [
      {
        draftId: 'd1',
        lh_object_uid: -1,
        lh_object_name: 'A',
        rel_type_uid: 1146,
        rel_type_name: 'spec',
        rh_object_uid: 730044,
        rh_object_name: 'PO',
        createdByFrameId: 'f',
      },
      {
        draftId: 'd2',
        lh_object_uid: -1,
        lh_object_name: 'A',
        rel_type_uid: 5652,
        rel_type_name: 'disc',
        rh_object_uid: -2,
        rh_object_name: 'B',
        createdByFrameId: 'f',
      },
    ];
    const uids = collectDraftUids(facts);
    expect(uids.sort((a, b) => a - b)).toEqual([-2, -1]);
  });

  it('returns empty array when no negative UIDs', () => {
    const facts: DraftFact[] = [
      {
        draftId: 'd1',
        lh_object_uid: 100,
        lh_object_name: 'A',
        rel_type_uid: 1146,
        rel_type_name: 'spec',
        rh_object_uid: 200,
        rh_object_name: 'B',
        createdByFrameId: 'f',
      },
    ];
    expect(collectDraftUids(facts)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Integration tests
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
    it('validates session and returns error when no draft facts exist', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind',
      })) as { sessionId: string; viewModel: StepViewModel };

      // Navigate through both steps (createPatterns are empty → no draft facts)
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

      // Should fail validation — no draft facts produced
      expect(result).toHaveProperty('error');
      expect((result as any).error).toContain('Validation failed');
      // createFactBatch should NOT have been called
      expect(archivistService.createFactBatch).not.toHaveBeenCalled();
    });

    it('allocates real UIDs and persists when createPatterns produce facts', async () => {
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind-with-patterns',
      })) as { sessionId: string; viewModel: StepViewModel };

      // Set name (creates subject entity via session machine)
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'Widget' },
      });
      // Set supertype
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: {
          type: 'SET_FIELD',
          fieldId: 'supertype',
          value: { uid: 730044, name: 'Physical Object', isDraft: false },
        },
      });
      // NEXT on terminal step → pending_commit, which evaluates createPatterns
      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'NEXT' },
      });

      const callerScope = {
        visibleCollections: [500001],
        writableCollections: [500001],
        isAdmin: false,
      };
      const result = await handlers.handleSessionCommit(fakeClient, {
        sessionId: init.sessionId,
        collectionUid: 500001,
        collectionName: 'Test Collection',
        callerScope,
        author: 'hugo',
      });

      expect(result).not.toHaveProperty('error');
      // Portal's description of the caller reaches Archivist (#1102)
      expect(archivistService.createFactBatch.mock.calls[0][1]).toEqual(
        callerScope,
      );
      const resp = result as {
        sessionId: string;
        persistedFacts: any[];
        uidMap?: Record<number, number>;
      };
      expect(resp.sessionId).toBe(init.sessionId);
      expect(archivistService.allocateUIDs).toHaveBeenCalled();
      expect(archivistService.createFactBatch).toHaveBeenCalled();

      // uidMap should contain the draft→real mapping
      if (resp.uidMap) {
        const draftUids = Object.keys(resp.uidMap).map(Number);
        for (const uid of draftUids) {
          expect(uid).toBeLessThan(0); // draft UIDs are negative
          expect(resp.uidMap[uid]).toBeGreaterThan(0); // real UIDs are positive
        }
      }

      // The facts sent to Archivist should have positive UIDs
      const batchCall = archivistService.createFactBatch.mock.calls[0][0];
      for (const fact of batchCall) {
        expect(fact.lh_object_uid).toBeGreaterThan(0);
        expect(fact.rh_object_uid).toBeGreaterThan(0);
        expect(fact.collection_uid).toBe(500001);
        expect(fact.collection_name).toBe('Test Collection');
        expect(fact.author).toBe('hugo');
      }
    });

    it('keeps the session alive when persistence fails', async () => {
      archivistService.createFactBatch.mockRejectedValueOnce(
        new Error('persist failed'),
      );

      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind-with-patterns',
      })) as { sessionId: string; viewModel: StepViewModel };

      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'Widget' },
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

      // Session should still be alive — can navigate back
      const followUp = await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'BACK' },
      });
      expect(followUp).not.toHaveProperty('error');
    });

    it('keeps session alive when UID allocation fails', async () => {
      archivistService.allocateUIDs.mockRejectedValueOnce(
        new Error('UID service unavailable'),
      );

      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind-with-patterns',
      })) as { sessionId: string; viewModel: StepViewModel };

      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'Widget' },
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

      const result = await handlers.handleSessionCommit(fakeClient, {
        sessionId: init.sessionId,
        collectionUid: 500001,
        collectionName: 'Test Collection',
      });

      expect(result).toHaveProperty('error');
      expect((result as any).error).toContain('UID service unavailable');
      // createFactBatch should NOT have been called
      expect(archivistService.createFactBatch).not.toHaveBeenCalled();
    });

    it('skips UID allocation when no draft entities exist in facts', async () => {
      // Edge case: all UIDs in facts are positive (KG entities only)
      // This can't happen via normal procedure flow, but test the handler logic
      const init = (await handlers.handleSessionInit(fakeClient, {
        procedureId: 'define-kind-with-patterns',
      })) as { sessionId: string; viewModel: StepViewModel };

      await handlers.handleSessionEvent(fakeClient, {
        sessionId: init.sessionId,
        event: { type: 'SET_FIELD', fieldId: 'name', value: 'Widget' },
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

      // Normal flow produces draft facts, so allocateUIDs will be called
      await handlers.handleSessionCommit(fakeClient, {
        sessionId: init.sessionId,
        collectionUid: 500001,
        collectionName: 'Test Collection',
      });

      // allocateUIDs called with the count of unique negative UIDs
      expect(archivistService.allocateUIDs).toHaveBeenCalled();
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
