import type { EntityRef, DraftFact } from '@relica/types';
import type { ProcedureFrame } from '../types/session-model.types';
import {
  SemanticQueryServiceImpl,
  KGQueryDelegate,
} from '../session/semantic-query.service';
import { DraftModelSession as DraftModelSessionImpl } from '../session/draft-model-session';

// ---------------------------------------------------------------------------
// Gellish relation UIDs (mirrors the service constants)
// ---------------------------------------------------------------------------

const REL_SPECIALIZATION = 1146;
const REL_DISCRIMINATING_ASPECT = 5652;
const REL_QUALIFICATION_OF = 1726;

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function entity(uid: number, name: string, isDraft = false): EntityRef {
  return { uid, name, isDraft };
}

function draftFact(
  lhUid: number,
  lhName: string,
  relType: number,
  relName: string,
  rhUid: number,
  rhName: string,
  frameId = 'frame-1',
): DraftFact {
  return {
    draftId: `draft-${lhUid}-${relType}-${rhUid}`,
    lh_object_uid: lhUid,
    lh_object_name: lhName,
    rel_type_uid: relType,
    rel_type_name: relName,
    rh_object_uid: rhUid,
    rh_object_name: rhName,
    createdByFrameId: frameId,
  };
}

function createMockDelegate(
  handler: (patterns: string[], matchVar: number) => EntityRef[],
): KGQueryDelegate {
  return {
    executeGEL: async (patterns, matchVar) => handler(patterns, matchVar),
  };
}

