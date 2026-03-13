import type { EntityRef, StepSpec, OptionRef, FieldSpec } from '@relica/types';
import type {
  ProcedureFrame,
  SemanticQueryService,
} from '../types/session-model.types';
import { StepContextResolverImpl } from '../session/step-context-resolver';
import { DraftModelSession } from '../session/draft-model-session';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function entity(uid: number, name: string, isDraft = false): EntityRef {
  return { uid, name, isDraft };
}

function optionRef(
  uid: number,
  name: string,
  source: 'kg' | 'draft',
): OptionRef {
  return { uid, name, isDraft: source === 'draft', source };
}

function makeFrame(
  overrides: Partial<ProcedureFrame> = {},
): ProcedureFrame {
  return {
    frameId: 'frame-1',
    procedureId: 'PROC_A',
    currentStepId: 'step-1',
    fieldValues: {},
    validationIssues: [],
    ...overrides,
  };
}

function makeStep(overrides: Partial<StepSpec> = {}): StepSpec {
  return {
    id: 'step-1',
    label: 'Test Step',
    description: 'A test step',
    fields: [],
    createPatterns: [],
    ...overrides,
  };
}

function makeField(overrides: Partial<FieldSpec> = {}): FieldSpec {
  return {
    id: 'field-1',
    label: 'Test Field',
    required: false,
    sources: [],
    ...overrides,
  };
}

