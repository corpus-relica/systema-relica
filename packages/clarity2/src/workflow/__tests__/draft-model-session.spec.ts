import { describe, it, expect, beforeEach } from '@jest/globals';
import { DraftModelSession } from '../session/draft-model-session';
import type { DraftEntity, DraftFact } from '@relica/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntity(overrides: Partial<DraftEntity> = {}): DraftEntity {
  return {
    uid: -1,
    name: 'TestEntity',
    classificationRelUid: 1146,
    supertypeUid: 730044,
    createdByFrameId: 'frame-1',
    ...overrides,
  };
}

function makeFact(overrides: Partial<DraftFact> = {}): DraftFact {
  return {
    draftId: 'draft-fact-1',
    lh_object_uid: -1,
    lh_object_name: 'TestEntity',
    rel_type_uid: 1146,
    rel_type_name: 'is a specialization of',
    rh_object_uid: 730044,
    rh_object_name: 'Physical Object',
    createdByFrameId: 'frame-1',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DraftModelSession', () => {
  let session: DraftModelSession;

  beforeEach(() => {
    session = new DraftModelSession('test-session');
  });

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  describe('construction', () => {
    it('should use provided sessionId', () => {
      expect(session.sessionId).toBe('test-session');
    });

    it('should generate sessionId when not provided', () => {
      const auto = new DraftModelSession();
      expect(auto.sessionId).toBeDefined();
      expect(auto.sessionId.length).toBeGreaterThan(0);
    });

    it('should start with empty entities and facts', () => {
      expect(session.draftEntities).toEqual([]);
      expect(session.draftFacts).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // UID allocation
  // -------------------------------------------------------------------------

  describe('allocateUid', () => {
    it('should return -1 on first call', () => {
      expect(session.allocateUid()).toBe(-1);
    });

    it('should return -2 on second call', () => {
      session.allocateUid();
      expect(session.allocateUid()).toBe(-2);
    });

    it('should return strictly decreasing negative integers', () => {
      const uids = [
        session.allocateUid(),
        session.allocateUid(),
        session.allocateUid(),
      ];
      expect(uids).toEqual([-1, -2, -3]);
    });

    it('should reset counter after reset()', () => {
      session.allocateUid();
      session.allocateUid();
      session.reset();
      expect(session.allocateUid()).toBe(-1);
    });
  });

  // -------------------------------------------------------------------------
  // Entity management
  // -------------------------------------------------------------------------

  describe('addEntity / draftEntities', () => {
    it('should add an entity', () => {
      const entity = makeEntity({ uid: -1 });
      session.addEntity(entity);
      expect(session.draftEntities).toEqual([entity]);
    });

    it('should accumulate entities from different frames', () => {
      session.addEntity(makeEntity({ uid: -1, createdByFrameId: 'frame-1' }));
      session.addEntity(makeEntity({ uid: -2, createdByFrameId: 'frame-2' }));
      expect(session.draftEntities).toHaveLength(2);
    });

    it('should overwrite entity with same uid', () => {
      session.addEntity(makeEntity({ uid: -1, name: 'Original' }));
      session.addEntity(makeEntity({ uid: -1, name: 'Updated' }));
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftEntities[0].name).toBe('Updated');
    });

    it('should return a defensive copy', () => {
      session.addEntity(makeEntity({ uid: -1 }));
      const copy1 = session.draftEntities;
      const copy2 = session.draftEntities;
      expect(copy1).not.toBe(copy2);
      expect(copy1).toEqual(copy2);
    });
  });

  // -------------------------------------------------------------------------
  // Fact management
  // -------------------------------------------------------------------------

  describe('addFacts / draftFacts', () => {
    it('should add facts', () => {
      const fact = makeFact();
      session.addFacts([fact]);
      expect(session.draftFacts).toEqual([fact]);
    });

    it('should accumulate facts from multiple calls', () => {
      session.addFacts([makeFact({ draftId: 'f1' })]);
      session.addFacts([makeFact({ draftId: 'f2' })]);
      expect(session.draftFacts).toHaveLength(2);
    });

    it('should upsert fact with same draftId', () => {
      session.addFacts([makeFact({ draftId: 'f1', rh_object_name: 'Original' })]);
      session.addFacts([makeFact({ draftId: 'f1', rh_object_name: 'Updated' })]);
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].rh_object_name).toBe('Updated');
    });

    it('should handle empty array as no-op', () => {
      session.addFacts([makeFact()]);
      session.addFacts([]);
      expect(session.draftFacts).toHaveLength(1);
    });

    it('should add multiple facts in a single call', () => {
      session.addFacts([
        makeFact({ draftId: 'f1' }),
        makeFact({ draftId: 'f2' }),
        makeFact({ draftId: 'f3' }),
      ]);
      expect(session.draftFacts).toHaveLength(3);
    });

    it('should return a defensive copy', () => {
      session.addFacts([makeFact()]);
      const copy1 = session.draftFacts;
      const copy2 = session.draftFacts;
      expect(copy1).not.toBe(copy2);
      expect(copy1).toEqual(copy2);
    });
  });

  // -------------------------------------------------------------------------
  // getFactsBySubject
  // -------------------------------------------------------------------------

  describe('getFactsBySubject', () => {
    beforeEach(() => {
      session.addFacts([
        makeFact({ draftId: 'f1', lh_object_uid: -1, rh_object_uid: 730044 }),
        makeFact({ draftId: 'f2', lh_object_uid: -2, rh_object_uid: -1 }),
        makeFact({ draftId: 'f3', lh_object_uid: -3, rh_object_uid: -3 }),
      ]);
    });

    it('should match on lh_object_uid', () => {
      const results = session.getFactsBySubject(-1);
      const draftIds = results.map((f) => f.draftId);
      expect(draftIds).toContain('f1');
    });

    it('should match on rh_object_uid', () => {
      const results = session.getFactsBySubject(-1);
      const draftIds = results.map((f) => f.draftId);
      expect(draftIds).toContain('f2');
    });

    it('should return facts matching either side', () => {
      const results = session.getFactsBySubject(-1);
      expect(results).toHaveLength(2);
    });

    it('should return empty array when no match', () => {
      expect(session.getFactsBySubject(-999)).toEqual([]);
    });

    it('should match KG UIDs on rh side', () => {
      const results = session.getFactsBySubject(730044);
      expect(results).toHaveLength(1);
      expect(results[0].draftId).toBe('f1');
    });
  });

  // -------------------------------------------------------------------------
  // Frame invalidation
  // -------------------------------------------------------------------------

  describe('invalidateFrame', () => {
    beforeEach(() => {
      session.addEntity(makeEntity({ uid: -1, createdByFrameId: 'frame-A' }));
      session.addEntity(makeEntity({ uid: -2, createdByFrameId: 'frame-B' }));
      session.addFacts([
        makeFact({ draftId: 'fA1', createdByFrameId: 'frame-A' }),
        makeFact({ draftId: 'fA2', createdByFrameId: 'frame-A' }),
        makeFact({ draftId: 'fB1', createdByFrameId: 'frame-B' }),
      ]);
    });

    it('should remove entities created by the given frame', () => {
      const removed = session.invalidateFrame('frame-A');
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftEntities[0].createdByFrameId).toBe('frame-B');
      expect(removed).toEqual(new Set([-1]));
    });

    it('should remove facts created by the given frame', () => {
      session.invalidateFrame('frame-A');
      expect(session.draftFacts).toHaveLength(1);
      expect(session.draftFacts[0].draftId).toBe('fB1');
    });

    it('should not affect entities and facts from other frames', () => {
      session.invalidateFrame('frame-A');
      expect(session.draftEntities).toHaveLength(1);
      expect(session.draftFacts).toHaveLength(1);
    });

    it('should be a no-op for unknown frameId', () => {
      session.invalidateFrame('frame-unknown');
      expect(session.draftEntities).toHaveLength(2);
      expect(session.draftFacts).toHaveLength(3);
    });

    it('should remove all entities and facts when frame owns everything', () => {
      session.invalidateFrame('frame-A');
      session.invalidateFrame('frame-B');
      expect(session.draftEntities).toEqual([]);
      expect(session.draftFacts).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Reset
  // -------------------------------------------------------------------------

  describe('reset', () => {
    beforeEach(() => {
      session.addEntity(makeEntity({ uid: -1 }));
      session.addFacts([makeFact()]);
      session.allocateUid();
      session.allocateUid();
    });

    it('should clear all entities', () => {
      session.reset();
      expect(session.draftEntities).toEqual([]);
    });

    it('should clear all facts', () => {
      session.reset();
      expect(session.draftFacts).toEqual([]);
    });

    it('should reset UID counter', () => {
      session.reset();
      expect(session.allocateUid()).toBe(-1);
    });

    it('should preserve sessionId', () => {
      session.reset();
      expect(session.sessionId).toBe('test-session');
    });
  });
});
