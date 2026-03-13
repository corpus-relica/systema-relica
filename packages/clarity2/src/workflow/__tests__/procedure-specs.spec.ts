import { describe, it, expect, beforeEach } from '@jest/globals';

import { ProcedureRegistry } from '../session/procedure-registry';
import {
  registerGellishProcedures,
  DNKPO_STEPS,
  DNQUALASP_STEPS,
  DNCONCASP_STEPS,
} from '../session/procedures';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function findField(steps: typeof DNKPO_STEPS, stepId: string, fieldId: string) {
  const step = steps.find((s) => s.id === stepId);
  if (!step) throw new Error(`Step not found: ${stepId}`);
  const field = step.fields.find((f) => f.id === fieldId);
  if (!field) throw new Error(`Field not found: ${fieldId} in step ${stepId}`);
  return field;
}

function findSource(
  steps: typeof DNKPO_STEPS,
  stepId: string,
  fieldId: string,
  sourceKind: string,
) {
  const field = findField(steps, stepId, fieldId);
  return field.sources.find((s) => s.kind === sourceKind);
}

// ---------------------------------------------------------------------------
// DNKPO
// ---------------------------------------------------------------------------

describe('DNKPO procedure specs', () => {
  it('has 6 steps', () => {
    expect(DNKPO_STEPS).toHaveLength(6);
  });

  it('has correct step IDs in order', () => {
    const ids = DNKPO_STEPS.map((s) => s.id);
    expect(ids).toEqual([
      'dnkpo-base-definition',
      'dnkpo-synonyms',
      'dnkpo-qualitative-aspect',
      'dnkpo-discriminating-aspect',
      'dnkpo-intended-function',
      'dnkpo-components',
    ]);
  });

  it('only the last step is terminal', () => {
    for (let i = 0; i < DNKPO_STEPS.length - 1; i++) {
      expect(DNKPO_STEPS[i].terminal).toBeFalsy();
    }
    expect(DNKPO_STEPS[DNKPO_STEPS.length - 1].terminal).toBe(true);
  });

  it('steps 2-6 are skippable', () => {
    for (let i = 1; i < DNKPO_STEPS.length; i++) {
      expect(DNKPO_STEPS[i].skippable).toBe(true);
    }
  });

  it('step 1 is not skippable', () => {
    expect(DNKPO_STEPS[0].skippable).toBeFalsy();
  });

  describe('base-definition step', () => {
    it('has name (required), supertype (required), definition (optional)', () => {
      const step = DNKPO_STEPS[0];
      expect(step.fields).toHaveLength(3);

      const name = step.fields.find((f) => f.id === 'name')!;
      expect(name.required).toBe(true);
      expect(name.sources[0].kind).toBe('context');

      const supertype = step.fields.find((f) => f.id === 'supertype')!;
      expect(supertype.required).toBe(true);
      expect(supertype.sources[0].kind).toBe('knowledge-graph');

      const def = step.fields.find((f) => f.id === 'definition')!;
      expect(def.required).toBe(false);
    });

    it('has 1146 createPattern', () => {
      expect(DNKPO_STEPS[0].createPatterns).toContain('?subject 1146 ?supertype');
    });
  });

  describe('discriminating-aspect step', () => {
    it('has conceptual-aspect field with kg + child-procedure sources', () => {
      const field = findField(DNKPO_STEPS, 'dnkpo-discriminating-aspect', 'conceptual-aspect');
      expect(field.sources).toHaveLength(2);
      expect(field.sources[0].kind).toBe('knowledge-graph');
      expect(field.sources[1].kind).toBe('child-procedure');
    });

    it('child-procedure source references DNConcAsp', () => {
      const source = findSource(
        DNKPO_STEPS,
        'dnkpo-discriminating-aspect',
        'conceptual-aspect',
        'child-procedure',
      );
      expect(source).toBeDefined();
      if (source?.kind === 'child-procedure') {
        expect(source.procedureId).toBe('DNConcAsp');
        expect(source.returnField).toBe('conceptual-aspect');
      }
    });

    it('has 5652 createPattern', () => {
      const step = DNKPO_STEPS.find((s) => s.id === 'dnkpo-discriminating-aspect')!;
      expect(step.createPatterns).toContain('?subject 5652 ?conceptual-aspect');
    });
  });

  describe('qualitative-aspect step', () => {
    it('has qualitative-aspect field with kg + child-procedure sources', () => {
      const field = findField(DNKPO_STEPS, 'dnkpo-qualitative-aspect', 'qualitative-aspect');
      expect(field.sources).toHaveLength(2);
      expect(field.sources[0].kind).toBe('knowledge-graph');
      expect(field.sources[1].kind).toBe('child-procedure');
    });

    it('child-procedure source references DNQualAsp', () => {
      const source = findSource(
        DNKPO_STEPS,
        'dnkpo-qualitative-aspect',
        'qualitative-aspect',
        'child-procedure',
      );
      expect(source).toBeDefined();
      if (source?.kind === 'child-procedure') {
        expect(source.procedureId).toBe('DNQualAsp');
        expect(source.returnField).toBe('qualitative-aspect');
      }
    });

    it('kg source uses multi-line GEL query with matchVar 3', () => {
      const source = findSource(
        DNKPO_STEPS,
        'dnkpo-qualitative-aspect',
        'qualitative-aspect',
        'knowledge-graph',
      );
      if (source?.kind === 'knowledge-graph') {
        expect(source.gelQuery).toContain('1146');
        expect(source.gelQuery).toContain('5652');
        expect(source.gelQuery).toContain('1726');
        expect(source.matchVar).toBe(3);
        // Multi-line query
        expect(source.gelQuery.split('\n').length).toBe(4);
      }
    });

    it('has 5283 createPattern', () => {
      const step = DNKPO_STEPS.find((s) => s.id === 'dnkpo-qualitative-aspect')!;
      expect(step.createPatterns).toContain('?subject 5317 ?possessed-aspect');
      expect(step.createPatterns).toContain('?possessed-aspect 5283 ?qualitative-aspect');
    });
  });

  describe('components step', () => {
    it('has recursive child-procedure source referencing DNKPO', () => {
      const source = findSource(
        DNKPO_STEPS,
        'dnkpo-components',
        'part-object',
        'child-procedure',
      );
      expect(source).toBeDefined();
      if (source?.kind === 'child-procedure') {
        expect(source.procedureId).toBe('DNKPO');
      }
    });

    it('has 1190 createPattern', () => {
      const step = DNKPO_STEPS.find((s) => s.id === 'dnkpo-components')!;
      expect(step.createPatterns).toContain('?subject 5519 ?part-object');
    });
  });
});

