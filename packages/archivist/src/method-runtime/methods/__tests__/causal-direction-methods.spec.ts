import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLFactStep, DSLReturnStep } from '../../method-runtime.types';
import { causeBeginOfMethod } from '../cause-begin-of.method';
import { causeEndOfMethod } from '../cause-end-of.method';
import { causedByBeginMethod } from '../caused-by-begin.method';
import { causedByEndMethod } from '../caused-by-end.method';

const STATE_UID = 790123;
const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
const IS_CAUSE_OF_END_OF_REL = 4672;

describe('causeBeginOf method definition (#736)', () => {
  const method = causeBeginOfMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('causeBeginOf');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: stateUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('stateUid');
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

    it('binds $selfRef and $stateRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$stateRef');
    });

    it('has exactly one fact-capture step: $selfRef > 4671 > $stateRef', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(IS_CAUSE_OF_BEGIN_OF_REL);
      expect(factStep.rhRef).toBe('$stateRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('causeEndOf method definition (#736)', () => {
  const method = causeEndOfMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('causeEndOf');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: stateUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('stateUid');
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

    it('binds $selfRef and $stateRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$stateRef');
    });

    it('has exactly one fact-capture step: $selfRef > 4672 > $stateRef', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(IS_CAUSE_OF_END_OF_REL);
      expect(factStep.rhRef).toBe('$stateRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('causedByBegin method definition (#736)', () => {
  const method = causedByBeginMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('causedByBegin');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: occurrenceUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('occurrenceUid');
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

    it('binds $selfRef and $occRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$occRef');
    });

    it('has exactly one fact-capture step: $occRef > 4671 > $selfRef (occurrence on LH)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$occRef');
      expect(factStep.relUid).toBe(IS_CAUSE_OF_BEGIN_OF_REL);
      expect(factStep.rhRef).toBe('$selfRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('causedByEnd method definition (#736)', () => {
  const method = causedByEndMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('causedByEnd');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: occurrenceUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('occurrenceUid');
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

    it('binds $selfRef and $occRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$occRef');
    });

    it('has exactly one fact-capture step: $occRef > 4672 > $selfRef (occurrence on LH)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$occRef');
      expect(factStep.relUid).toBe(IS_CAUSE_OF_END_OF_REL);
      expect(factStep.rhRef).toBe('$selfRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});
