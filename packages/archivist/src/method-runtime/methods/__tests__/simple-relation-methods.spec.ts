import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLFactStep } from '../../method-runtime.types';
import { connectMethod } from '../connect.method';
import { makePartOfMethod } from '../make-part-of.method';
import { putInMethod } from '../put-in.method';
import { locateMethod } from '../locate.method';

const PHYSICAL_OBJECT_UID = 730044;

// Note: addParticipant moved from this list at #691 — it's now a wrapper over
// addInvolvement (invoke-based), not an inline factCapture method. Its DSL shape
// tests live in involvement-methods.spec.ts.
const allMethods = [
  { method: connectMethod, name: 'connect', kindUid: PHYSICAL_OBJECT_UID, relUid: 1487, paramName: 'targetUid' },
  { method: makePartOfMethod, name: 'makePartOf', kindUid: PHYSICAL_OBJECT_UID, relUid: 1190, paramName: 'wholeUid' },
  { method: putInMethod, name: 'putIn', kindUid: PHYSICAL_OBJECT_UID, relUid: 4692, paramName: 'containerUid' },
  { method: locateMethod, name: 'locate', kindUid: PHYSICAL_OBJECT_UID, relUid: 5138, paramName: 'locationUid' },
];

describe('Simple relation method definitions', () => {
  describe.each(allMethods)('$name', ({ method, name, kindUid, relUid, paramName }) => {
    it('should have the correct name', () => {
      expect(method.name).toBe(name);
    });

    it('should have the correct kindUid', () => {
      expect(method.kindUid).toBe(kindUid);
    });

    it('should have exactly one required param', () => {
      expect(method.params).toHaveLength(1);
      expect(method.params[0].name).toBe(paramName);
      expect(method.params[0].type).toBe('number');
      expect(method.params[0].required).toBe(true);
    });

    it('should have a description', () => {
      expect(method.description).toBeTruthy();
    });

    it('should parse without errors', () => {
      const parsed = parseMethodDSL(method.definition);
      expect(parsed.bindings.length).toBeGreaterThanOrEqual(2);
      expect(parsed.steps.length).toBe(2); // factCapture + return
    });

    it(`should produce a fact-capture step with rel_type ${relUid}`, () => {
      const parsed = parseMethodDSL(method.definition);
      const step = parsed.steps[0];
      expect(step.type).toBe('factCapture');
      expect((step as any).relUid).toBe(relUid);
      expect((step as any).varName).toBe('$f');
    });

    it('should have a return step referencing $f', () => {
      const parsed = parseMethodDSL(method.definition);
      const returnStep = parsed.steps[1];
      expect(returnStep.type).toBe('return');
      expect((returnStep as any).entries).toEqual([{ key: 'f', ref: '$f' }]);
    });

    it('should have no bracket metadata', () => {
      const parsed = parseMethodDSL(method.definition);
      const step = parsed.steps[0] as DSLFactStep;
      expect(step.metadata).toEqual({});
    });

    it('should bind both entityRef and target ref', () => {
      const parsed = parseMethodDSL(method.definition);
      const refBindings = parsed.bindings.filter((b) => b.type === 'ref');
      expect(refBindings).toHaveLength(2);

      // First binding should reference entityUid
      const entityBinding = refBindings.find(
        (b) => b.type === 'ref' && b.uidVar === '$entityUid',
      );
      expect(entityBinding).toBeDefined();
    });
  });
});
