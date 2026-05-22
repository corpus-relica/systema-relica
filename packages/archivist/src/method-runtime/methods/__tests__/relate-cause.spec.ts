import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLDeprecateStep,
  DSLFactStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { relateCauseMethod } from '../relate-cause.method';
import { unrelateCauseMethod } from '../unrelate-cause.method';

const STATE_UID = 790123;
const HAS_AS_CAUSE_REL = 1922;

describe('relateCause method definition', () => {
  const method = relateCauseMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('relateCause');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: causeUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('causeUid');
    expect(param.type).toBe('number');
    expect(param.required).toBe(true);
  });

  it('has a description', () => {
    expect(method.description).toBeTruthy();
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
    });

    it('binds $effectRef and $causeRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$effectRef');
      expect(names).toContain('$causeRef');
    });

    it('has exactly one fact-capture step with rel 1922', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$effectRef');
      expect(factStep.relUid).toBe(HAS_AS_CAUSE_REL);
      expect(factStep.rhRef).toBe('$causeRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('unrelateCause method definition', () => {
  const method = unrelateCauseMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('unrelateCause');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: factUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('factUid');
    expect(param.type).toBe('number');
    expect(param.required).toBe(true);
  });

  it('has a description', () => {
    expect(method.description).toBeTruthy();
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('parses to a single deprecate step referencing $factUid', () => {
      expect(dsl.bindings).toHaveLength(0);
      expect(dsl.steps).toHaveLength(1);
      const step = dsl.steps[0] as DSLDeprecateStep;
      expect(step.type).toBe('deprecate');
      expect(step.factRef).toBe('$factUid');
    });

    it('has no return step — write-only', () => {
      const ret = dsl.steps.find((s) => s.type === 'return');
      expect(ret).toBeUndefined();
    });
  });
});
