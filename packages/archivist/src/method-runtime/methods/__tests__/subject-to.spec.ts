import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactCaptureStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { subjectToMethod } from '../subject-to.method';

const PHYSICAL_OBJECT_UID = 730044;
const DEFAULT_SUBJECT_ROLE_UID = 5644;

describe('subjectTo method definition (#732)', () => {
  const method = subjectToMethod;

  it('has the correct name and kindUid (Physical Object)', () => {
    expect(method.name).toBe('subjectTo');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares occurrenceKindUid (required), occurrenceUid (optional), and roleUid (optional)', () => {
    expect(method.params).toHaveLength(3);
    const occKind = method.params.find(
      (p) => p.name === 'occurrenceKindUid',
    )!;
    expect(occKind.type).toBe('number');
    expect(occKind.required).toBe(true);

    const occUid = method.params.find(
      (p) => p.name === 'occurrenceUid',
    )!;
    expect(occUid.type).toBe('number');
    expect(occUid.required).toBe(false);

    const role = method.params.find((p) => p.name === 'roleUid')!;
    expect(role.type).toBe('number');
    expect(role.required).toBe(false);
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

    it('binds $poRef, $occKindRef, and $occ (optional) as refs', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const names = refBindings.map((b) => b.name);
      expect(names).toContain('$poRef');
      expect(names).toContain('$occKindRef');
      expect(names).toContain('$occ');
      const occBinding = refBindings.find((b) => b.name === '$occ')!;
      expect((occBinding as any).optional).toBe(true);
    });

    it('has a str binding for $occName', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
      expect(strBindings[0].name).toBe('$occName');
    });

    it('has THREE if blocks: occurrenceUid not_exists (create), roleUid not_exists, roleUid exists', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps).toHaveLength(3);

      expect(ifSteps[0].condition).toEqual({
        kind: 'not_exists',
        ref: '$occurrenceUid',
      });
      expect(ifSteps[0].body).toHaveLength(1);
      const createCall = ifSteps[0].body[0] as DSLCallStep;
      expect(createCall.type).toBe('call');
      expect(createCall.methodName).toBe('createOccurrence');
      expect(createCall.varName).toBe('$occ');
    });

    it('second if block: $roleUid not_exists → fact-capture with literal 5644', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps[1].condition).toEqual({
        kind: 'not_exists',
        ref: '$roleUid',
      });
      expect(ifSteps[1].body).toHaveLength(1);
      const fact = ifSteps[1].body[0] as DSLFactCaptureStep;
      expect(fact.type).toBe('factCapture');
      expect(fact.varName).toBe('$invFact');
      expect(fact.lhRef).toBe('$occ');
      expect(fact.relUid).toBe(DEFAULT_SUBJECT_ROLE_UID);
      expect(fact.rhRef).toBe('$poRef');
    });

    it('third if block: $roleUid exists → fact-capture with $roleUid', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps[2].condition).toEqual({
        kind: 'exists',
        ref: '$roleUid',
      });
      expect(ifSteps[2].body).toHaveLength(1);
      const fact = ifSteps[2].body[0] as DSLFactCaptureStep;
      expect(fact.type).toBe('factCapture');
      expect(fact.varName).toBe('$invFact');
      expect(fact.lhRef).toBe('$occ');
      expect(fact.relUid).toBe('$roleUid');
      expect(fact.rhRef).toBe('$poRef');
    });

    it('returns occurrence and involvementFact (keyed)', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([
        { key: 'occurrence', ref: '$occ' },
        { key: 'involvementFact', ref: '$invFact' },
      ]);
    });
  });
});
