import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLGuardStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { openPeriodMethod } from '../open-period.method';
import { closePeriodMethod } from '../close-period.method';

describe('openPeriod method definition (#726)', () => {
  it('has name "openPeriod"', () => {
    expect(openPeriodMethod.name).toBe('openPeriod');
  });

  it('has kindUid 2064 (period-in-time)', () => {
    expect(openPeriodMethod.kindUid).toBe(2064);
  });

  it('declares beginMs (number, required) param', () => {
    expect(openPeriodMethod.params).toHaveLength(1);
    const param = openPeriodMethod.params[0];
    expect(param.name).toBe('beginMs');
    expect(param.type).toBe('number');
    expect(param.required).toBe(true);
  });

  it('has a description', () => {
    expect(openPeriodMethod.description).toBeTruthy();
  });

  it('parses without errors', () => {
    const parsed = parseMethodDSL(openPeriodMethod.definition);
    expect(parsed.bindings.length).toBeGreaterThanOrEqual(5);
    expect(parsed.steps.length).toBeGreaterThanOrEqual(2);
  });

  describe('parsed DSL structure', () => {
    const parsed = parseMethodDSL(openPeriodMethod.definition);

    it('has ref bindings for $periodInTimeKind (2064) and $pointInTimeKind (550023)', () => {
      const periodKind = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$periodInTimeKind',
      );
      expect(periodKind).toBeDefined();

      const pointKind = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$pointInTimeKind',
      );
      expect(pointKind).toBeDefined();
    });

    it('has a ref binding for $timeUnitUid (1000000023)', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$timeUnitUid',
      );
      expect(binding).toBeDefined();
    });

    it('has a str binding for $timeUnitName', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'str' && b.name === '$timeUnitName',
      );
      expect(binding).toBeDefined();
    });

    it('has a str binding for $periodName', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'str' && b.name === '$periodName',
      );
      expect(binding).toBeDefined();
    });

    it('has a call step for $period (invoke: create)', () => {
      const callStep = parsed.steps.find(
        (s) => s.type === 'call' && (s as DSLCallStep).varName === '$period',
      ) as DSLCallStep | undefined;
      expect(callStep).toBeDefined();
      expect(callStep!.methodName).toBe('create');
      expect(callStep!.targetRef).toBe('$periodInTimeKind');
      expect(callStep!.args).toHaveProperty('name', '$periodName');
    });

    it('has a call step for $beginPoint (invoke: findOrCreatePoint)', () => {
      const callStep = parsed.steps.find(
        (s) => s.type === 'call' && (s as DSLCallStep).varName === '$beginPoint',
      ) as DSLCallStep | undefined;
      expect(callStep).toBeDefined();
      expect(callStep!.methodName).toBe('findOrCreatePoint');
      expect(callStep!.targetRef).toBe('$pointInTimeKind');
      expect(callStep!.args).toHaveProperty('valueMs', '$beginMs');
      expect(callStep!.args).toHaveProperty('unitUid', '$timeUnitUid');
      expect(callStep!.args).toHaveProperty('unitName', '$timeUnitName');
    });

    it('has a fact step wiring 1384 (begins at)', () => {
      const factSteps = parsed.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(1);
      expect(factSteps[0].relUid).toBe(1384);
      expect(factSteps[0].lhRef).toBe('$period');
      expect(factSteps[0].rhRef).toBe('$beginPoint');
    });

    it('has a return step returning $period', () => {
      const returnStep = parsed.steps[parsed.steps.length - 1] as DSLReturnStep;
      expect(returnStep.type).toBe('return');
      expect(returnStep.entries).toEqual([{ key: 'period', ref: '$period' }]);
    });
  });
});

describe('closePeriod method definition (#726)', () => {
  it('has name "closePeriod"', () => {
    expect(closePeriodMethod.name).toBe('closePeriod');
  });

  it('has kindUid 2064 (period-in-time)', () => {
    expect(closePeriodMethod.kindUid).toBe(2064);
  });

  it('declares endMs (number, required) param', () => {
    expect(closePeriodMethod.params).toHaveLength(1);
    const param = closePeriodMethod.params[0];
    expect(param.name).toBe('endMs');
    expect(param.type).toBe('number');
    expect(param.required).toBe(true);
  });

  it('has a description', () => {
    expect(closePeriodMethod.description).toBeTruthy();
  });

  it('parses without errors', () => {
    const parsed = parseMethodDSL(closePeriodMethod.definition);
    expect(parsed.bindings.length).toBeGreaterThanOrEqual(4);
    expect(parsed.steps.length).toBeGreaterThanOrEqual(2);
  });

  describe('parsed DSL structure', () => {
    const parsed = parseMethodDSL(closePeriodMethod.definition);

    it('has a ref binding for $periodRef from $entityUid', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'ref' && b.name === '$periodRef',
      );
      expect(binding).toBeDefined();
      if (binding && binding.type === 'ref') {
        expect(binding.uidVar).toBe('$entityUid');
        expect(binding.nameVar).toBe('$entityName');
      }
    });

    it('has a query binding for $existingEnd checking $periodRef > 1281 > *', () => {
      const binding = parsed.bindings.find(
        (b) => b.type === 'query' && b.name === '$existingEnd',
      );
      expect(binding).toBeDefined();
      if (binding && binding.type === 'query') {
        expect(binding.pattern.lh).toBe('$periodRef');
        expect(binding.pattern.relUid).toBe(1281);
        expect(binding.pattern.rh).toBe('*');
      }
    });

    it('has a guard step with not_exists on $existingEnd', () => {
      const guardStep = parsed.steps.find((s) => s.type === 'guard') as DSLGuardStep | undefined;
      expect(guardStep).toBeDefined();
      expect(guardStep!.condition.kind).toBe('not_exists');
      expect(guardStep!.condition.ref).toBe('$existingEnd');
    });

    it('has a call step for $endPoint (invoke: findOrCreatePoint)', () => {
      const callStep = parsed.steps.find(
        (s) => s.type === 'call' && (s as DSLCallStep).varName === '$endPoint',
      ) as DSLCallStep | undefined;
      expect(callStep).toBeDefined();
      expect(callStep!.methodName).toBe('findOrCreatePoint');
      expect(callStep!.targetRef).toBe('$pointInTimeKind');
      expect(callStep!.args).toHaveProperty('valueMs', '$endMs');
      expect(callStep!.args).toHaveProperty('unitUid', '$timeUnitUid');
      expect(callStep!.args).toHaveProperty('unitName', '$timeUnitName');
    });

    it('has a fact step wiring 1281 (terminates at)', () => {
      const factSteps = parsed.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(factSteps).toHaveLength(1);
      expect(factSteps[0].relUid).toBe(1281);
      expect(factSteps[0].lhRef).toBe('$periodRef');
      expect(factSteps[0].rhRef).toBe('$endPoint');
    });

    it('has a return step returning $periodRef', () => {
      const returnStep = parsed.steps[parsed.steps.length - 1] as DSLReturnStep;
      expect(returnStep.type).toBe('return');
      expect(returnStep.entries).toEqual([{ key: 'periodRef', ref: '$periodRef' }]);
    });
  });
});
