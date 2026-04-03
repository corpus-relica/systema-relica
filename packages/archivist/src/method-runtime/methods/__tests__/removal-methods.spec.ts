import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLDeprecateStep } from '../../method-runtime.types';
import { disconnectMethod } from '../disconnect.method';
import { removePartMethod } from '../remove-part.method';
import { takeOutMethod } from '../take-out.method';
import { removeParticipantMethod } from '../remove-participant.method';

const PHYSICAL_OBJECT_UID = 730044;
const OCCURRENCE_UID = 193671;

const allMethods = [
  { method: disconnectMethod, name: 'disconnect', kindUid: PHYSICAL_OBJECT_UID },
  { method: removePartMethod, name: 'removePart', kindUid: PHYSICAL_OBJECT_UID },
  { method: takeOutMethod, name: 'takeOut', kindUid: PHYSICAL_OBJECT_UID },
  { method: removeParticipantMethod, name: 'removeParticipant', kindUid: OCCURRENCE_UID },
];

describe('Removal method definitions', () => {
  describe.each(allMethods)('$name', ({ method, name, kindUid }) => {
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
});
