import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLGuardStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { transitionToMethod } from '../transition-to.method';

const PHYSICAL_OBJECT_UID = 730044;

describe('transitionTo method definition (#734, #761)', () => {
  const method = transitionToMethod;

  it('has the correct name and kindUid (Physical Object)', () => {
    expect(method.name).toBe('transitionTo');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares 6 params: toStateKindUid, viaOccurrenceKindUid (required), viaOccurrenceUid, atMs, fromStateUid, fromStateKindUid (optional)', () => {
    expect(method.params).toHaveLength(6);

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

    const fromState = method.params.find(
      (p) => p.name === 'fromStateUid',
    )!;
    expect(fromState.type).toBe('number');
    expect(fromState.required).toBe(false);

    const fromStateKind = method.params.find(
      (p) => p.name === 'fromStateKindUid',
    )!;
    expect(fromStateKind.type).toBe('number');
    expect(fromStateKind.required).toBe(false);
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

    it('binds $poRef as a ref', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const names = refBindings.map((b) => b.name);
      expect(names).toContain('$poRef');
    });

    it('has a gelQuery binding for $terminalStates (GEL negation: 5448 + !1199)', () => {
      const gelQueryBindings = dsl.bindings.filter(
        (b) => b.type === 'gelQuery',
      );
      expect(gelQueryBindings).toHaveLength(1);
      expect(gelQueryBindings[0].name).toBe('$terminalStates');
      expect((gelQueryBindings[0] as any).lines).toHaveLength(2);
    });

    it('has a firstElement binding for $activeState from $terminalStates', () => {
      const firstBindings = dsl.bindings.filter(
        (b) => b.type === 'firstElement',
      );
      expect(firstBindings).toHaveLength(1);
      expect(firstBindings[0].name).toBe('$activeState');
      expect((firstBindings[0] as any).sourceRef).toBe('$terminalStates');
    });

    it('has 1 guard step: $activeState exists', () => {
      const guards = dsl.steps.filter(
        (s) => s.type === 'guard',
      ) as DSLGuardStep[];
      expect(guards).toHaveLength(1);
      expect(guards[0].condition).toEqual({
        kind: 'exists',
        ref: '$activeState',
      });
    });

    it('has a single destructured invoke-capture: changeInto with optional args', () => {
      const calls = dsl.steps.filter(
        (s) => s.type === 'call',
      ) as DSLCallStep[];
      expect(calls).toHaveLength(1);

      const call = calls[0];
      expect(call.methodName).toBe('changeInto');
      expect(call.targetRef).toBe('$activeState');
      expect(call.varName).toBeUndefined();
      expect(call.destructuredCaptures).toEqual([
        { key: 'toState', varName: '$newState' },
        { key: 'viaOccurrence', varName: '$viaOcc' },
        { key: 'fromState', varName: '$fromStateRef' },
      ]);
      expect(call.args).toMatchObject({
        toStateKindUid: '$toStateKindUid',
        viaOccurrenceKindUid: '$viaOccurrenceKindUid',
        viaOccurrenceUid: '$viaOccurrenceUid',
        atMs: '$atMs',
      });
      expect(call.optionalArgs).toEqual(
        expect.arrayContaining(['viaOccurrenceUid', 'atMs']),
      );
    });

    it('has no if-blocks (optional args replace branching)', () => {
      const ifSteps = dsl.steps.filter((s) => s.type === 'if');
      expect(ifSteps).toHaveLength(0);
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
