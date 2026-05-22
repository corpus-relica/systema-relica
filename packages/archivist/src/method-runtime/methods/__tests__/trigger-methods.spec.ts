import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLFactStep, DSLReturnStep } from '../../method-runtime.types';
import { isTriggeringOfMethod } from '../is-triggering-of.method';
import { isTriggeredByMethod } from '../is-triggered-by.method';
import { isInitiatingMethod } from '../is-initiating.method';

const STATE_UID = 790123;
const IS_TRIGGERING_OF_REL = 4604;
const IS_TRIGGERED_BY_REL = 4603;
const IS_INITIATING_REL = 2026;

describe('isTriggeringOf method definition', () => {
  const method = isTriggeringOfMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('isTriggeringOf');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: targetUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('targetUid');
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

    it('binds $selfRef and $targetRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$targetRef');
    });

    it('has exactly one fact-capture step with rel 4604 (self > 4604 > target)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(IS_TRIGGERING_OF_REL);
      expect(factStep.rhRef).toBe('$targetRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('isTriggeredBy method definition', () => {
  const method = isTriggeredByMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('isTriggeredBy');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: triggerUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('triggerUid');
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

    it('binds $selfRef and $triggerRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$triggerRef');
    });

    it('has exactly one fact-capture step with rel 4603 (self > 4603 > trigger)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(IS_TRIGGERED_BY_REL);
      expect(factStep.rhRef).toBe('$triggerRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('isInitiating method definition', () => {
  const method = isInitiatingMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('isInitiating');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: targetUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('targetUid');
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

    it('binds $selfRef and $targetRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$targetRef');
    });

    it('has exactly one fact-capture step with rel 2026 (self > 2026 > target)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(IS_INITIATING_REL);
      expect(factStep.rhRef).toBe('$targetRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});