/** A query service that returns configurable results per gelQuery */
function mockQueryService(
  candidateMap: Record<string, OptionRef[]> = {},
): SemanticQueryService {
  return {
    queryCandidates: async (gelQuery) => candidateMap[gelQuery] ?? [],
    directSupertypes: async () => [],
    discriminatingConceptualAspects: async () => [],
    qualifyingAspectsForSupertypeAxes: async () => [],
    candidateConceptualAspectsForNewQualification: async () => [],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('StepContextResolverImpl', () => {
  const resolver = new StepContextResolverImpl();

  // -------------------------------------------------------------------------
  // Basic view model construction
  // -------------------------------------------------------------------------

  describe('basic view model construction', () => {
    it('should build a StepViewModel with correct session and frame info', async () => {
      const session = new DraftModelSession('sess-1');
      const frame = makeFrame();
      const step = makeStep();

      const vm = await resolver.resolve(
        [frame],
        step,
        session,
        mockQueryService(),
      );

      expect(vm.sessionId).toBe('sess-1');
      expect(vm.stack).toHaveLength(1);
      expect(vm.activeFrame.frameId).toBe('frame-1');
      expect(vm.activeFrame.procedureId).toBe('PROC_A');
      expect(vm.currentStep.id).toBe('step-1');
      expect(vm.status).toBe('in-progress');
      expect(vm.resolvedFields).toHaveLength(0);
    });

    it('should include draftFacts and draftEntities from session', async () => {
      const session = new DraftModelSession('sess-1');
      session.addEntity({
        uid: -1,
        name: 'Draft Entity',
        classificationRelUid: 1146,
        supertypeUid: 100,
        createdByFrameId: 'frame-1',
      });
      session.addFacts([
        {
          draftId: 'df-1',
          lh_object_uid: -1,
          lh_object_name: 'Draft Entity',
          rel_type_uid: 1146,
          rel_type_name: 'specialization',
          rh_object_uid: 100,
          rh_object_name: 'Pump',
          createdByFrameId: 'frame-1',
        },
      ]);

      const vm = await resolver.resolve(
        [makeFrame()],
        makeStep(),
        session,
        mockQueryService(),
      );

      expect(vm.draftEntities).toHaveLength(1);
      expect(vm.draftFacts).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // Multi-frame stack
  // -------------------------------------------------------------------------

  describe('multi-frame stack', () => {
    it('should reflect full stack as FrameSummary[] outermost first', async () => {
      const parent = makeFrame({ frameId: 'parent', procedureId: 'DNKPO' });
      const child = makeFrame({ frameId: 'child', procedureId: 'DNQualAsp' });
      const session = new DraftModelSession();

      const vm = await resolver.resolve(
        [parent, child],
        makeStep(),
        session,
        mockQueryService(),
      );

      expect(vm.stack).toHaveLength(2);
      expect(vm.stack[0].frameId).toBe('parent');
      expect(vm.stack[1].frameId).toBe('child');
      expect(vm.activeFrame.frameId).toBe('child');
    });
  });

  // -------------------------------------------------------------------------
  // Field resolution by source kind
  // -------------------------------------------------------------------------

  describe('context source', () => {
    it('should produce no candidates for context fields', async () => {
      const frame = makeFrame({
        fieldValues: {
          name: { value: 'Centrifugal Pump' },
        },
      });
      const step = makeStep({
        fields: [
          makeField({
            id: 'name',
            sources: [{ kind: 'context' }],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [frame],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields).toHaveLength(1);
      expect(vm.resolvedFields[0].currentValue).toBe('Centrifugal Pump');
      expect(vm.resolvedFields[0].candidates).toHaveLength(0);
    });
  });

  describe('knowledge-graph source', () => {
    it('should return empty candidates (frontend handles KG search)', async () => {
      const step = makeStep({
        fields: [
          makeField({
            id: 'supertype',
            sources: [
              {
                kind: 'knowledge-graph',
                gelQuery: '?1 > 1146 > ?2',
                matchVar: 2,
              },
            ],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields).toHaveLength(1);
      // KG candidates are deferred to frontend search — resolver returns empty
      expect(vm.resolvedFields[0].candidates).toHaveLength(0);
    });
  });

  describe('draft source', () => {
    it('should return all draft entities as candidates', async () => {
      const session = new DraftModelSession();
      session.addEntity({
        uid: -1,
        name: 'Draft Pump',
        classificationRelUid: 1146,
        supertypeUid: 100,
        createdByFrameId: 'frame-1',
      });
      session.addEntity({
        uid: -2,
        name: 'Draft Valve',
        classificationRelUid: 1146,
        supertypeUid: 200,
        createdByFrameId: 'frame-1',
      });

      const step = makeStep({
        fields: [
          makeField({
            id: 'pick-entity',
            sources: [{ kind: 'draft' }],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        session,
        mockQueryService(),
      );

      expect(vm.resolvedFields[0].candidates).toHaveLength(2);
      expect(vm.resolvedFields[0].candidates[0]).toMatchObject({
        uid: -1,
        name: 'Draft Pump',
        source: 'draft',
        isDraft: true,
      });
    });
  });

  describe('child-procedure source', () => {
    it('should produce no candidates', async () => {
      const step = makeStep({
        fields: [
          makeField({
            id: 'qual-aspect',
            sources: [
              {
                kind: 'child-procedure',
                procedureId: 'DNQualAsp',
                returnField: 'name',
              },
            ],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields[0].candidates).toHaveLength(0);
    });
  });

  describe('mixed sources', () => {
    it('should return empty for kg + child-procedure (frontend handles KG)', async () => {
      const step = makeStep({
        fields: [
          makeField({
            id: 'qual-aspect',
            sources: [
              {
                kind: 'knowledge-graph',
                gelQuery: '?1 > 1726 > 500',
                matchVar: 1,
              },
              {
                kind: 'child-procedure',
                procedureId: 'DNQualAsp',
                returnField: 'name',
              },
            ],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      // Both KG (deferred) and child-procedure (no candidates) return empty
      expect(vm.resolvedFields[0].candidates).toHaveLength(0);
    });
  });

  describe('purpose-specific semantic queries', () => {
    it('should use qualifyingAspectsForSupertypeAxes for DNKPO qualitative aspect', async () => {
      const session = new DraftModelSession();
      const frame = makeFrame({
        currentStepId: 'dnkpo-qualitative-aspect',
        subject: entity(-1, 'Centrifugal Pump', true),
      });
      const step = makeStep({
        id: 'dnkpo-qualitative-aspect',
        fields: [
          makeField({
            id: 'qualitative-aspect',
            sources: [
              {
                kind: 'knowledge-graph',
                gelQuery: '?1 > 1726 > ?2',
                matchVar: 1,
              },
            ],
          }),
        ],
      });

      const queryService = {
        queryCandidates: async () => [optionRef(1, 'Generic', 'kg')],
        directSupertypes: async () => [],
        discriminatingConceptualAspects: async () => [],
        qualifyingAspectsForSupertypeAxes: async () => [
          optionRef(-2, 'Magnetic Drive', 'draft'),
        ],
        candidateConceptualAspectsForNewQualification: async () => [],
      } satisfies SemanticQueryService;

      const vm = await resolver.resolve([frame], step, session, queryService);
      expect(vm.resolvedFields[0].candidates).toEqual([
        optionRef(-2, 'Magnetic Drive', 'draft'),
      ]);
    });

    it('should use candidateConceptualAspectsForNewQualification for DNQualAsp', async () => {
      const session = new DraftModelSession();
      const frame = makeFrame({
        currentStepId: 'dnqualasp-define',
        invocation: {
          parentSubject: entity(-1, 'Centrifugal Pump', true),
        },
      });
      const step = makeStep({
        id: 'dnqualasp-define',
        fields: [
          makeField({
            id: 'conceptual-aspect',
            sources: [
              {
                kind: 'knowledge-graph',
                gelQuery: '?1 > 5652 > ?2',
                matchVar: 2,
              },
            ],
          }),
        ],
      });

      const queryService = {
        queryCandidates: async () => [optionRef(1, 'Generic', 'kg')],
        directSupertypes: async () => [],
        discriminatingConceptualAspects: async () => [],
        qualifyingAspectsForSupertypeAxes: async () => [],
        candidateConceptualAspectsForNewQualification: async () => [
          optionRef(200, 'Drive Type', 'kg'),
        ],
      } satisfies SemanticQueryService;

      const vm = await resolver.resolve([frame], step, session, queryService);
      expect(vm.resolvedFields[0].candidates).toEqual([
        optionRef(200, 'Drive Type', 'kg'),
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Value reconstruction on re-entry (BACK navigation)
  // -------------------------------------------------------------------------

  describe('value reconstruction', () => {
    it('should read currentValue from frame fieldValues', async () => {
      const pumpRef = entity(100, 'Pump');
      const frame = makeFrame({
        fieldValues: {
          supertype: { value: pumpRef },
        },
      });
      const step = makeStep({
        fields: [
          makeField({
            id: 'supertype',
            sources: [
              {
                kind: 'knowledge-graph',
                gelQuery: '?1 > 1146 > ?2',
                matchVar: 2,
              },
            ],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [frame],
        step,
        new DraftModelSession(),
        mockQueryService({
          '?1 > 1146 > ?2': [optionRef(100, 'Pump', 'kg')],
        }),
      );

      expect(vm.resolvedFields[0].currentValue).toEqual(pumpRef);
    });

    it('should show null for fields without a stored value', async () => {
      const step = makeStep({
        fields: [
          makeField({
            id: 'supertype',
            sources: [{ kind: 'knowledge-graph', gelQuery: 'q', matchVar: 1 }],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields[0].currentValue).toBeNull();
    });

    it('should reconstruct string values', async () => {
      const frame = makeFrame({
        fieldValues: {
          name: { value: 'Centrifugal Pump' },
        },
      });
      const step = makeStep({
        fields: [
          makeField({
            id: 'name',
            sources: [{ kind: 'context' }],
          }),
        ],
      });

      const vm = await resolver.resolve(
        [frame],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields[0].currentValue).toBe('Centrifugal Pump');
    });
  });

  // -------------------------------------------------------------------------
  // Validation propagation
  // -------------------------------------------------------------------------

  describe('validation propagation', () => {
    it('should propagate field-level validation issues', async () => {
      const frame = makeFrame({
        validationIssues: [
          {
            severity: 'error',
            fieldId: 'supertype',
            code: 'REQUIRED_FIELD_MISSING',
            message: 'Supertype is required',
          },
          {
            severity: 'warning',
            fieldId: 'name',
            code: 'NAME_TOO_SHORT',
            message: 'Name is very short',
          },
        ],
      });
      const step = makeStep({
        fields: [
          makeField({ id: 'supertype' }),
          makeField({ id: 'name' }),
        ],
      });

      const vm = await resolver.resolve(
        [frame],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.resolvedFields[0].validationIssues).toHaveLength(1);
      expect(vm.resolvedFields[0].validationIssues[0].code).toBe(
        'REQUIRED_FIELD_MISSING',
      );
      expect(vm.resolvedFields[1].validationIssues).toHaveLength(1);
      expect(vm.resolvedFields[1].validationIssues[0].code).toBe(
        'NAME_TOO_SHORT',
      );
    });

    it('should propagate frame-level validation to StepViewModel', async () => {
      const frame = makeFrame({
        validationIssues: [
          {
            severity: 'error',
            code: 'FRAME_ERROR',
            message: 'Something wrong at frame level',
          },
        ],
      });

      const vm = await resolver.resolve(
        [frame],
        makeStep(),
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.validationIssues).toHaveLength(1);
      expect(vm.validationIssues[0].code).toBe('FRAME_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // Terminal step flag
  // -------------------------------------------------------------------------

  describe('terminal step', () => {
    it('should set isTerminalStep from step.terminal', async () => {
      const step = makeStep({ terminal: true });

      const vm = await resolver.resolve(
        [makeFrame()],
        step,
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.isTerminalStep).toBe(true);
    });

    it('should default isTerminalStep to false', async () => {
      const vm = await resolver.resolve(
        [makeFrame()],
        makeStep(),
        new DraftModelSession(),
        mockQueryService(),
      );

      expect(vm.isTerminalStep).toBe(false);
    });
  });
});
