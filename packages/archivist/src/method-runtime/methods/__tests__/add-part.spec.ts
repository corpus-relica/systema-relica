import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLCallStep,
  DSLFactCaptureStep,
  DSLIfStep,
  DSLReturnStep,
} from '../../method-runtime.types';
import { addPartMethod } from '../add-part.method';

const OCCURRENCE_UID = 193671;
const IS_PART_OF_REL = 1190;

describe('addPart method definition (#735)', () => {
  const method = addPartMethod;

  it('has the correct name and kindUid (Occurrence)', () => {
    expect(method.name).toBe('addPart');
    expect(method.kindUid).toBe(OCCURRENCE_UID);
  });

  it('declares partKindUid (required) and partUid (optional)', () => {
    expect(method.params).toHaveLength(2);
    const partKind = method.params.find((p) => p.name === 'partKindUid')!;
    expect(partKind.type).toBe('number');
    expect(partKind.required).toBe(true);

    const partUid = method.params.find((p) => p.name === 'partUid')!;
    expect(partUid.type).toBe('number');
    expect(partUid.required).toBe(false);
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

    it('binds $wholeRef, $partKindRef, and $part (optional) as refs', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const names = refBindings.map((b) => b.name);
      expect(names).toContain('$wholeRef');
      expect(names).toContain('$partKindRef');
      expect(names).toContain('$part');
      const partBinding = refBindings.find((b) => b.name === '$part')!;
      expect((partBinding as any).optional).toBe(true);
    });

    it('has a str binding for $partName', () => {
      const strBindings = dsl.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
      expect(strBindings[0].name).toBe('$partName');
    });

    it('has 1 if block: $partUid not_exists → createOccurrence capture', () => {
      const ifSteps = dsl.steps.filter(
        (s) => s.type === 'if',
      ) as DSLIfStep[];
      expect(ifSteps).toHaveLength(1);
      expect(ifSteps[0].condition).toEqual({
        kind: 'not_exists',
        ref: '$partUid',
      });
      expect(ifSteps[0].body).toHaveLength(1);
      const createCall = ifSteps[0].body[0] as DSLCallStep;
      expect(createCall.type).toBe('call');
      expect(createCall.methodName).toBe('createOccurrence');
      expect(createCall.varName).toBe('$part');
    });

    it('has 1 fact-capture step: let $compFact = $part > 1190 > $wholeRef', () => {
      const facts = dsl.steps.filter(
        (s) => s.type === 'factCapture',
      ) as DSLFactCaptureStep[];
      expect(facts).toHaveLength(1);
      expect(facts[0].varName).toBe('$compFact');
      expect(facts[0].lhRef).toBe('$part');
      expect(facts[0].relUid).toBe(IS_PART_OF_REL);
      expect(facts[0].rhRef).toBe('$wholeRef');
    });

    it('returns part and compositionFact (keyed)', () => {
      const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([
        { key: 'part', ref: '$part' },
        { key: 'compositionFact', ref: '$compFact' },
      ]);
    });
  });
});