// ---------------------------------------------------------------------------
// DNQualAsp
// ---------------------------------------------------------------------------

describe('DNQualAsp procedure specs', () => {
  it('has 1 terminal step', () => {
    expect(DNQUALASP_STEPS).toHaveLength(1);
    expect(DNQUALASP_STEPS[0].terminal).toBe(true);
  });

  it('has qualitative-aspect (required, context) and conceptual-aspect (required, kg+child)', () => {
    const step = DNQUALASP_STEPS[0];
    expect(step.fields).toHaveLength(2);

    const qa = step.fields.find((f) => f.id === 'qualitative-aspect')!;
    expect(qa.required).toBe(true);
    expect(qa.sources[0].kind).toBe('context');

    const ca = step.fields.find((f) => f.id === 'conceptual-aspect')!;
    expect(ca.required).toBe(true);
    expect(ca.sources).toHaveLength(2);
    expect(ca.sources[0].kind).toBe('knowledge-graph');
    expect(ca.sources[1].kind).toBe('child-procedure');
  });

  it('child-procedure source references EstDiscAsp', () => {
    const ca = DNQUALASP_STEPS[0].fields.find((f) => f.id === 'conceptual-aspect')!;
    const cpSource = ca.sources.find((s) => s.kind === 'child-procedure');
    expect(cpSource).toBeDefined();
    if (cpSource?.kind === 'child-procedure') {
      expect(cpSource.procedureId).toBe('EstDiscAsp');
      expect(cpSource.returnField).toBe('conceptual-aspect');
    }
  });

  it('has 1726 createPattern', () => {
    expect(DNQUALASP_STEPS[0].createPatterns).toContain(
      '?qualitative-aspect 1726 ?conceptual-aspect',
    );
  });
});

