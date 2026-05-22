import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLFactStep, DSLReturnStep } from '../../method-runtime.types';
import { occursAfterMethod } from '../occurs-after.method';

const STATE_UID = 790123;
const TEMPORAL_SEQUENCE_REL = 1388;

describe('occursAfter method definition', () => {
  const method = occursAfterMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('occursAfter');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares exactly one required numeric param: predecessorUid', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('predecessorUid');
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

    it('binds $selfRef and $predRef', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const names = refBindings.map((b) => (b as any).name);
      expect(names).toContain('$selfRef');
      expect(names).toContain('$predRef');
    });

    it('has exactly one fact-capture step with rel 1388 (self > 1388 > pred)', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture' || s.type === 'fact',
      );
      expect(facts).toHaveLength(1);
      const factStep = facts[0] as DSLFactStep & { varName?: string };
      expect(factStep.lhRef).toBe('$selfRef');
      expect(factStep.relUid).toBe(TEMPORAL_SEQUENCE_REL);
      expect(factStep.rhRef).toBe('$predRef');
      expect(factStep.varName).toBe('$f');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});
