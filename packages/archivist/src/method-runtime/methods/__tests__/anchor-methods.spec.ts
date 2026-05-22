import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLCallStep, DSLReturnStep } from '../../method-runtime.types';
import { anchorAtPointMethod } from '../anchor-at-point.method';
import { anchorWithPeriodMethod } from '../anchor-with-period.method';
import { anchorBeginMethod } from '../anchor-begin.method';
import { anchorEndMethod } from '../anchor-end.method';

const STATE_UID = 790123;

describe('anchor method definitions (#737)', () => {
  describe('anchorAtPoint', () => {
    const method = anchorAtPointMethod;

    it('has the correct name and kindUid (State)', () => {
      expect(method.name).toBe('anchorAtPoint');
      expect(method.kindUid).toBe(STATE_UID);
    });

    it('declares atMs (required)', () => {
      expect(method.params).toHaveLength(1);
      const atMs = method.params.find((p) => p.name === 'atMs')!;
      expect(atMs.type).toBe('number');
      expect(atMs.required).toBe(true);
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
        expect(dsl.bindings.length).toBeGreaterThan(0);
      });

      it('binds $entityRef as a ref', () => {
        const refs = dsl.bindings.filter((b) => b.type === 'ref');
        expect(refs.map((b) => b.name)).toContain('$entityRef');
      });

      it('delegates to setOccurrencePoint with atMs', () => {
        const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
        expect(calls).toHaveLength(1);
        expect(calls[0].methodName).toBe('setOccurrencePoint');
        expect(calls[0].targetRef).toBe('$entityRef');
        expect(calls[0].varName).toBe('$result');
        expect(calls[0].args).toMatchObject({ atMs: '$atMs' });
      });

      it('returns $result', () => {
        const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
        expect(ret).toBeDefined();
        expect(ret.entries).toEqual([{ key: 'result', ref: '$result' }]);
      });
    });
  });

  describe('anchorWithPeriod', () => {
    const method = anchorWithPeriodMethod;

    it('has the correct name and kindUid (State)', () => {
      expect(method.name).toBe('anchorWithPeriod');
      expect(method.kindUid).toBe(STATE_UID);
    });

    it('declares beginMs (required) and endMs (required)', () => {
      expect(method.params).toHaveLength(2);

      const beginMs = method.params.find((p) => p.name === 'beginMs')!;
      expect(beginMs.type).toBe('number');
      expect(beginMs.required).toBe(true);

      const endMs = method.params.find((p) => p.name === 'endMs')!;
      expect(endMs.type).toBe('number');
      expect(endMs.required).toBe(true);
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

      it('delegates to setOccurrencePeriod with beginMs and endMs', () => {
        const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
        expect(calls).toHaveLength(1);
        expect(calls[0].methodName).toBe('setOccurrencePeriod');
        expect(calls[0].targetRef).toBe('$entityRef');
        expect(calls[0].varName).toBe('$result');
        expect(calls[0].args).toMatchObject({
          beginMs: '$beginMs',
          endMs: '$endMs',
        });
      });

      it('returns $result', () => {
        const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
        expect(ret).toBeDefined();
        expect(ret.entries).toEqual([{ key: 'result', ref: '$result' }]);
      });
    });
  });

  describe('anchorBegin', () => {
    const method = anchorBeginMethod;

    it('has the correct name and kindUid (State)', () => {
      expect(method.name).toBe('anchorBegin');
      expect(method.kindUid).toBe(STATE_UID);
    });

    it('declares atMs (required)', () => {
      expect(method.params).toHaveLength(1);
      const atMs = method.params.find((p) => p.name === 'atMs')!;
      expect(atMs.type).toBe('number');
      expect(atMs.required).toBe(true);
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

      it('delegates to setOccurrenceBegin with atMs', () => {
        const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
        expect(calls).toHaveLength(1);
        expect(calls[0].methodName).toBe('setOccurrenceBegin');
        expect(calls[0].targetRef).toBe('$entityRef');
        expect(calls[0].varName).toBe('$result');
        expect(calls[0].args).toMatchObject({ atMs: '$atMs' });
      });

      it('returns $result', () => {
        const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
        expect(ret).toBeDefined();
        expect(ret.entries).toEqual([{ key: 'result', ref: '$result' }]);
      });
    });
  });

  describe('anchorEnd', () => {
    const method = anchorEndMethod;

    it('has the correct name and kindUid (State)', () => {
      expect(method.name).toBe('anchorEnd');
      expect(method.kindUid).toBe(STATE_UID);
    });

    it('declares atMs (required)', () => {
      expect(method.params).toHaveLength(1);
      const atMs = method.params.find((p) => p.name === 'atMs')!;
      expect(atMs.type).toBe('number');
      expect(atMs.required).toBe(true);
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

      it('delegates to setOccurrenceEnd with atMs', () => {
        const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
        expect(calls).toHaveLength(1);
        expect(calls[0].methodName).toBe('setOccurrenceEnd');
        expect(calls[0].targetRef).toBe('$entityRef');
        expect(calls[0].varName).toBe('$result');
        expect(calls[0].args).toMatchObject({ atMs: '$atMs' });
      });

      it('returns $result', () => {
        const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
        expect(ret).toBeDefined();
        expect(ret.entries).toEqual([{ key: 'result', ref: '$result' }]);
      });
    });
  });
});