// ---------------------------------------------------------------------------
// DNConcAsp
// ---------------------------------------------------------------------------

describe('DNConcAsp procedure specs', () => {
  it('has 1 terminal step', () => {
    expect(DNCONCASP_STEPS).toHaveLength(1);
    expect(DNCONCASP_STEPS[0].terminal).toBe(true);
  });

  it('has conceptual-aspect (required, context) and supertype-aspect (required, kg+child)', () => {
    const step = DNCONCASP_STEPS[0];
    expect(step.fields).toHaveLength(2);

    const ca = step.fields.find((f) => f.id === 'conceptual-aspect')!;
    expect(ca.required).toBe(true);
    expect(ca.sources[0].kind).toBe('context');

    const sa = step.fields.find((f) => f.id === 'supertype-aspect')!;
    expect(sa.required).toBe(true);
    expect(sa.sources).toHaveLength(2);
    expect(sa.sources[0].kind).toBe('knowledge-graph');
    expect(sa.sources[1].kind).toBe('child-procedure');
  });

  it('has recursive child-procedure source referencing DNConcAsp itself', () => {
    const sa = DNCONCASP_STEPS[0].fields.find((f) => f.id === 'supertype-aspect')!;
    const cpSource = sa.sources.find((s) => s.kind === 'child-procedure');
    expect(cpSource).toBeDefined();
    if (cpSource?.kind === 'child-procedure') {
      expect(cpSource.procedureId).toBe('DNConcAsp');
      expect(cpSource.returnField).toBe('conceptual-aspect');
    }
  });

  it('has 1146 createPattern', () => {
    expect(DNCONCASP_STEPS[0].createPatterns).toContain(
      '?conceptual-aspect 1146 ?supertype-aspect',
    );
  });
});

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

describe('registerGellishProcedures', () => {
  let registry: ProcedureRegistry;

  beforeEach(() => {
    registry = new ProcedureRegistry();
  });

  it('registers all three procedures', () => {
    registerGellishProcedures(registry);
    const ids = registry.list();
    expect(ids).toContain('DNKPO');
    expect(ids).toContain('DNQualAsp');
    expect(ids).toContain('DNConcAsp');
    expect(ids).toHaveLength(4);
  });

  it('registered steps are retrievable and match exported arrays', () => {
    registerGellishProcedures(registry);
    expect(registry.getSteps('DNKPO')).toBe(DNKPO_STEPS);
    expect(registry.getSteps('DNQualAsp')).toBe(DNQUALASP_STEPS);
    expect(registry.getSteps('DNConcAsp')).toBe(DNCONCASP_STEPS);
  });

  it('child-procedure references resolve to registered procedures', () => {
    registerGellishProcedures(registry);

    // Collect all child-procedure references across all registered procedures
    const childRefs: string[] = [];
    for (const procId of registry.list()) {
      const steps = registry.getSteps(procId)!;
      for (const step of steps) {
        for (const field of step.fields) {
          for (const source of field.sources) {
            if (source.kind === 'child-procedure') {
              childRefs.push(source.procedureId);
            }
          }
        }
      }
    }

    // Every referenced child procedure must be registered
    for (const ref of childRefs) {
      expect(registry.getSteps(ref)).toBeDefined();
    }
  });
});
