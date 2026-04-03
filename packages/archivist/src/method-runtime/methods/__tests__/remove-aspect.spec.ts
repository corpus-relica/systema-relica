import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLDeprecateStep, DSLDeleteStep, DSLForEachStep } from '../../method-runtime.types';
import { removeAspectMethod } from '../remove-aspect.method';

const PHYSICAL_OBJECT_UID = 730044;

describe('removeAspect method definition', () => {
  it('should have the correct name', () => {
    expect(removeAspectMethod.name).toBe('removeAspect');
  });

  it('should have the correct kindUid', () => {
    expect(removeAspectMethod.kindUid).toBe(PHYSICAL_OBJECT_UID);
  });

  it('should have two required params: factUid and aspectUid', () => {
    expect(removeAspectMethod.params).toHaveLength(2);

    const factUidParam = removeAspectMethod.params.find(p => p.name === 'factUid');
    expect(factUidParam).toBeDefined();
    expect(factUidParam!.type).toBe('number');
    expect(factUidParam!.required).toBe(true);

    const aspectUidParam = removeAspectMethod.params.find(p => p.name === 'aspectUid');
    expect(aspectUidParam).toBeDefined();
    expect(aspectUidParam!.type).toBe('number');
    expect(aspectUidParam!.required).toBe(true);
  });

  it('should have a description', () => {
    expect(removeAspectMethod.description).toBeTruthy();
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(removeAspectMethod.definition);
    });

    it('should have one query binding (destructured)', () => {
      const queryBindings = dsl.bindings.filter(b => b.type === 'query');
      expect(queryBindings).toHaveLength(1);
      expect(queryBindings[0].type).toBe('query');
    });

    it('should query aspectUid > 5025 > * for value entities', () => {
      const queryBinding = dsl.bindings.find(b => b.type === 'query') as any;
      expect(queryBinding.pattern.lh).toBe('$aspectUid');
      expect(queryBinding.pattern.relUid).toBe(5025);
      expect(queryBinding.pattern.rh).toBe('*');
    });

    it('should destructure query into $valueFacts and $valueEntities', () => {
      const queryBinding = dsl.bindings.find(b => b.type === 'query') as any;
      expect(queryBinding.destructuredNames).toEqual(['$valueFacts', '$valueEntities']);
    });

    it('should have 3 steps: deprecate, for_each, delete', () => {
      expect(dsl.steps).toHaveLength(3);
      expect(dsl.steps[0].type).toBe('deprecate');
      expect(dsl.steps[1].type).toBe('for_each');
      expect(dsl.steps[2].type).toBe('delete');
    });

    it('should deprecate $factUid', () => {
      const step = dsl.steps[0] as DSLDeprecateStep;
      expect(step.factRef).toBe('$factUid');
    });

    it('should for_each iterate over $valueFacts, $valueEntities', () => {
      const step = dsl.steps[1] as DSLForEachStep;
      expect(step.loopVars).toEqual(['$vf', '$ve']);
      expect(step.collections).toEqual(['$valueFacts', '$valueEntities']);
    });

    it('should delete $ve inside for_each body', () => {
      const forEachStep = dsl.steps[1] as DSLForEachStep;
      expect(forEachStep.body).toHaveLength(1);
      expect(forEachStep.body[0].type).toBe('delete');
      expect((forEachStep.body[0] as DSLDeleteStep).entityRef).toBe('$ve');
    });

    it('should delete $aspectUid as the final step', () => {
      const step = dsl.steps[2] as DSLDeleteStep;
      expect(step.entityRef).toBe('$aspectUid');
    });
  });
});