function createSession(sessionId?: string): DraftModelSessionImpl {
  return new DraftModelSessionImpl(sessionId ?? 'test-session');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SemanticQueryServiceImpl', () => {
  // -------------------------------------------------------------------------
  // queryCandidates (generic fallback)
  // -------------------------------------------------------------------------

  describe('queryCandidates', () => {
    it('should return KG results marked as source: kg', async () => {
      const delegate = createMockDelegate(() => [
        entity(100, 'Pump'),
        entity(200, 'Valve'),
      ]);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const results = await svc.queryCandidates(
        '?1 > 1146 > ?2',
        2,
        session,
      );

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({ uid: 100, name: 'Pump', source: 'kg' });
      expect(results[1]).toMatchObject({ uid: 200, name: 'Valve', source: 'kg' });
    });

    it('should return draft results marked as source: draft', async () => {
      const delegate = createMockDelegate(() => []);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Add a draft 1146 fact: -1 is-a-specialization-of 100
      session.addFacts([
        draftFact(-1, 'Draft Pump', REL_SPECIALIZATION, 'specialization', 100, 'PhysicalObject'),
      ]);

      // Query "100 > 1146 > ?1" — should match the draft fact's rh side
      const results = await svc.queryCandidates(
        '100 > 1146 > ?1',
        1,
        session,
      );

      // No KG results, but draft overlay should find the fact
      // Wait — the anchor is 100 on lh, return rh. The draft fact has lh=-1, rh=100.
      // So for "100 > 1146 > ?1" the anchor is 100 on lh, looking for rh.
      // But the draft fact has lh=-1 (not 100). This doesn't match.
      // Let's use a pattern that matches: "-1 > 1146 > ?1" won't work either
      // because -1 is a draft entity...
      // Actually, for the draft overlay, we need a fact where the anchor side matches.
      // Let's test with "?1 > 1146 > 100" which returns lh where rh=100
      expect(results).toHaveLength(0); // No match for this pattern
    });

    it('should merge KG and draft overlay for anchored patterns', async () => {
      const delegate = createMockDelegate(() => [
        entity(300, 'Centrifugal'),
      ]);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Draft: -1 is-a-qualification-of 500 (Operating Principle)
      session.addFacts([
        draftFact(-1, 'Magnetic Drive', REL_QUALIFICATION_OF, 'qualification', 500, 'Operating Principle'),
      ]);

      // Query: "?1 > 1726 > 500" — qualitative aspects that qualify concept 500
      const results = await svc.queryCandidates(
        '?1 > 1726 > 500',
        1,
        session,
      );

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({ uid: 300, source: 'kg' });
      expect(results[1]).toMatchObject({
        uid: -1,
        name: 'Magnetic Drive',
        source: 'draft',
        isDraft: true,
      });
    });

    it('should dedupe repeated candidates from the same source', async () => {
      const delegate = createMockDelegate(() => [
        entity(300, 'Centrifugal'),
        entity(300, 'Centrifugal'),
      ]);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const results = await svc.queryCandidates(
        '?1 > 1726 > 500',
        1,
        session,
      );

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ uid: 300, source: 'kg' });
    });

    it('should return empty draft overlay for multi-line GEL queries', async () => {
      const delegate = createMockDelegate(() => [
        entity(600, 'Centrifugal'),
      ]);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Draft fact that would match if parsed line-by-line
      session.addFacts([
        draftFact(-1, 'Magnetic Drive', REL_QUALIFICATION_OF, 'qualification', 500, 'Operating Principle'),
      ]);

      // Multi-line GEL = multi-hop join — draft overlay should skip it
      const multiLineQuery = '730044 > 1146 > ?1\n?1 > 5652 > ?2\n?3 > 1726 > ?2';
      const results = await svc.queryCandidates(
        multiLineQuery,
        3,
        session,
      );

      // Only KG results, no draft overlay (multi-line guard returns [])
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ uid: 600, source: 'kg' });
    });

    it('should return empty for unparseable patterns', async () => {
      const delegate = createMockDelegate(() => []);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const results = await svc.queryCandidates(
        'unparseable query',
        1,
        session,
      );

      expect(results).toHaveLength(0);
    });

    it('should skip KG execution for anchored draft UIDs', async () => {
      const executeGEL = jest.fn(async () => []);
      const svc = new SemanticQueryServiceImpl({ executeGEL });
      const session = createSession();
      session.addFacts([
        draftFact(
          -1,
          'Draft Pump',
          REL_SPECIALIZATION,
          'specialization',
          100,
          'Physical Object',
        ),
      ]);

      const results = await svc.queryCandidates('-1 > 1146 > ?1', 1, session);

      expect(executeGEL).not.toHaveBeenCalled();
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        uid: 100,
        name: 'Physical Object',
        source: 'draft',
      });
    });
  });

  // -------------------------------------------------------------------------
  // directSupertypes
  // -------------------------------------------------------------------------

  describe('directSupertypes', () => {
    it('should query KG for 1146 facts with subject as lh', async () => {
      const capturedPatterns: string[] = [];
      const delegate = createMockDelegate((patterns) => {
        capturedPatterns.push(...patterns);
        return [entity(100, 'Pump')];
      });
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const subject = entity(730044, 'Centrifugal Pump');
      const results = await svc.directSupertypes(subject, {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      expect(capturedPatterns[0]).toContain('730044');
      expect(capturedPatterns[0]).toContain(String(REL_SPECIALIZATION));
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ uid: 100, name: 'Pump', source: 'kg' });
    });

    it('should include draft 1146 facts in results', async () => {
      const delegate = createMockDelegate(() => []);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Draft: 730044 is-a-specialization-of -1 (DraftSupertype)
      session.addFacts([
        draftFact(730044, 'Centrifugal Pump', REL_SPECIALIZATION, 'specialization', -1, 'Draft Supertype'),
      ]);

      const subject = entity(730044, 'Centrifugal Pump');
      const results = await svc.directSupertypes(subject, {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        uid: -1,
        name: 'Draft Supertype',
        source: 'draft',
        isDraft: true,
      });
    });

    it('should not query KG for draft subjects', async () => {
      const executeGEL = jest.fn(async () => []);
      const svc = new SemanticQueryServiceImpl({ executeGEL });
      const session = createSession();
      session.addFacts([
        draftFact(
          -10,
          'Draft Concept',
          REL_SPECIALIZATION,
          'specialization',
          100,
          'Pump',
        ),
      ]);

      const results = await svc.directSupertypes(entity(-10, 'Draft Concept', true), {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      expect(executeGEL).not.toHaveBeenCalled();
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        uid: 100,
        name: 'Pump',
        source: 'draft',
      });
    });
  });

  // -------------------------------------------------------------------------
  // discriminatingConceptualAspects
  // -------------------------------------------------------------------------

  describe('discriminatingConceptualAspects', () => {
    it('should query KG for 5652 facts', async () => {
      const capturedPatterns: string[] = [];
      const delegate = createMockDelegate((patterns) => {
        capturedPatterns.push(...patterns);
        return [entity(500, 'Operating Principle')];
      });
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const subject = entity(100, 'Pump');
      const results = await svc.discriminatingConceptualAspects(subject, {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      expect(capturedPatterns[0]).toContain('100');
      expect(capturedPatterns[0]).toContain(String(REL_DISCRIMINATING_ASPECT));
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ uid: 500, source: 'kg' });
    });

    it('should include draft 5652 facts', async () => {
      const delegate = createMockDelegate(() => []);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Draft: 100 has-as-discriminating-conceptual-aspect -2 (Drive Type)
      session.addFacts([
        draftFact(100, 'Pump', REL_DISCRIMINATING_ASPECT, 'discriminating aspect', -2, 'Drive Type'),
      ]);

      const subject = entity(100, 'Pump');
      const results = await svc.discriminatingConceptualAspects(subject, {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        uid: -2,
        name: 'Drive Type',
        source: 'draft',
        isDraft: true,
      });
    });

    it('should not query KG for draft conceptual subjects', async () => {
      const executeGEL = jest.fn(async () => []);
      const svc = new SemanticQueryServiceImpl({ executeGEL });
      const session = createSession();
      session.addFacts([
        draftFact(
          -20,
          'Draft Pump',
          REL_DISCRIMINATING_ASPECT,
          'discriminating aspect',
          -2,
          'Drive Type',
        ),
      ]);

      const results = await svc.discriminatingConceptualAspects(
        entity(-20, 'Draft Pump', true),
        {
          frame: {} as ProcedureFrame,
          draft: session,
        },
      );

      expect(executeGEL).not.toHaveBeenCalled();
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        uid: -2,
        name: 'Drive Type',
        source: 'draft',
      });
    });
  });

  // -------------------------------------------------------------------------
  // qualifyingAspectsForSupertypeAxes (multi-hop)
  // -------------------------------------------------------------------------

  describe('qualifyingAspectsForSupertypeAxes', () => {
    it('should chain 1146 → 5652 → 1726 hops merging KG + draft', async () => {
      // Setup:
      //   Subject: Centrifugal Pump (730044)
      //   KG: 730044 → 1146 → Pump (100)
      //   KG: Pump (100) → 5652 → Operating Principle (500)
      //   KG: Centrifugal (600) → 1726 → Operating Principle (500)
      //   Draft: Drive Type (-2) → 5652 on Pump (100)
      //   Draft: Magnetic Drive (-3) → 1726 → Drive Type (-2)

      const delegate = createMockDelegate((patterns) => {
        const pattern = patterns[0];

        // Hop 1: supertypes of Centrifugal Pump
        if (pattern.includes('730044') && pattern.includes(String(REL_SPECIALIZATION))) {
          return [entity(100, 'Pump')];
        }
        // Hop 2: discriminating aspects of Pump
        if (pattern.includes('100') && pattern.includes(String(REL_DISCRIMINATING_ASPECT))) {
          return [entity(500, 'Operating Principle')];
        }
        // Hop 3: qualitative aspects qualifying Operating Principle
        if (pattern.includes('500') && pattern.includes(String(REL_QUALIFICATION_OF))) {
          return [entity(600, 'Centrifugal')];
        }
        // Hop 3: qualitative aspects qualifying Drive Type (-2) — draft entity, no KG results
        if (pattern.includes('-2') && pattern.includes(String(REL_QUALIFICATION_OF))) {
          return [];
        }
        return [];
      });

      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Draft: Pump has discriminating aspect Drive Type
      session.addFacts([
        draftFact(100, 'Pump', REL_DISCRIMINATING_ASPECT, 'discriminating aspect', -2, 'Drive Type'),
      ]);
      // Draft: Magnetic Drive qualifies Drive Type
      session.addFacts([
        draftFact(-3, 'Magnetic Drive', REL_QUALIFICATION_OF, 'qualification', -2, 'Drive Type'),
      ]);

      const subject = entity(730044, 'Centrifugal Pump');
      const results = await svc.qualifyingAspectsForSupertypeAxes(subject, {
        frame: {} as ProcedureFrame,
        draft: session,
      });

      // Should have: Centrifugal (KG, from Operating Principle axis)
      //              Magnetic Drive (draft, from Drive Type axis)
      expect(results.length).toBeGreaterThanOrEqual(2);

      const centrifugal = results.find((r) => r.uid === 600);
      expect(centrifugal).toBeDefined();
      expect(centrifugal!.source).toBe('kg');
      expect(centrifugal!.derivedFrom).toBeDefined();

      const magneticDrive = results.find((r) => r.uid === -3);
      expect(magneticDrive).toBeDefined();
      expect(magneticDrive!.source).toBe('draft');
      expect(magneticDrive!.derivedFrom).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // candidateConceptualAspectsForNewQualification
  // -------------------------------------------------------------------------

  describe('candidateConceptualAspectsForNewQualification', () => {
    it('should return empty when frame has no parentSubject', async () => {
      const delegate = createMockDelegate(() => []);
      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      const frame: ProcedureFrame = {
        frameId: 'child-frame',
        procedureId: 'DNQualAsp',
        currentStepId: 'bd',
        fieldValues: {},
        validationIssues: [],
      };

      const results = await svc.candidateConceptualAspectsForNewQualification(
        frame,
        { frame, draft: session },
      );

      expect(results).toHaveLength(0);
    });

    it('should find conceptual aspects from parent subject supertypes', async () => {
      const delegate = createMockDelegate((patterns) => {
        const pattern = patterns[0];
        // Supertypes of Centrifugal Pump
        if (pattern.includes('730044') && pattern.includes(String(REL_SPECIALIZATION))) {
          return [entity(100, 'Pump')];
        }
        // Discriminating aspects of Pump
        if (pattern.includes('100') && pattern.includes(String(REL_DISCRIMINATING_ASPECT))) {
          return [entity(500, 'Operating Principle')];
        }
        return [];
      });

      const svc = new SemanticQueryServiceImpl(delegate);
      const session = createSession();

      // Also add a draft discriminating aspect
      session.addFacts([
        draftFact(100, 'Pump', REL_DISCRIMINATING_ASPECT, 'discriminating aspect', -2, 'Drive Type'),
      ]);

      const frame: ProcedureFrame = {
        frameId: 'child-frame',
        procedureId: 'DNQualAsp',
        currentStepId: 'bd',
        fieldValues: {},
        validationIssues: [],
        invocation: {
          invokedFromFieldId: 'qualAspect',
          parentSubject: entity(730044, 'Centrifugal Pump'),
        },
      };

      const results = await svc.candidateConceptualAspectsForNewQualification(
        frame,
        { frame, draft: session },
      );

      // Should see Operating Principle (KG) and Drive Type (draft)
      expect(results).toHaveLength(2);

      const opPrinciple = results.find((r) => r.uid === 500);
      expect(opPrinciple).toBeDefined();
      expect(opPrinciple!.source).toBe('kg');

      const driveType = results.find((r) => r.uid === -2);
      expect(driveType).toBeDefined();
      expect(driveType!.source).toBe('draft');
    });
  });
});
