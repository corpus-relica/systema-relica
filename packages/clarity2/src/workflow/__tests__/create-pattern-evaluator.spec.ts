import { evaluateCreatePatterns } from '../session/create-pattern-evaluator';
import { getFieldValue, setFieldValue } from '../session/frame-state';
import type { StepSpec, EntityRef, DraftFact } from '@relica/types';
import type {
  ProcedureFrame,
  DraftModelSession,
} from '../types/session-model.types';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeFrame(overrides: Partial<ProcedureFrame> = {}): ProcedureFrame {
  return {
    frameId: 'frame-1',
    procedureId: 'TEST',
    currentStepId: 'step-1',
    fieldValues: {},
    validationIssues: [],
    ...overrides,
  };
}

function makeDraftModelSession(): DraftModelSession & {
  _entities: Map<number, any>;
  _facts: Map<string, DraftFact>;
} {
  let uidCounter = 0;
  const entities = new Map<number, any>();
  const facts = new Map<string, DraftFact>();

  return {
    _entities: entities,
    _facts: facts,
    sessionId: 'test-session',
    get draftEntities() {
      return Array.from(entities.values());
    },
    get draftFacts() {
      return Array.from(facts.values());
    },
    allocateUid() {
      return --uidCounter;
    },
    addEntity(entity) {
      entities.set(entity.uid, entity);
    },
    addFacts(newFacts) {
      for (const f of newFacts) {
        facts.set(f.draftId, f);
      }
    },
    invalidateFrames(frameIds) {
      const removed = new Set<number>();
      const frameIdSet = new Set(frameIds);
      for (const [k, e] of entities) {
        if (frameIdSet.has(e.createdByFrameId)) {
          removed.add(k);
          entities.delete(k);
        }
      }
      for (const [k, f] of facts) {
        if (frameIdSet.has(f.createdByFrameId)) facts.delete(k);
      }
      return removed;
    },
    invalidateSteps(_frameId, _stepIds, _preservedDraftUids) {
      // Not needed for create-pattern evaluation unit tests
    },
    getFactsBySubject(uid) {
      return Array.from(facts.values()).filter(
        (f) => f.lh_object_uid === uid || f.rh_object_uid === uid,
      );
    },
    reset() {
      entities.clear();
      facts.clear();
    },
  };
}

