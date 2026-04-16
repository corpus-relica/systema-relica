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
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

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
      expect(returnStep.refs).toEqual(['$newEntity']);
    });
  });
});

describe('setOccurrencePeriod method definition', () => {
  it('has the correct name and kindUid', () => {
    expect(setOccurrencePeriodMethod.name).toBe('setOccurrencePeriod');
    expect(setOccurrencePeriodMethod.kindUid).toBe(OCCURRENCE_UID);
  });

  it('declares beginMs (number, required), endMs (number, required), timeUnit (number, optional) params', () => {
    expect(setOccurrencePeriodMethod.params).toHaveLength(3);
    const begin = setOccurrencePeriodMethod.params.find((p) => p.name === 'beginMs')!;
    expect(begin.type).toBe('number');
    expect(begin.required).toBe(true);
    const end = setOccurrencePeriodMethod.params.find((p) => p.name === 'endMs')!;
    expect(end.type).toBe('number');
    expect(end.required).toBe(true);
    const tu = setOccurrencePeriodMethod.params.find((p) => p.name === 'timeUnit')!;
    expect(tu.type).toBe('number');
    expect(tu.required).toBe(false);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(setOccurrencePeriodMethod.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
    });

    it('has exactly 3 invoke steps (to `create` for period, startPoint, endPoint)', () => {
      const callSteps = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(callSteps).toHaveLength(3);
      expect(callSteps.every((s) => s.methodName === 'create')).toBe(true);
      expect(callSteps[0].targetRef).toBe('$periodInTimeKind');
      expect(callSteps[0].varName).toBe('$period');
      expect(callSteps[1].targetRef).toBe('$pointInTimeKind');
      expect(callSteps[1].varName).toBe('$startPoint');
      expect(callSteps[2].targetRef).toBe('$pointInTimeKind');
      expect(callSteps[2].varName).toBe('$endPoint');
    });

    it('binds well-known kind UIDs as numeric literals', () => {
      const periodKindBinding = dsl.bindings.find((b) => b.name === '$periodInTimeKind')!;
      expect(periodKindBinding.type).toBe('ref');
      expect((periodKindBinding as any).uidVar).toBe(String(PERIOD_IN_TIME_UID));
      const pointKindBinding = dsl.bindings.find((b) => b.name === '$pointInTimeKind')!;
      expect((pointKindBinding as any).uidVar).toBe(String(POINT_IN_TIME_UID));
      const timeUnitBinding = dsl.bindings.find((b) => b.name === '$timeUnit')!;
      expect((timeUnitBinding as any).uidVar).toBe(String(TIME_IN_MILLISECONDS_UID));
    });

    it('has 3 str bindings for computed period/startPoint/endPoint names', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(3);
      const names = strBindings.map((b) => b.name).sort();
      expect(names).toEqual(['$endPointName', '$periodName', '$startPointName']);
    });

    it('has 7 raw fact steps producing the chain + scale qualifications', () => {
      const factSteps = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(7);
      const relUids = factSteps.map((f) => f.relUid).sort();
      // 1726 x2 (scale qualifications for start/end value), 5025 x2 (scale value links),
      // 1384 (begin), 1281 (end), 4872 (occurred during)
      expect(relUids).toEqual([1281, 1384, 1726, 1726, 4872, 5025, 5025]);
    });

    it('returns $period', () => {
      const returnStep = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(returnStep.refs).toEqual(['$period']);
    });

    it('total step count: 3 invoke + 7 facts + 1 return = 11', () => {
      expect(dsl.steps).toHaveLength(11);
    });
  });
});

describe('setOccurrencePoint method definition', () => {
  it('has the correct name and kindUid', () => {
    expect(setOccurrencePointMethod.name).toBe('setOccurrencePoint');
    expect(setOccurrencePointMethod.kindUid).toBe(OCCURRENCE_UID);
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

    it('has exactly 2 invoke steps (to `create` for period + single point)', () => {
      const callSteps = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(callSteps).toHaveLength(2);
      expect(callSteps.every((s) => s.methodName === 'create')).toBe(true);
      expect(callSteps[0].targetRef).toBe('$periodInTimeKind');
      expect(callSteps[0].varName).toBe('$period');
      expect(callSteps[1].targetRef).toBe('$pointInTimeKind');
      expect(callSteps[1].varName).toBe('$point');
    });

    it('has 2 str bindings for computed period/point names', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(2);
    });

    it('has 5 raw fact steps — degenerate period (begin and end both point to $point)', () => {
      const factSteps = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(5);
      const relUids = factSteps.map((f) => f.relUid).sort();
      // 1726 (scale qualification), 5025 (scale value), 1384 (begin), 1281 (end), 4872 (occurred during)
      expect(relUids).toEqual([1281, 1384, 1726, 4872, 5025]);

      const beginStep = factSteps.find((f) => f.relUid === 1384)!;
      const endStep = factSteps.find((f) => f.relUid === 1281)!;
      // Degenerate: both 1384 and 1281 facts have the same rh reference ($point)
      expect(beginStep.rhRef).toBe('$point');
      expect(endStep.rhRef).toBe('$point');
    });

    it('returns $period', () => {
      const returnStep = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(returnStep.refs).toEqual(['$period']);
    });

    it('total step count: 2 invoke + 5 facts + 1 return = 8', () => {
      expect(dsl.steps).toHaveLength(8);
    });
  });
});
