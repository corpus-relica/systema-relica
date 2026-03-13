import { describe, it, expect } from '@jest/globals';
import {
  ClarityActions,
  SessionActions,
} from '../clarity';
import type {
  ClientSessionEvent,
  SessionEvent,
  SetFieldEvent,
  PushChildEvent,
  ReturnEvent,
  SessionInitRequest,
  SessionInitResponse,
  SessionEventRequest,
  SessionEventResponse,
  SessionCommitRequest,
  SessionCommitResponse,
  SessionAbortRequest,
  SessionAbortResponse,
} from '../clarity/session-events';
import type {
  EntityRef,
  StepViewModel,
  FrameSummary,
  FieldSpec,
  StepSpec,
  DraftFact,
  DraftEntity,
} from '@relica/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntityRef(overrides: Partial<EntityRef> = {}): EntityRef {
  return { uid: 100, name: 'Test Entity', isDraft: false, ...overrides };
}

function makeFrameSummary(overrides: Partial<FrameSummary> = {}): FrameSummary {
  return {
    frameId: 'frame-1',
    procedureId: 'DNKPO',
    currentStepId: 'step-1',
    label: 'Define New Kind of Physical Object',
    ...overrides,
  };
}

function makeStepSpec(overrides: Partial<StepSpec> = {}): StepSpec {
  return {
    id: 'step-1',
    label: 'Base Definition',
    description: 'Define the base concept',
    fields: [],
    createPatterns: [],
    ...overrides,
  };
}