function makeStep(overrides: Partial<StepSpec> = {}): StepSpec {
  return {
    id: 'step-1',
    label: 'Test Step',
    description: 'Test',
    fields: [],
    createPatterns: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('evaluateCreatePatterns', () => {
  it('should do nothing when createPatterns is empty', () => {
    const session = makeDraftModelSession();
    const frame = makeFrame();
    const step = makeStep({ createPatterns: [] });

    evaluateCreatePatterns(step, frame, session);

    expect(session.draftFacts).toHaveLength(0);
    expect(session.draftEntities).toHaveLength(0);
  });

  it('should skip patterns with unresolved variables', () => {
    const session = makeDraftModelSession();
    const frame = makeFrame(); // no fieldValues
    const step = makeStep({
      createPatterns: ['?subject 1146 ?supertype'],
      fields: [
        { id: 'name', label: 'Name', required: true, sources: [] },
        { id: 'supertype', label: 'Super', required: true, sources: [] },
      ],
    });

    evaluateCreatePatterns(step, frame, session);

    expect(session.draftFacts).toHaveLength(0);
  });

  describe('?subject allocation', () => {
    it('should allocate a draft UID for ?subject from the name field', () => {
      const session = makeDraftModelSession();
      const frame = makeFrame({
        fieldValues: {
          name: { value: 'Centrifugal Pump' },
          supertype: {
            value: { uid: 730044, name: 'physical object', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?subject 1146 ?supertype'],
      });

      evaluateCreatePatterns(step, frame, session);

      // Should have allocated frame.subject
      expect(frame.subject).toBeDefined();
      expect(frame.subject!.uid).toBeLessThan(0);
      expect(frame.subject!.name).toBe('Centrifugal Pump');
      expect(frame.subject!.isDraft).toBe(true);

      // Should have created a DraftEntity
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftEntities[0].name).toBe('Centrifugal Pump');
      expect(session.draftEntities[0].classificationRelUid).toBe(1146);

      // Should have created a DraftFact
      expect(session.draftFacts).toHaveLength(1);
      const fact = session.draftFacts[0];
      expect(fact.lh_object_uid).toBe(frame.subject!.uid);
      expect(fact.lh_object_name).toBe('Centrifugal Pump');
      expect(fact.rel_type_uid).toBe(1146);
      expect(fact.rel_type_name).toBe('is a specialization of');
      expect(fact.rh_object_uid).toBe(730044);
      expect(fact.rh_object_name).toBe('physical object');
    });

    it('should reuse frame.subject on subsequent steps', () => {
      const session = makeDraftModelSession();
      const subject: EntityRef = {
        uid: -1,
        name: 'Centrifugal Pump',
        isDraft: true,
      };
      const frame = makeFrame({
        subject,
        fieldValues: {
          'conceptual-aspect': {
            value: { uid: 100, name: 'Operating Principle', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?subject 5652 ?conceptual-aspect'],
      });

      evaluateCreatePatterns(step, frame, session);

      // Should NOT create a new entity (subject already set)
      expect(session.draftEntities).toHaveLength(0);

      // Should create a fact using existing subject UID
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].lh_object_uid).toBe(-1);
    });

    it('should resync an existing subject name from the current name field', () => {
      const session = makeDraftModelSession();
      session.addEntity({
        uid: -1,
        name: 'Old Name',
        classificationRelUid: 1146,
        supertypeUid: 0,
        createdByFrameId: 'frame-1',
      });
      const frame = makeFrame({
        subject: {
          uid: -1,
          name: 'Old Name',
          isDraft: true,
        },
        fieldValues: {
          name: { value: 'Updated Name' },
          supertype: {
            value: { uid: 730044, name: 'physical object', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?subject 1146 ?supertype'],
      });

      evaluateCreatePatterns(step, frame, session);

      expect(frame.subject).toEqual({
        uid: -1,
        name: 'Updated Name',
        isDraft: true,
      });
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftEntities[0].name).toBe('Updated Name');
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].lh_object_uid).toBe(-1);
      expect(session.draftFacts[0].lh_object_name).toBe('Updated Name');
    });
  });

  describe('text variable → EntityRef promotion', () => {
    it('should allocate UID for text-valued field and promote to EntityRef', () => {
      const session = makeDraftModelSession();
      const frame = makeFrame({
        fieldValues: {
          'qualitative-aspect': { value: 'Magnetic Drive' },
          'conceptual-aspect': {
            value: { uid: 200, name: 'Drive Type', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?qualitative-aspect 1726 ?conceptual-aspect'],
      });

      evaluateCreatePatterns(step, frame, session);

      // Field should be promoted to EntityRef
      const promoted = getFieldValue(frame, 'qualitative-aspect')!.value;
      expect(typeof promoted).toBe('object');
      expect((promoted as EntityRef).uid).toBeLessThan(0);
      expect((promoted as EntityRef).name).toBe('Magnetic Drive');
      expect((promoted as EntityRef).isDraft).toBe(true);

      // DraftEntity created
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftEntities[0].name).toBe('Magnetic Drive');

      // DraftFact created
      expect(session.draftFacts).toHaveLength(1);
      const fact = session.draftFacts[0];
      expect(fact.lh_object_uid).toBe((promoted as EntityRef).uid);
      expect(fact.rel_type_uid).toBe(1726);
      expect(fact.rel_type_name).toBe('is a qualification of');
      expect(fact.rh_object_uid).toBe(200);
    });
  });

  describe('multiple patterns per step', () => {
    it('should evaluate all patterns and skip those with null values', () => {
      const session = makeDraftModelSession();
      const subject: EntityRef = {
        uid: -1,
        name: 'Centrifugal Pump',
        isDraft: true,
      };
      const frame = makeFrame({
        subject,
        fieldValues: {
          synonym: { value: 'Centrifuge Pump' },
          abbreviation: { value: null },
          code: { value: 'CP-001' },
        },
      });
      const step = makeStep({
        createPatterns: [
          '?synonym 1981 ?subject',
          '?abbreviation 1982 ?subject',
          '?code 1983 ?subject',
        ],
      });

      evaluateCreatePatterns(step, frame, session);

      // abbreviation is null → skipped
      expect(session.draftFacts).toHaveLength(2);

      const synonymFact = session.draftFacts.find(
        (f) => f.rel_type_uid === 1981,
      )!;
      expect(synonymFact.lh_object_name).toBe('Centrifuge Pump');
      expect(synonymFact.rh_object_uid).toBe(-1);

      const codeFact = session.draftFacts.find(
        (f) => f.rel_type_uid === 1983,
      )!;
      expect(codeFact.lh_object_name).toBe('CP-001');

      // Two text values promoted → 2 entities
      expect(session.draftEntities).toHaveLength(2);
    });
  });

  describe('EntityRef variables', () => {
    it('should use existing EntityRef uid without allocation', () => {
      const session = makeDraftModelSession();
      const subject: EntityRef = {
        uid: -1,
        name: 'Centrifugal Pump',
        isDraft: true,
      };
      const partObject: EntityRef = {
        uid: 50000,
        name: 'Impeller',
        isDraft: false,
      };
      const frame = makeFrame({
        subject,
        fieldValues: {
          'part-object': { value: partObject },
        },
      });
      const step = makeStep({
        createPatterns: ['?part-object 1190 ?subject'],
      });

      evaluateCreatePatterns(step, frame, session);

      expect(session.draftEntities).toHaveLength(0); // no allocation needed
      expect(session.draftFacts).toHaveLength(1);
      const fact = session.draftFacts[0];
      expect(fact.lh_object_uid).toBe(50000);
      expect(fact.rh_object_uid).toBe(-1);
      expect(fact.rel_type_uid).toBe(1190);
      expect(fact.rel_type_name).toBe('is a part of');
    });
  });

  describe('deterministic draftId', () => {
    it('should produce stable draftId for upsert on re-evaluation', () => {
      const session = makeDraftModelSession();
      const subject: EntityRef = {
        uid: -1,
        name: 'Centrifugal Pump',
        isDraft: true,
      };
      const frame = makeFrame({
        frameId: 'frame-abc',
        subject,
        fieldValues: {
          'conceptual-aspect': {
            value: { uid: 100, name: 'Aspect A', isDraft: false },
          },
        },
      });
      const step = makeStep({
        id: 'step-3',
        createPatterns: ['?subject 5652 ?conceptual-aspect'],
      });

      evaluateCreatePatterns(step, frame, session);

      expect(session.draftFacts[0].draftId).toBe('frame-abc:step-3:0');

      // Re-evaluate with different RH value (user changed selection)
      setFieldValue(frame, 'conceptual-aspect', {
        value: { uid: 200, name: 'Aspect B', isDraft: false },
      });
      evaluateCreatePatterns(step, frame, session);

      // Should still be 1 fact (upserted, not duplicated)
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].rh_object_uid).toBe(200);
    });
  });

  describe('DNConcAsp pattern', () => {
    it('should handle conceptual-aspect 1146 supertype-aspect pattern', () => {
      const session = makeDraftModelSession();
      const frame = makeFrame({
        fieldValues: {
          'conceptual-aspect': { value: 'Drive Type' },
          'supertype-aspect': {
            value: { uid: 790229, name: 'aspect', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?conceptual-aspect 1146 ?supertype-aspect'],
      });

      evaluateCreatePatterns(step, frame, session);

      // Text field promoted
      const promoted = getFieldValue(frame, 'conceptual-aspect')!
        .value as EntityRef;
      expect(promoted.uid).toBeLessThan(0);
      expect(promoted.isDraft).toBe(true);

      // Fact: new concept-aspect is-a-specialization-of aspect
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].lh_object_uid).toBe(promoted.uid);
      expect(session.draftFacts[0].rel_type_uid).toBe(1146);
      expect(session.draftFacts[0].rh_object_uid).toBe(790229);
    });
  });

  describe('unknown relation UID', () => {
    it('should use fallback name for unknown relation UIDs', () => {
      const session = makeDraftModelSession();
      const frame = makeFrame({
        subject: { uid: -1, name: 'Test', isDraft: true },
        fieldValues: {
          other: {
            value: { uid: 999, name: 'Other', isDraft: false },
          },
        },
      });
      const step = makeStep({
        createPatterns: ['?subject 9999 ?other'],
      });

      evaluateCreatePatterns(step, frame, session);

      expect(session.draftFacts[0].rel_type_name).toBe('relation-9999');
    });
  });
});
