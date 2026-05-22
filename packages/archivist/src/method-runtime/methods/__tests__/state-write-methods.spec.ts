import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLGuardStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { setOccurrenceBeginMethod } from '../set-occurrence-begin.method';
import { setOccurrenceEndMethod } from '../set-occurrence-end.method';
import { enterStateMethod, enterStateAtMethod } from '../enter-state.method';
import { transitionStateMethod } from '../transition-state.method';
import { exitStateMethod } from '../exit-state.method';


const STATE_UID = 790123;
const PHYSICAL_OBJECT_UID = 730044;

const IS_IN_STATE_REL = 5448;
const IS_CHANGED_INTO_REL = 1199;
const IS_CAUSE_OF_END_OF_REL = 4672;
const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
const OCCURRED_DURING_PERIOD_REL = 4872;

describe('setOccurrenceBegin method definition (#727 rewrite)', () => {
  const method = setOccurrenceBeginMethod;

  it('has the correct name and kindUid (State — #729)', () => {
    expect(method.name).toBe('setOccurrenceBegin');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares atMs (number, required) — no timeUnit after #727', () => {
    expect(method.params).toHaveLength(1);
    const atMs = method.params.find((p) => p.name === 'atMs')!;
    expect(atMs.type).toBe('number');
    expect(atMs.required).toBe(true);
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

    it('has exactly 1 invoke step (openPeriod) capturing $period', () => {
      const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
      expect(calls).toHaveLength(1);
      expect(calls[0].methodName).toBe('openPeriod');
      expect(calls[0].varName).toBe('$period');
      expect(calls[0].args).toEqual({ beginMs: '$atMs' });
    });

    it('has 1 direct fact step: 4872 (occurred during period)', () => {
      const facts = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(facts).toHaveLength(1);
      expect(facts[0].relUid).toBe(OCCURRED_DURING_PERIOD_REL);
      expect(facts[0].lhRef).toBe('$entityRef');
      expect(facts[0].rhRef).toBe('$period');
    });

    it('returns $period', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'period', ref: '$period' }]);
    });
  });
});

describe('setOccurrenceEnd method definition (#727 rewrite)', () => {
  const method = setOccurrenceEndMethod;

  it('has the correct name and kindUid (State — #729)', () => {
    expect(method.name).toBe('setOccurrenceEnd');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares atMs (number, required) — no timeUnit after #727', () => {
    expect(method.params).toHaveLength(1);
    const atMs = method.params.find((p) => p.name === 'atMs')!;
    expect(atMs.type).toBe('number');
    expect(atMs.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('parses without error', () => {
      expect(dsl).toBeDefined();
    });

    it('has a query binding for $periods (4872 lookup)', () => {
      const queryBindings = dsl.bindings.filter((b) => b.type === 'query');
      expect(queryBindings).toHaveLength(1);
    });

    it('has a firstElement binding for $period from $periods', () => {
      const firstBindings = dsl.bindings.filter((b) => b.type === 'firstElement');
      expect(firstBindings).toHaveLength(1);
      expect(firstBindings[0].name).toBe('$period');
      expect((firstBindings[0] as any).sourceRef).toBe('$periods');
    });

    it('has a guard: $period exists step', () => {
      const guards = dsl.steps.filter((s) => s.type === 'guard') as DSLGuardStep[];
      expect(guards).toHaveLength(1);
      expect(guards[0].condition.ref).toBe('$period');
      expect(guards[0].condition.kind).toBe('exists');
    });

    it('has exactly 1 invoke step (closePeriod) with no capture var', () => {
      const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
      expect(calls).toHaveLength(1);
      expect(calls[0].methodName).toBe('closePeriod');
      expect(calls[0].targetRef).toBe('$period');
      expect(calls[0].args).toEqual({ endMs: '$atMs' });
    });

    it('has 0 direct fact steps (all work via closePeriod)', () => {
      const facts = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(facts).toHaveLength(0);
    });

    it('returns $period', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'period', ref: '$period' }]);
    });
  });
});

