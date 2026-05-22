import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import {
  DSLDeprecateStep,
  DSLFactCaptureStep,
  DSLForEachStep,
  DSLQueryBinding,
  DSLReturnStep,
} from '../../method-runtime.types';
import { addInvolvementOccurrenceMethod } from '../add-involvement-occurrence.method';
import { addInvolvementPhysicalObjectMethod } from '../add-involvement-physical-object.method';
import { removeInvolvementOccurrenceMethod } from '../remove-involvement-occurrence.method';
import { removeInvolvementPhysicalObjectMethod } from '../remove-involvement-physical-object.method';
import { addParticipantMethod } from '../add-participant.method';
import { removeParticipantMethod } from '../remove-participant.method';
import { DSLCallStep } from '../../method-runtime.types';

const OCCURRENCE_UID = 193671;
const PHYSICAL_OBJECT_UID = 730044;

describe('addInvolvement (Occurrence side) method definition', () => {
  const method = addInvolvementOccurrenceMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('addInvolvement');
    expect(method.kindUid).toBe(OCCURRENCE_UID);
  });

  it('declares objectUid (number, required) and involvementRelUid (number, required)', () => {
    expect(method.params).toHaveLength(2);
    const object = method.params.find((p) => p.name === 'objectUid')!;
    expect(object.type).toBe('number');
    expect(object.required).toBe(true);
    const rel = method.params.find((p) => p.name === 'involvementRelUid')!;
    expect(rel.type).toBe('number');
    expect(rel.required).toBe(true);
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

    it('produces exactly one factCapture step with parameterized rel $involvementRelUid', () => {
      const fc = dsl.steps.find(
        (s) => s.type === 'factCapture',
      ) as DSLFactCaptureStep;
      expect(fc).toBeDefined();
      expect(fc.varName).toBe('$f');
      expect(fc.lhRef).toBe('$occRef');
      expect(fc.relUid).toBe('$involvementRelUid');
      expect(fc.rhRef).toBe('$objRef');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(ret).toBeDefined();
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });

    it('has exactly 2 ref bindings: $occRef (from $entityUid/$entityName) and $objRef (from $objectUid/$objectName)', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);
      const occ = refBindings.find((b) => b.name === '$occRef')! as any;
      expect(occ.uidVar).toBe('$entityUid');
      expect(occ.nameVar).toBe('$entityName');
      const obj = refBindings.find((b) => b.name === '$objRef')! as any;
      expect(obj.uidVar).toBe('$objectUid');
      expect(obj.nameVar).toBe('$objectName');
    });
  });
});

describe('addInvolvement (Physical Object side) method definition', () => {
  const method = addInvolvementPhysicalObjectMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('addInvolvement');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares occurrenceUid (number, required) and involvementRelUid (number, required)', () => {
    expect(method.params).toHaveLength(2);
    const occ = method.params.find((p) => p.name === 'occurrenceUid')!;
    expect(occ.type).toBe('number');
    expect(occ.required).toBe(true);
    const rel = method.params.find((p) => p.name === 'involvementRelUid')!;
    expect(rel.type).toBe('number');
    expect(rel.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('produces a factCapture step with occurrence on lh and ambient entity on rh (same fact shape)', () => {
      const fc = dsl.steps.find(
        (s) => s.type === 'factCapture',
      ) as DSLFactCaptureStep;
      expect(fc).toBeDefined();
      expect(fc.lhRef).toBe('$occRef');
      expect(fc.relUid).toBe('$involvementRelUid');
      expect(fc.rhRef).toBe('$objRef');
    });

    it('binds $occRef from $occurrenceUid (param) and $objRef from $entityUid (ambient)', () => {
      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const occ = refBindings.find((b) => b.name === '$occRef')! as any;
      expect(occ.uidVar).toBe('$occurrenceUid');
      expect(occ.nameVar).toBe('$occurrenceName');
      const obj = refBindings.find((b) => b.name === '$objRef')! as any;
      expect(obj.uidVar).toBe('$entityUid');
      expect(obj.nameVar).toBe('$entityName');
    });

    it('returns $f', () => {
      const ret = dsl.steps.find(
        (s) => s.type === 'return',
      ) as DSLReturnStep;
      expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
    });
  });
});

describe('removeInvolvement (Occurrence side) method definition', () => {
  const method = removeInvolvementOccurrenceMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('removeInvolvement');
    expect(method.kindUid).toBe(OCCURRENCE_UID);
  });

  it('declares objectUid (number, required) and involvementRelUid (number, required)', () => {
    expect(method.params).toHaveLength(2);
    expect(method.params.find((p) => p.name === 'objectUid')!.required).toBe(true);
    expect(method.params.find((p) => p.name === 'involvementRelUid')!.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('has a destructured query binding with pattern $occRef > $involvementRelUid > $objRef', () => {
      const queryBinding = dsl.bindings.find(
        (b) => b.type === 'query',
      ) as DSLQueryBinding;
      expect(queryBinding).toBeDefined();
      expect(queryBinding.destructuredNames).toEqual(['$facts', '$entities']);
      expect(queryBinding.pattern).toEqual({
        lh: '$occRef',
        relUid: '$involvementRelUid',
        rh: '$objRef',
      });
    });

    it('has a single for_each step that deprecates each matched fact', () => {
      const forEachSteps = dsl.steps.filter((s) => s.type === 'for_each') as DSLForEachStep[];
      expect(forEachSteps).toHaveLength(1);
      const step = forEachSteps[0];
      expect(step.loopVars).toEqual(['$f', '$e']);
      expect(step.collections).toEqual(['$facts', '$entities']);
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('deprecate');
      expect((step.body[0] as DSLDeprecateStep).factRef).toBe('$f');
    });
  });
});

