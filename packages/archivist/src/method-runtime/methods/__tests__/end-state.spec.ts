import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { endStateMethod } from '../end-state.method';

const STATE_UID = 790123;
const IS_CAUSE_OF_END_OF_REL = 4672;

describe('endState method definition (#739)', () => {
  const method = endStateMethod;

  it('has the correct name and kindUid (State)', () => {
    expect(method.name).toBe('endState');
    expect(method.kindUid).toBe(STATE_UID);
  });

  it('declares viaOccurrenceKindUid (required), viaOccurrenceUid (optional), and atMs (optional)', () => {
    expect(method.params).toHaveLength(3);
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

    it('binds $stateRef, $viaOccKindRef, and $viaOcc (optional) as refs', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const names = refBindings.map((b) => b.name);
      expect(names).toContain('$stateRef');
      expect(names).toContain('$viaOccKindRef');
      expect(names).toContain('$viaOcc');
      const viaOccBinding = refBindings.find((b) => b.name === '$viaOcc')!;
      expect((viaOccBinding as any).optional).toBe(true);
    });

    it('has a str binding for $viaOccName', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
      expect(strBindings[0].name).toBe('$viaOccName');
    });

    it('has 1 top-level fact step: $viaOcc > 4672 > $stateRef', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'fact',
      ) as DSLFactStep[];
      expect(facts).toHaveLength(1);
      expect(facts[0].lhRef).toBe('$viaOcc');
      expect(facts[0].relUid).toBe(IS_CAUSE_OF_END_OF_REL);
      expect(facts[0].rhRef).toBe('$stateRef');
    });

    it('has 2 if blocks: viaOccurrenceUid not_exists (create) + atMs exists (temporal)', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps).toHaveLength(2);

      expect(ifSteps[0].condition).toEqual({
        kind: 'not_exists',
        ref: '$viaOccurrenceUid',
      });
      expect(ifSteps[0].body).toHaveLength(1);
      const createCall = ifSteps[0].body[0] as DSLCallStep;
      expect(createCall.type).toBe('call');
      expect(createCall.methodName).toBe('create');
      expect(createCall.varName).toBe('$viaOcc');

      expect(ifSteps[1].condition).toEqual({
        kind: 'exists',
        ref: '$atMs',
      });
      expect(ifSteps[1].body).toHaveLength(1);
    });

    it('returns state and viaOccurrence (keyed)', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([
        { key: 'state', ref: '$stateRef' },
        { key: 'viaOccurrence', ref: '$viaOcc' },
      ]);
    });
  });
});
