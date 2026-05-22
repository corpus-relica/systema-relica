import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLGuardStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { changeIntoMethod } from '../change-into.method';

const STATE_UID = 790123;
const IS_CHANGED_INTO_REL = 1199;
const IS_CAUSE_OF_END_OF_REL = 4672;
const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

describe('changeInto method definition (#733)', () => {
  const method = changeIntoMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('changeInto');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares toStateKindUid (required), viaOccurrenceKindUid (required), viaOccurrenceUid (optional), and atMs (optional)', () => {
    expect(method.params).toHaveLength(4);

    const toStateKind = method.params.find(
      (p) => p.name === 'toStateKindUid',
    )!;
    expect(toStateKind.type).toBe('number');
    expect(toStateKind.required).toBe(true);

    const viaOccKind = method.params.find(
      (p) => p.name === 'viaOccurrenceKindUid',
    )!;
    expect(viaOccKind.type).toBe('number');
    expect(viaOccKind.required).toBe(true);

    const viaOccUid = method.params.find(
      (p) => p.name === 'viaOccurrenceUid',
    )!;
    expect(viaOccUid.type).toBe('number');
    expect(viaOccUid.required).toBe(false);

    const atMs = method.params.find((p) => p.name === 'atMs')!;
    expect(atMs.type).toBe('number');
    expect(atMs.required).toBe(false);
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

    it('binds $fromStateRef, $viaOccKindRef, $toStateKindRef, $viaOcc (optional) as refs', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const names = refBindings.map((b) => b.name);
      expect(names).toContain('$fromStateRef');
      expect(names).toContain('$viaOccKindRef');
      expect(names).toContain('$toStateKindRef');
      expect(names).toContain('$viaOcc');
      const viaOccBinding = refBindings.find((b) => b.name === '$viaOcc')!;
      expect((viaOccBinding as any).optional).toBe(true);
    });

    it('has a query binding for $occupants (reverse wildcard)', () => {
      const queryBindings = dsl.bindings.filter((b) => b.type === 'query');
      expect(queryBindings).toHaveLength(1);
      expect(queryBindings[0].name).toBe('$occupants');
    });

    it('has a firstElement binding for $po from $occupants', () => {
      const firstBindings = dsl.bindings.filter(
        (b) => b.type === 'firstElement',
      );
      expect(firstBindings).toHaveLength(1);
      expect(firstBindings[0].name).toBe('$po');
      expect((firstBindings[0] as any).sourceRef).toBe('$occupants');
    });

    it('has a str binding for $viaOccName', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
      expect(strBindings[0].name).toBe('$viaOccName');
    });

    it('has 1 guard step: $po exists', () => {
      const guards = dsl.steps.filter(
        (s) => s.type === 'guard',
      ) as DSLGuardStep[];
      expect(guards).toHaveLength(1);
      expect(guards[0].condition).toEqual({
        kind: 'exists',
        ref: '$po',
      });
    });

    it('has 1 top-level invoke-capture: enterState -> $newState', () => {
      const calls = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      const captures = calls.filter((c) => c.varName);
      expect(captures).toHaveLength(1);

      const enterStateCall = captures[0];
      expect(enterStateCall.targetRef).toBe('$po');
      expect(enterStateCall.varName).toBe('$newState');
      expect(enterStateCall.methodName).toBe('enterState');
      expect(enterStateCall.args).toMatchObject({
        stateKindUid: '$toStateKindUid',
      });
    });

    it('has 3 top-level fact steps: 1199, 4672, 4671', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'fact',
      ) as DSLFactStep[];
      expect(facts).toHaveLength(3);

      const changedInto = facts.find(
        (f) => f.relUid === IS_CHANGED_INTO_REL,
      )!;
      expect(changedInto.lhRef).toBe('$fromStateRef');
      expect(changedInto.rhRef).toBe('$newState');

      const causeEnd = facts.find(
        (f) => f.relUid === IS_CAUSE_OF_END_OF_REL,
      )!;
      expect(causeEnd.lhRef).toBe('$viaOcc');
      expect(causeEnd.rhRef).toBe('$fromStateRef');

      const causeBegin = facts.find(
        (f) => f.relUid === IS_CAUSE_OF_BEGIN_OF_REL,
      )!;
      expect(causeBegin.lhRef).toBe('$viaOcc');
      expect(causeBegin.rhRef).toBe('$newState');
    });

    it('has 2 if blocks: viaOccurrenceUid not_exists (create) + atMs exists (temporal)', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps).toHaveLength(2);

      const createGuard = ifSteps[0];
      expect(createGuard.condition).toEqual({
        kind: 'not_exists',
        ref: '$viaOccurrenceUid',
      });
      expect(createGuard.body).toHaveLength(1);
      const createCall = createGuard.body[0] as DSLCallStep;
      expect(createCall.type).toBe('call');
      expect(createCall.methodName).toBe('create');
      expect(createCall.varName).toBe('$viaOcc');

      const atMsGuard = ifSteps[1];
      expect(atMsGuard.condition).toEqual({
        kind: 'exists',
        ref: '$atMs',
      });
      expect(atMsGuard.body).toHaveLength(2);
    });

    it('returns toState, viaOccurrence, fromState (keyed)', () => {
      const ret = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([
        { key: 'toState', ref: '$newState' },
        { key: 'viaOccurrence', ref: '$viaOcc' },
        { key: 'fromState', ref: '$fromStateRef' },
      ]);
    });
  });
});