describe('enterState method definition (no time)', () => {
  const method = enterStateMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('enterState');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares exactly one required param (stateKindUid)', () => {
    expect(method.params).toHaveLength(1);
    const param = method.params[0];
    expect(param.name).toBe('stateKindUid');
    expect(param.type).toBe('number');
    expect(param.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('invokes create to build the new state entity', () => {
      const call = dsl.steps.find((s) => s.type === 'call') as DSLCallStep;
      expect(call).toBeDefined();
      expect(call.methodName).toBe('create');
      expect(call.varName).toBe('$state');
      expect(call.targetRef).toBe('$stateKindRef');
    });

    it('has exactly one direct fact step: $poRef > 5448 > $state (PO lh, state rh)', () => {
      const facts = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(facts).toHaveLength(1);
      expect(facts[0].lhRef).toBe('$poRef');
      expect(facts[0].relUid).toBe(IS_IN_STATE_REL);
      expect(facts[0].rhRef).toBe('$state');
    });

    it('returns $state', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret.entries).toEqual([{ key: 'state', ref: '$state' }]);
    });
  });
});

describe('enterStateAt method definition (required begin time)', () => {
  const method = enterStateAtMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('enterStateAt');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares both params as required', () => {
    expect(method.params).toHaveLength(2);
    const stateKind = method.params.find((p) => p.name === 'stateKindUid')!;
    expect(stateKind.required).toBe(true);
    const beginAtMs = method.params.find((p) => p.name === 'beginAtMs')!;
    expect(beginAtMs.type).toBe('number');
    expect(beginAtMs.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('dispatches via invoke to enterState first, capturing result as $state', () => {
      const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
      expect(calls).toHaveLength(2);
      const first = calls[0];
      expect(first.methodName).toBe('enterState');
      expect(first.targetRef).toBe('$entityRef');
      expect(first.varName).toBe('$state');
      expect(first.args).toEqual({ stateKindUid: '$stateKindUid' });
    });

    it('then invokes setOccurrenceBegin on the captured state with beginAtMs', () => {
      const calls = dsl.steps.filter((s) => s.type === 'call') as DSLCallStep[];
      const second = calls[1];
      expect(second.methodName).toBe('setOccurrenceBegin');
      expect(second.targetRef).toBe('$state');
      expect(second.varName).toBeUndefined();
      expect(second.args).toEqual({ atMs: '$beginAtMs' });
    });

    it('returns $state', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret.entries).toEqual([{ key: 'state', ref: '$state' }]);
    });

    it('has no direct fact steps — all work goes through invoke', () => {
      const facts = dsl.steps.filter((s) => s.type === 'fact');
      expect(facts).toHaveLength(0);
    });
  });
});

