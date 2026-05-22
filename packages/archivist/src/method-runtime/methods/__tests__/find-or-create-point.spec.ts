import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLFactStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { findOrCreatePointMethod } from '../find-or-create-point.method';

describe('findOrCreatePoint method definition (#725)', () => {
  it('has name "findOrCreatePoint"', () => {
    expect(findOrCreatePointMethod.name).toBe('findOrCreatePoint');
  });

  it('has kindUid 730000 (ANYTHING)', () => {
    expect(findOrCreatePointMethod.kindUid).toBe(730000);
  });

  it('declares valueMs (number, required) and unitUid (number, required) params', () => {
    expect(findOrCreatePointMethod.params).toHaveLength(2);

    const valueParam = findOrCreatePointMethod.params.find((p) => p.name === 'valueMs');
    expect(valueParam).toBeDefined();
    expect(valueParam!.type).toBe('number');
    expect(valueParam!.required).toBe(true);

    const unitParam = findOrCreatePointMethod.params.find((p) => p.name === 'unitUid');
    expect(unitParam).toBeDefined();
    expect(unitParam!.type).toBe('number');
    expect(unitParam!.required).toBe(true);
  });

  it('has a description', () => {
    expect(findOrCreatePointMethod.description).toBeTruthy();
  });

  it('parses without errors', () => {
    const parsed = parseMethodDSL(findOrCreatePointMethod.definition);
    expect(parsed.bindings.length).toBeGreaterThanOrEqual(3);
    expect(parsed.steps.length).toBeGreaterThanOrEqual(1);
  });

  describe('parsed DSL structure', () => {
    const parsed = parseMethodDSL(findOrCreatePointMethod.definition);

    it('has a ref binding for $pointInTimeKind (literal 550023)', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$pointInTimeKind',
      );
      expect(binding).toBeDefined();
    });

    it('has a ref binding for $timeUnit from $unitUid param', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$timeUnit',
      );
      expect(binding).toBeDefined();
      if (binding && binding.type === 'ref') {
        expect(binding.uidVar).toBe('$unitUid');
        expect(binding.nameVar).toBe('$unitName');
      }
    });

    it('has a findOrNew binding for $point with classifyRelUid 1225', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'findOrNew' && b.name === '$point',
      );
      expect(binding).toBeDefined();
      if (binding && binding.type === 'findOrNew') {
        expect(binding.classifyRelUid).toBe(1225);
        expect(binding.classifyVar).toBe('$pointInTimeKind');
      }
    });

    it('has a query binding for $existingValue checking $point > 5025 > *', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'query' && b.name === '$existingValue',
      );
      expect(binding).toBeDefined();
      if (binding && binding.type === 'query') {
        expect(binding.pattern.lh).toBe('$point');
        expect(binding.pattern.relUid).toBe(5025);
        expect(binding.pattern.rh).toBe('*');
      }
    });

    it('has an if step guarded by $existingValue not_exists', () => {
      const ifStep = parsed.steps.find((s) => s.type === 'if') as DSLIfStep | undefined;
      expect(ifStep).toBeDefined();
      expect(ifStep!.condition.kind).toBe('not_exists');
      expect(ifStep!.condition.ref).toBe('$existingValue');
    });

    it('has a top-level new() binding for $value', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'new' && b.name === '$value',
      );
      expect(binding).toBeDefined();
    });

    it('if body contains 3 fact steps: 1225 classification + 1726 qualification + 5025 scale-value', () => {
      const ifStep = parsed.steps.find((s) => s.type === 'if') as DSLIfStep;
      const factSteps = ifStep.body.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(3);
      expect(factSteps[0].relUid).toBe(1225);
      expect(factSteps[1].relUid).toBe(1726);
      expect(factSteps[2].relUid).toBe(5025);
    });

    it('has a return step returning $point', () => {
      const returnStep = parsed.steps[parsed.steps.length - 1] as DSLReturnStep;
      expect(returnStep.type).toBe('return');
      expect(returnStep.entries).toEqual([{ key: 'point', ref: '$point' }]);
    });
  });
});
