import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLDeprecateStep, DSLForEachStep, DSLQueryBinding } from '../../method-runtime.types';
import { disconnectMethod } from '../disconnect.method';
import { removePartMethod } from '../remove-part.method';
import { takeOutMethod } from '../take-out.method';
import { removeFromLocationMethod } from '../remove-from-location.method';

const PHYSICAL_OBJECT_UID = 730044;

// Note: removeParticipant moved from this list at #691 — it's now a wrapper over
// removeInvolvement (invoke-based, param renamed factUid → participantUid). Its
// DSL shape tests live in involvement-methods.spec.ts.
const simpleRemovalMethods = [
  { method: disconnectMethod, name: 'disconnect', kindUid: PHYSICAL_OBJECT_UID },
  { method: removePartMethod, name: 'removePart', kindUid: PHYSICAL_OBJECT_UID },
  { method: takeOutMethod, name: 'takeOut', kindUid: PHYSICAL_OBJECT_UID },
];

describe('Removal method definitions', () => {
  describe.each(simpleRemovalMethods)('$name', ({ method, name, kindUid }) => {
    it('should have the correct name', () => {
      expect(method.name).toBe(name);
    });

    it('should have the correct kindUid', () => {
      expect(method.kindUid).toBe(kindUid);
    });

    it('should have exactly one required param: factUid', () => {
      expect(method.params).toHaveLength(1);
      expect(method.params[0].name).toBe('factUid');
      expect(method.params[0].type).toBe('number');
      expect(method.params[0].required).toBe(true);
    });

    it('should have a description', () => {
      expect(method.description).toBeTruthy();
    });

    it('should parse to a single deprecate step', () => {
      const dsl = parseMethodDSL(method.definition);
      expect(dsl.bindings).toHaveLength(0);
      expect(dsl.steps).toHaveLength(1);
      expect(dsl.steps[0].type).toBe('deprecate');
    });

    it('should reference $factUid in the deprecate step', () => {
      const dsl = parseMethodDSL(method.definition);
      const step = dsl.steps[0] as DSLDeprecateStep;
      expect(step.factRef).toBe('$factUid');
    });
  });

  describe('removeFromLocation', () => {
    it('should have the correct name and kindUid', () => {
      expect(removeFromLocationMethod.name).toBe('removeFromLocation');
      expect(removeFromLocationMethod.kindUid).toBe(PHYSICAL_OBJECT_UID);
    });

    it('should require exactly one numeric locationUid param', () => {
      expect(removeFromLocationMethod.params).toHaveLength(1);
      expect(removeFromLocationMethod.params[0].name).toBe('locationUid');
      expect(removeFromLocationMethod.params[0].type).toBe('number');
      expect(removeFromLocationMethod.params[0].required).toBe(true);
    });

    it('should have a description', () => {
      expect(removeFromLocationMethod.description).toBeTruthy();
    });

    it('should parse to ref bindings + destructured query + for_each deprecate flow', () => {
      const dsl = parseMethodDSL(removeFromLocationMethod.definition);

      // Two ref bindings ($entityRef from ambient $entityUid/$entityName,
      // $locationRef from the $locationUid param) plus the destructured query binding.
      expect(dsl.bindings).toHaveLength(3);
      expect(dsl.steps).toHaveLength(1);

      const refBindings = dsl.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);

      const entityRef = refBindings.find((b) => b.name === '$entityRef')! as any;
      expect(entityRef.uidVar).toBe('$entityUid');
      expect(entityRef.nameVar).toBe('$entityName');

      const locationRef = refBindings.find((b) => b.name === '$locationRef')! as any;
      expect(locationRef.uidVar).toBe('$locationUid');
      expect(locationRef.nameVar).toBe('$locationName');

      const queryBinding = dsl.bindings.find((b) => b.type === 'query') as DSLQueryBinding;
      expect(queryBinding).toBeDefined();
      expect(queryBinding.destructuredNames).toEqual(['$facts', '$entities']);
      expect(queryBinding.pattern).toEqual({
        lh: '$entityRef',
        relUid: 5138,
        rh: '$locationRef',
      });

      const step = dsl.steps[0] as DSLForEachStep;
      expect(step.type).toBe('for_each');
      expect(step.loopVars).toEqual(['$f', '$e']);
      expect(step.collections).toEqual(['$facts', '$entities']);
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('deprecate');
      expect((step.body[0] as DSLDeprecateStep).factRef).toBe('$f');
    });
  });
});