function makeStepViewModel(
  overrides: Partial<StepViewModel> = {},
): StepViewModel {
  const frame = makeFrameSummary();
  return {
    sessionId: 'session-123',
    stack: [frame],
    activeFrame: frame,
    currentStep: makeStepSpec(),
    resolvedFields: [],
    isTerminalStep: false,
    draftFacts: [],
    draftEntities: [],
    validationIssues: [],
    status: 'in-progress',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Clarity Session Contracts', () => {
  // -------------------------------------------------------------------------
  // Action constants
  // -------------------------------------------------------------------------

  describe('SessionActions constants', () => {
    it('should define all session action constants', () => {
      expect(SessionActions.INIT).toBe('modelling/session-init');
      expect(SessionActions.EVENT).toBe('modelling/session-event');
      expect(SessionActions.STATE).toBe('modelling/session-state');
      expect(SessionActions.COMMIT).toBe('modelling/session-commit');
      expect(SessionActions.ABORT).toBe('modelling/session-abort');
    });

    it('should mirror SESSION_* constants in ClarityActions', () => {
      expect(ClarityActions.SESSION_INIT).toBe(SessionActions.INIT);
      expect(ClarityActions.SESSION_EVENT).toBe(SessionActions.EVENT);
      expect(ClarityActions.SESSION_STATE).toBe(SessionActions.STATE);
      expect(ClarityActions.SESSION_COMMIT).toBe(SessionActions.COMMIT);
      expect(ClarityActions.SESSION_ABORT).toBe(SessionActions.ABORT);
    });
  });

  // -------------------------------------------------------------------------
  // SessionEvent discriminated union
  // -------------------------------------------------------------------------

  describe('SessionEvent discriminated union', () => {
    it('should accept SET_FIELD with EntityRef value', () => {
      const event: SessionEvent = {
        type: 'SET_FIELD',
        fieldId: 'supertype',
        value: makeEntityRef({ uid: 730044, name: 'Physical Object' }),
      };
      expect(event.type).toBe('SET_FIELD');
      expect((event as SetFieldEvent).fieldId).toBe('supertype');
    });

    it('should accept SET_FIELD with string value', () => {
      const event: SessionEvent = {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: 'TestWidget',
      };
      expect(event.type).toBe('SET_FIELD');
    });

    it('should accept SET_FIELD with null value (clear)', () => {
      const event: SessionEvent = {
        type: 'SET_FIELD',
        fieldId: 'name',
        value: null,
      };
      expect((event as SetFieldEvent).value).toBeNull();
    });

    it('should accept NEXT event', () => {
      const event: SessionEvent = { type: 'NEXT' };
      expect(event.type).toBe('NEXT');
    });

    it('should accept SKIP event', () => {
      const event: SessionEvent = { type: 'SKIP' };
      expect(event.type).toBe('SKIP');
    });

    it('should accept PUSH_CHILD event', () => {
      const event: SessionEvent = {
        type: 'PUSH_CHILD',
        fieldId: 'qualitative-aspect',
        procedureId: 'DNQualAsp',
      };
      expect(event.type).toBe('PUSH_CHILD');
      expect((event as PushChildEvent).procedureId).toBe('DNQualAsp');
    });

    it('should accept PUSH_CHILD with seed context', () => {
      const event: SessionEvent = {
        type: 'PUSH_CHILD',
        fieldId: 'qualitative-aspect',
        procedureId: 'DNQualAsp',
        seedContext: {
          supertype: makeEntityRef({ uid: 790229, name: 'aspect' }),
        },
      };
      expect((event as PushChildEvent).seedContext).toBeDefined();
    });

    it('should accept RETURN event with value', () => {
      const event: SessionEvent = {
        type: 'RETURN',
        childFrameId: 'child-frame-1',
        returnValue: makeEntityRef({ uid: -1, name: 'red', isDraft: true }),
      };
      expect(event.type).toBe('RETURN');
      expect((event as ReturnEvent).returnValue?.isDraft).toBe(true);
    });

    it('should accept RETURN event with null (cancelled child)', () => {
      const event: SessionEvent = {
        type: 'RETURN',
        childFrameId: 'child-frame-1',
        returnValue: null,
      };
      expect((event as ReturnEvent).returnValue).toBeNull();
    });

    it('should accept BACK event', () => {
      const event: SessionEvent = { type: 'BACK' };
      expect(event.type).toBe('BACK');
    });

    it('should discriminate event types at runtime', () => {
      const events: SessionEvent[] = [
        { type: 'SET_FIELD', fieldId: 'name', value: 'test' },
        { type: 'NEXT' },
        { type: 'SKIP' },
        { type: 'PUSH_CHILD', fieldId: 'f', procedureId: 'p' },
        { type: 'RETURN', childFrameId: 'c', returnValue: null },
        { type: 'BACK' },
      ];

      const types = events.map((e) => e.type);
      expect(types).toEqual([
        'SET_FIELD',
        'NEXT',
        'SKIP',
        'PUSH_CHILD',
        'RETURN',
        'BACK',
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // ClientSessionEvent vs SessionEvent boundary
  // -------------------------------------------------------------------------

  describe('ClientSessionEvent excludes RETURN', () => {
    it('should accept all client-sent event types', () => {
      const events: ClientSessionEvent[] = [
        { type: 'SET_FIELD', fieldId: 'name', value: 'test' },
        { type: 'NEXT' },
        { type: 'SKIP' },
        { type: 'PUSH_CHILD', fieldId: 'f', procedureId: 'p' },
        { type: 'BACK' },
      ];
      expect(events).toHaveLength(5);
    });

    it('should use ClientSessionEvent in SessionEventRequest', () => {
      const req: SessionEventRequest = {
        sessionId: 'session-123',
        event: { type: 'PUSH_CHILD', fieldId: 'f', procedureId: 'p' },
      };
      // RETURN is not assignable to ClientSessionEvent — enforced at compile time
      expect(req.event.type).toBe('PUSH_CHILD');
    });

    it('should still allow RETURN in full SessionEvent union', () => {
      const event: SessionEvent = {
        type: 'RETURN',
        childFrameId: 'c',
        returnValue: null,
      };
      expect(event.type).toBe('RETURN');
    });
  });

  // -------------------------------------------------------------------------
  // Wire-format request / response shapes
  // -------------------------------------------------------------------------

  describe('SessionInitRequest / Response', () => {
    it('should accept init request with procedureId only', () => {
      const req: SessionInitRequest = { procedureId: 'DNKPO' };
      expect(req.procedureId).toBe('DNKPO');
      expect(req.initialContext).toBeUndefined();
    });

    it('should accept init request with initial context', () => {
      const req: SessionInitRequest = {
        procedureId: 'DNKPO',
        initialContext: {
          supertype: makeEntityRef({ uid: 730044, name: 'Physical Object' }),
        },
      };
      expect(req.initialContext).toBeDefined();
    });

    it('should structure init response', () => {
      const res: SessionInitResponse = {
        sessionId: 'session-123',
        viewModel: makeStepViewModel(),
      };
      expect(res.sessionId).toBe('session-123');
      expect(res.viewModel.status).toBe('in-progress');
    });
  });

  describe('SessionEventRequest / Response', () => {
    it('should wrap a session event with session ID', () => {
      const req: SessionEventRequest = {
        sessionId: 'session-123',
        event: { type: 'NEXT' },
      };
      expect(req.sessionId).toBe('session-123');
      expect(req.event.type).toBe('NEXT');
    });

    it('should structure event response with updated view model', () => {
      const res: SessionEventResponse = {
        sessionId: 'session-123',
        viewModel: makeStepViewModel({
          currentStep: makeStepSpec({ id: 'step-2', label: 'Synonyms' }),
        }),
      };
      expect(res.viewModel.currentStep.id).toBe('step-2');
    });
  });

  describe('SessionCommitRequest / Response', () => {
    it('should accept commit request with collection', () => {
      const req: SessionCommitRequest = {
        sessionId: 'session-123',
        collectionUid: 500001,
        collectionName: 'My Collection',
      };
      expect(req.collectionUid).toBe(500001);
    });

    it('should structure successful commit response', () => {
      const res: SessionCommitResponse = {
        sessionId: 'session-123',
        persistedFacts: [
          {
            fact_uid: 1,
            lh_object_uid: 100,
            rel_type_uid: 1146,
            rh_object_uid: 730044,
          },
        ],
      };
      expect(res.persistedFacts).toHaveLength(1);
      expect(res.error).toBeUndefined();
    });

    it('should structure failed commit response', () => {
      const res: SessionCommitResponse = {
        sessionId: 'session-123',
        persistedFacts: [],
        error: 'Database connection failed',
      };
      expect(res.error).toBeDefined();
    });
  });

  describe('SessionAbortRequest / Response', () => {
    it('should accept abort request', () => {
      const req: SessionAbortRequest = { sessionId: 'session-123' };
      expect(req.sessionId).toBe('session-123');
    });

    it('should structure abort response', () => {
      const res: SessionAbortResponse = { sessionId: 'session-123' };
      expect(res.sessionId).toBe('session-123');
    });
  });

  // -------------------------------------------------------------------------
  // Type compatibility
  // -------------------------------------------------------------------------

  describe('Type compatibility', () => {
    it('should embed FrameSummary in StepViewModel stack', () => {
      const parent = makeFrameSummary({ frameId: 'root', procedureId: 'DNKPO' });
      const child = makeFrameSummary({
        frameId: 'child',
        procedureId: 'DNQualAsp',
        label: 'Define Qualitative Aspect',
      });

      const vm = makeStepViewModel({
        stack: [parent, child],
        activeFrame: child,
      });

      expect(vm.stack).toHaveLength(2);
      expect(vm.stack[0].procedureId).toBe('DNKPO');
      expect(vm.activeFrame.procedureId).toBe('DNQualAsp');
    });

    it('should support multi-source FieldSpec', () => {
      const field: FieldSpec = {
        id: 'qualitative-aspect',
        label: 'Distinguishing Qualitative Aspect',
        required: true,
        sources: [
          { kind: 'knowledge-graph', gelQuery: '? is a specialization of qualitative aspect', matchVar: 1 },
          { kind: 'child-procedure', procedureId: 'DNQualAsp', returnField: 'result' },
        ],
      };
      expect(field.sources).toHaveLength(2);
      expect(field.sources[0].kind).toBe('knowledge-graph');
      expect(field.sources[1].kind).toBe('child-procedure');
    });

    it('should support single-source FieldSpec', () => {
      const field: FieldSpec = {
        id: 'name',
        label: 'Name',
        required: true,
        sources: [{ kind: 'context' }],
      };
      expect(field.sources).toHaveLength(1);
    });

    it('should include draft entities and facts in view model', () => {
      const entity: DraftEntity = {
        uid: -1,
        name: 'TestWidget',
        classificationRelUid: 1146,
        supertypeUid: 730044,
        createdByFrameId: 'frame-1',
      };

      const fact: DraftFact = {
        draftId: 'draft-fact-1',
        lh_object_uid: -1,
        lh_object_name: 'TestWidget',
        rel_type_uid: 1146,
        rel_type_name: 'is a specialization of',
        rh_object_uid: 730044,
        rh_object_name: 'Physical Object',
        createdByFrameId: 'frame-1',
      };

      const vm = makeStepViewModel({
        draftEntities: [entity],
        draftFacts: [fact],
      });

      expect(vm.draftEntities).toHaveLength(1);
      expect(vm.draftFacts).toHaveLength(1);
      expect(vm.draftEntities[0].createdByFrameId).toBe('frame-1');
    });
  });
});
