import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { createOccurrenceMethod } from '../create-occurrence.method';
import { setOccurrencePeriodMethod } from '../set-occurrence-period.method';
import { setOccurrencePointMethod } from '../set-occurrence-point.method';

const OCCURRENCE_UID = 193671;
const STATE_UID = 790123;
const PERIOD_IN_TIME_UID = 2064;

describe('createOccurrence method definition', () => {
  it('has the correct name and kindUid', () => {
    expect(createOccurrenceMethod.name).toBe('createOccurrence');
    expect(createOccurrenceMethod.kindUid).toBe(OCCURRENCE_UID);
  });

  it('declares name (string, required) and kindUid (number, required) params', () => {
    expect(createOccurrenceMethod.params).toHaveLength(2);
    const nameParam = createOccurrenceMethod.params.find((p) => p.name === 'name')!;
    expect(nameParam.type).toBe('string');
    expect(nameParam.required).toBe(true);
    const kindUidParam = createOccurrenceMethod.params.find((p) => p.name === 'kindUid')!;
    expect(kindUidParam.type).toBe('number');
    expect(kindUidParam.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(createOccurrenceMethod.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
      expect(dsl.bindings.length).toBeGreaterThan(0);
      expect(dsl.steps.length).toBeGreaterThan(0);
    });

    it('has exactly one invoke step (to `create`)', () => {
      const callSteps = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(callSteps).toHaveLength(1);
      expect(callSteps[0].methodName).toBe('create');
      expect(callSteps[0].targetRef).toBe('$kindRef');
      expect(callSteps[0].varName).toBe('$newEntity');
      expect(callSteps[0].args).toEqual({ name: '$name' });
    });

    it('returns $newEntity', () => {
      const returnStep = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(returnStep).toBeDefined();
      expect(returnStep.entries).toEqual([{ key: 'newEntity', ref: '$newEntity' }]);
    });
  });
});

describe('setOccurrencePeriod method definition (#727 rewrite)', () => {
  it('has the correct name and kindUid', () => {
    expect(setOccurrencePeriodMethod.name).toBe('setOccurrencePeriod');
    expect(setOccurrencePeriodMethod.kindUid).toBe(STATE_UID);
  });

  it('declares beginMs (number, required), endMs (number, required) — no timeUnit after #727', () => {
    expect(setOccurrencePeriodMethod.params).toHaveLength(2);
    const begin = setOccurrencePeriodMethod.params.find((p) => p.name === 'beginMs')!;
    expect(begin.type).toBe('number');
    expect(begin.required).toBe(true);
    const end = setOccurrencePeriodMethod.params.find((p) => p.name === 'endMs')!;
    expect(end.type).toBe('number');
    expect(end.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(setOccurrencePeriodMethod.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
    });

    it('has exactly 2 invoke steps (openPeriod + closePeriod)', () => {
      const callSteps = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(callSteps).toHaveLength(2);
      expect(callSteps[0].methodName).toBe('openPeriod');
      expect(callSteps[0].varName).toBe('$period');
      expect(callSteps[0].args).toEqual({ beginMs: '$beginMs' });
      expect(callSteps[1].methodName).toBe('closePeriod');
      expect(callSteps[1].targetRef).toBe('$period');
      expect(callSteps[1].args).toEqual({ endMs: '$endMs' });
    });

    it('binds $periodInTimeKind as numeric literal', () => {
      const periodKindBinding = dsl.bindings.find((b) => b.name === '$periodInTimeKind')!;
      expect(periodKindBinding.type).toBe('ref');
      expect((periodKindBinding as any).uidVar).toBe(String(PERIOD_IN_TIME_UID));
    });

    it('has 1 direct fact step: 4872 (occurred during period)', () => {
      const factSteps = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(1);
      expect(factSteps[0].relUid).toBe(4872);
      expect(factSteps[0].lhRef).toBe('$entityRef');
      expect(factSteps[0].rhRef).toBe('$period');
    });

    it('returns $period', () => {
      const returnStep = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(returnStep.entries).toEqual([{ key: 'period', ref: '$period' }]);
    });

    it('total step count: 2 invoke + 1 fact + 1 return = 4', () => {
      expect(dsl.steps).toHaveLength(4);
    });
  });
});

describe('setOccurrencePoint method definition', () => {
  it('has the correct name and kindUid', () => {
    expect(setOccurrencePointMethod.name).toBe('setOccurrencePoint');
    expect(setOccurrencePointMethod.kindUid).toBe(STATE_UID);
  });

  it('declares atMs (number, required), timeUnit (number, optional) params', () => {
    expect(setOccurrencePointMethod.params).toHaveLength(2);
    const at = setOccurrencePointMethod.params.find((p) => p.name === 'atMs')!;
    expect(at.type).toBe('number');
    expect(at.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(setOccurrencePointMethod.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
    });

    it('has exactly 1 invoke step (to `create` for single point)', () => {
      const callSteps = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(callSteps).toHaveLength(1);
      expect(callSteps[0].methodName).toBe('create');
      expect(callSteps[0].targetRef).toBe('$pointInTimeKind');
      expect(callSteps[0].varName).toBe('$point');
    });

    it('has 1 str binding for computed point name', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
    });

    it('has 3 raw fact steps — direct occurrence-to-point (4800) + scale value + qualification', () => {
      const factSteps = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(3);
      const relUids = factSteps.map((f) => f.relUid).sort();
      // 1726 (scale qualification), 4800 (location in time), 5025 (scale value)
      expect(relUids).toEqual([1726, 4800, 5025]);

      const locationStep = factSteps.find((f) => f.relUid === 4800)!;
      expect(locationStep.lhRef).toBe('$entityRef');
      expect(locationStep.rhRef).toBe('$point');
    });

    it('returns $point', () => {
      const returnStep = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(returnStep.entries).toEqual([{ key: 'point', ref: '$point' }]);
    });

    it('total step count: 1 invoke + 3 facts + 1 return = 5', () => {
      expect(dsl.steps).toHaveLength(5);
    });
  });
});