describe('transitionState method definition', () => {
  const method = transitionStateMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('transitionState');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares toStateUid + viaOccurrenceUid required, atMs optional', () => {
    expect(method.params).toHaveLength(3);
    expect(method.params.find((p) => p.name === 'toStateUid')!.required).toBe(true);
    expect(method.params.find((p) => p.name === 'viaOccurrenceUid')!.required).toBe(true);
    expect(method.params.find((p) => p.name === 'atMs')!.required).toBe(false);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('has 3 direct top-level fact steps: 1199, 4672, 4671 (in order)', () => {
      const facts = dsl.steps.filter((s) => s.type === 'fact') as DSLFactStep[];
      expect(facts).toHaveLength(3);
      expect(facts[0]).toMatchObject({
        lhRef: '$fromStateRef',
        relUid: IS_CHANGED_INTO_REL,
        rhRef: '$toStateRef',
      });
      expect(facts[1]).toMatchObject({
        lhRef: '$viaOccRef',
        relUid: IS_CAUSE_OF_END_OF_REL,
        rhRef: '$fromStateRef',
      });
      expect(facts[2]).toMatchObject({
        lhRef: '$viaOccRef',
        relUid: IS_CAUSE_OF_BEGIN_OF_REL,
        rhRef: '$toStateRef',
      });
    });

    it('has an if: $atMs block with 2 invoke steps for the time chain', () => {
      const ifSteps = dsl.steps.filter((s) => s.type === 'if') as DSLIfStep[];
      expect(ifSteps).toHaveLength(1);
      const ifStep = ifSteps[0];
      expect(ifStep.condition.ref).toBe('$atMs');
      expect(ifStep.body).toHaveLength(2);
      expect((ifStep.body[0] as DSLCallStep).methodName).toBe('setOccurrenceEnd');
      expect((ifStep.body[0] as DSLCallStep).targetRef).toBe('$fromStateRef');
      expect((ifStep.body[1] as DSLCallStep).methodName).toBe('setOccurrenceBegin');
      expect((ifStep.body[1] as DSLCallStep).targetRef).toBe('$toStateRef');
    });

    it('has no return step — write-only', () => {
      const ret = dsl.steps.find((s) => s.type === 'return');
      expect(ret).toBeUndefined();
    });
  });
});

describe('transitionState — param name contract (regression for #710)', () => {
  const method = transitionStateMethod;

  it('exposes toStateUid (existing state entity UID), not toStateKindUid', () => {
    const toStateUid = method.params.find((p) => p.name === 'toStateUid');
    expect(toStateUid).toBeDefined();
    expect(toStateUid!.required).toBe(true);
    expect(toStateUid!.type).toBe('number');

    const toStateKindUid = method.params.find((p) => p.name === 'toStateKindUid');
    expect(toStateKindUid).toBeUndefined();
  });
});

describe('exitState method definition', () => {
  const method = exitStateMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('exitState');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares both params as optional', () => {
    expect(method.params).toHaveLength(2);
    expect(method.params.find((p) => p.name === 'atMs')!.required).toBe(false);
    expect(method.params.find((p) => p.name === 'viaOccurrenceUid')!.required).toBe(false);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('has TWO independent top-level if: blocks', () => {
      const ifSteps = dsl.steps.filter((s) => s.type === 'if') as DSLIfStep[];
      expect(ifSteps).toHaveLength(2);
    });

    it('first if block checks $atMs and invokes setOccurrenceEnd', () => {
      const ifSteps = dsl.steps.filter((s) => s.type === 'if') as DSLIfStep[];
      expect(ifSteps[0].condition.ref).toBe('$atMs');
      expect(ifSteps[0].body).toHaveLength(1);
      const call = ifSteps[0].body[0] as DSLCallStep;
      expect(call.methodName).toBe('setOccurrenceEnd');
      expect(call.targetRef).toBe('$selfRef');
      expect(call.args).toEqual({ atMs: '$atMs' });
    });

    it('second if block checks $viaOccurrenceUid and wires the 4672 cause-of-end fact', () => {
      const ifSteps = dsl.steps.filter((s) => s.type === 'if') as DSLIfStep[];
      expect(ifSteps[1].condition.ref).toBe('$viaOccurrenceUid');
      expect(ifSteps[1].body).toHaveLength(1);
      const fact = ifSteps[1].body[0] as DSLFactStep;
      expect(fact.type).toBe('fact');
      expect(fact).toMatchObject({
        lhRef: '$viaOccRef',
        relUid: IS_CAUSE_OF_END_OF_REL,
        rhRef: '$selfRef',
      });
    });

    it('has no return step — write-only', () => {
      const ret = dsl.steps.find((s) => s.type === 'return');
      expect(ret).toBeUndefined();
    });

    it('uses optional ref binding for $viaOccRef (so it is skipped when viaOccurrenceUid is absent)', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const viaRef = refBindings.find((b) => b.name === '$viaOccRef')! as any;
      expect(viaRef).toBeDefined();
      expect(viaRef.optional).toBe(true);
    });
  });
});