describe('removeInvolvement (Physical Object side) method definition', () => {
  const method = removeInvolvementPhysicalObjectMethod;

  it('has the correct name and kindUid', () => {
    expect(method.name).toBe('removeInvolvement');
    expect(method.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('declares occurrenceUid (number, required) and involvementRelUid (number, required)', () => {
    expect(method.params).toHaveLength(2);
    expect(method.params.find((p) => p.name === 'occurrenceUid')!.required).toBe(true);
    expect(method.params.find((p) => p.name === 'involvementRelUid')!.required).toBe(true);
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(method.definition);
    });

    it('queries with occurrence ref on lh and ambient entity on rh (same fact shape as Occurrence side)', () => {
      const queryBinding = dsl.bindings.find(
        (b) => b.type === 'query',
      ) as DSLQueryBinding;
      expect(queryBinding.pattern.lh).toBe('$occRef');
      expect(queryBinding.pattern.rh).toBe('$objRef');
      expect(queryBinding.pattern.relUid).toBe('$involvementRelUid');

      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      const occ = refBindings.find((b) => b.name === '$occRef')! as any;
      expect(occ.uidVar).toBe('$occurrenceUid');
      const obj = refBindings.find((b) => b.name === '$objRef')! as any;
      expect(obj.uidVar).toBe('$entityUid');
    });

    it('has a for_each step that deprecates each matched fact', () => {
      const forEachSteps = dsl.steps.filter((s) => s.type === 'for_each') as DSLForEachStep[];
      expect(forEachSteps).toHaveLength(1);
      expect(forEachSteps[0].body[0].type).toBe('deprecate');
    });
  });
});

describe('addParticipant (rewired as wrapper over addInvolvement at #691)', () => {
  const method = addParticipantMethod;

  it('has the correct name, kindUid, and participantUid param', () => {
    expect(method.name).toBe('addParticipant');
    expect(method.kindUid).toBe(OCCURRENCE_UID);
    expect(method.params).toHaveLength(1);
    expect(method.params[0].name).toBe('participantUid');
  });

  it('DSL dispatches via invoke: to addInvolvement with relUid 5644 hardcoded', () => {
    const dsl = parseMethodDSL(method.definition);
    const call = dsl.steps.find((s) => s.type === 'call') as DSLCallStep;
    expect(call).toBeDefined();
    expect(call.methodName).toBe('addInvolvement');
    expect(call.targetRef).toBe('$entityRef');
    expect(call.args).toEqual({
      objectUid: '$participantUid',
      involvementRelUid: '$relUid',
    });
  });

  it('captures the invoke result and returns it', () => {
    const dsl = parseMethodDSL(method.definition);
    const call = dsl.steps.find((s) => s.type === 'call') as DSLCallStep;
    expect(call.varName).toBe('$f');
    const ret = dsl.steps.find((s) => s.type === 'return') as DSLReturnStep;
    expect(ret.entries).toEqual([{ key: 'f', ref: '$f' }]);
  });
});

describe('removeParticipant (rewired as wrapper over removeInvolvement at #691)', () => {
  const method = removeParticipantMethod;

  it('has new (participantUid) signature — factUid param removed', () => {
    expect(method.name).toBe('removeParticipant');
    expect(method.kindUid).toBe(OCCURRENCE_UID);
    expect(method.params).toHaveLength(1);
    expect(method.params[0].name).toBe('participantUid');
    expect(method.params.find((p) => p.name === 'factUid')).toBeUndefined();
  });

  it('DSL dispatches via invoke: to removeInvolvement with relUid 5644 hardcoded', () => {
    const dsl = parseMethodDSL(method.definition);
    const call = dsl.steps.find((s) => s.type === 'call') as DSLCallStep;
    expect(call).toBeDefined();
    expect(call.methodName).toBe('removeInvolvement');
    expect(call.targetRef).toBe('$entityRef');
    expect(call.args).toEqual({
      objectUid: '$participantUid',
      involvementRelUid: '$relUid',
    });
  });

  it('does not capture the invoke result (no return step)', () => {
    const dsl = parseMethodDSL(method.definition);
    const call = dsl.steps.find((s) => s.type === 'call') as DSLCallStep;
    expect(call.varName).toBeUndefined();
    const ret = dsl.steps.find((s) => s.type === 'return');
    expect(ret).toBeUndefined();
  });
});

describe('Fact-shape symmetry between dual methods (same fact in DB regardless of perspective)', () => {
  it('addInvolvement Occurrence and PO sides produce identical lh/rel/rh slot shapes (both: occurrence > relUid > physicalObject)', () => {
    const occDsl = parseMethodDSL(addInvolvementOccurrenceMethod.definition);
    const poDsl = parseMethodDSL(addInvolvementPhysicalObjectMethod.definition);

    const occFc = occDsl.steps.find((s) => s.type === 'factCapture') as DSLFactCaptureStep;
    const poFc = poDsl.steps.find((s) => s.type === 'factCapture') as DSLFactCaptureStep;

    expect(occFc.lhRef).toBe(poFc.lhRef);
    expect(occFc.relUid).toBe(poFc.relUid);
    expect(occFc.rhRef).toBe(poFc.rhRef);
  });

  it('removeInvolvement Occurrence and PO sides produce identical query-pattern slot shapes', () => {
    const occDsl = parseMethodDSL(removeInvolvementOccurrenceMethod.definition);
    const poDsl = parseMethodDSL(removeInvolvementPhysicalObjectMethod.definition);

    const occQ = occDsl.bindings.find((b) => b.type === 'query') as DSLQueryBinding;
    const poQ = poDsl.bindings.find((b) => b.type === 'query') as DSLQueryBinding;

    expect(occQ.pattern).toEqual(poQ.pattern);
  });
});
