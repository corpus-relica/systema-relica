import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLReturnStep } from '../../method-runtime.types';

// Direction pair methods
import { getConnectedMethod } from '../get-connected.method';
import { getConnectionsMethod } from '../get-connections.method';
import { getWholesMethod } from '../get-wholes.method';
import { getPartsMethod } from '../get-parts.method';
import { getContainersMethod } from '../get-containers.method';
import { getContainedMethod } from '../get-contained.method';
import { getLocationMethod } from '../get-location.method';
import { getLocatedMethod } from '../get-located.method';

// Single direction methods
import { getAspectsMethod } from '../get-aspects.method';
import { getParticipantsMethod } from '../get-participants.method';

// Universal methods (root inherited)
import { getEntityMethod } from '../get-entity.method';
import { getKindMethod } from '../get-kind.method';
import { getSupertypesMethod } from '../get-supertypes.method';
import { getSubtypesMethod } from '../get-subtypes.method';

const ANYTHING_UID = 730000;
const PHYSICAL_OBJECT_UID = 730044;
const OCCURRENCE_UID = 193671;

describe('Read method definitions', () => {
  // =====================================================================
  // Direction pair methods — Physical Object
  // =====================================================================

  const directionPairs: Array<{
    label: string;
    forward: { method: any; relUid: number };
    reverse: { method: any; relUid: number };
  }> = [
    {
      label: 'connection (1487)',
      forward: { method: getConnectedMethod, relUid: 1487 },
      reverse: { method: getConnectionsMethod, relUid: 1487 },
    },
    {
      label: 'composition (1190)',
      forward: { method: getWholesMethod, relUid: 1190 },
      reverse: { method: getPartsMethod, relUid: 1190 },
    },
    {
      label: 'containment (4692)',
      forward: { method: getContainersMethod, relUid: 4692 },
      reverse: { method: getContainedMethod, relUid: 4692 },
    },
    {
      label: 'location (5138)',
      forward: { method: getLocationMethod, relUid: 5138 },
      reverse: { method: getLocatedMethod, relUid: 5138 },
    },
  ];

  describe.each(directionPairs)('$label', ({ forward, reverse }) => {
    describe(`forward: ${forward.method.name}`, () => {
      it('should be owned by Physical Object', () => {
        expect(forward.method.kindUid).toBe(PHYSICAL_OBJECT_UID);
      });

      it('should have no params', () => {
        expect(forward.method.params).toHaveLength(0);
      });

      it('should parse as query binding + return step', () => {
        const parsed = parseMethodDSL(forward.method.definition);
        expect(parsed.bindings).toHaveLength(2); // entity ref + query
        expect(parsed.steps).toHaveLength(1); // return

        // Query binding
        const queryBinding = parsed.bindings.find((b) => b.type === 'query');
        expect(queryBinding).toBeDefined();
        expect((queryBinding as any).pattern.relUid).toBe(forward.relUid);
        // Forward: entity is LH, wildcard is RH
        expect((queryBinding as any).pattern.lh).not.toBe('*');
        expect((queryBinding as any).pattern.rh).toBe('*');

        // Return step
        expect(parsed.steps[0].type).toBe('return');
      });
    });

    describe(`reverse: ${reverse.method.name}`, () => {
      it('should be owned by Physical Object', () => {
        expect(reverse.method.kindUid).toBe(PHYSICAL_OBJECT_UID);
      });

      it('should parse with reverse query direction', () => {
        const parsed = parseMethodDSL(reverse.method.definition);
        const queryBinding = parsed.bindings.find((b) => b.type === 'query');
        expect(queryBinding).toBeDefined();
        expect((queryBinding as any).pattern.relUid).toBe(reverse.relUid);
        // Reverse: wildcard is LH, entity is RH
        expect((queryBinding as any).pattern.lh).toBe('*');
        expect((queryBinding as any).pattern.rh).not.toBe('*');
      });
    });
  });

  // =====================================================================
  // Single direction methods
  // =====================================================================

  describe('getAspects', () => {
    it('should be owned by Physical Object', () => {
      expect(getAspectsMethod.kindUid).toBe(PHYSICAL_OBJECT_UID);
    });

    it('should query forward on relation 1727', () => {
      const parsed = parseMethodDSL(getAspectsMethod.definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(1727);
      expect((queryBinding as any).pattern.rh).toBe('*');
    });
  });

  describe('getParticipants', () => {
    it('should be owned by Occurrence', () => {
      expect(getParticipantsMethod.kindUid).toBe(OCCURRENCE_UID);
    });

    it('should query forward on relation 5644', () => {
      const parsed = parseMethodDSL(getParticipantsMethod.definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(5644);
      expect((queryBinding as any).pattern.rh).toBe('*');
    });
  });

  // =====================================================================
  // Universal methods (root inherited)
  // =====================================================================

  describe('getEntity', () => {
    it('should be registered on ANYTHING with no params', () => {
      expect(getEntityMethod.kindUid).toBe(ANYTHING_UID);
      expect(getEntityMethod.params).toHaveLength(0);
    });

    it('should parse to a single return step with no bindings', () => {
      const parsed = parseMethodDSL(getEntityMethod.definition);
      expect(parsed.bindings).toHaveLength(0);
      expect(parsed.steps).toHaveLength(1);
      expect(parsed.steps[0].type).toBe('return');
      expect((parsed.steps[0] as DSLReturnStep).entries).toEqual([{ key: 'entityUid', ref: '$entityUid' }]);
    });
  });

  describe('getKind', () => {
    it('should be registered on ANYTHING', () => {
      expect(getKindMethod.kindUid).toBe(ANYTHING_UID);
      expect(getKindMethod.name).toBe('getKind');
    });

    it('should query forward on relation 1225', () => {
      const parsed = parseMethodDSL(getKindMethod.definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect(queryBinding).toBeDefined();
      expect((queryBinding as any).pattern.relUid).toBe(1225);
      expect((queryBinding as any).pattern.rh).toBe('*');
    });
  });

  describe('getSupertypes', () => {
    it('should be registered on ANYTHING', () => {
      expect(getSupertypesMethod.kindUid).toBe(ANYTHING_UID);
      expect(getSupertypesMethod.name).toBe('getSupertypes');
    });

    it('should query forward on relation 1146', () => {
      const parsed = parseMethodDSL(getSupertypesMethod.definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(1146);
      expect((queryBinding as any).pattern.rh).toBe('*');
    });
  });

  describe('getSubtypes', () => {
    it('should be registered on ANYTHING', () => {
      expect(getSubtypesMethod.kindUid).toBe(ANYTHING_UID);
      expect(getSubtypesMethod.name).toBe('getSubtypes');
    });

    it('should query reverse on relation 1146', () => {
      const parsed = parseMethodDSL(getSubtypesMethod.definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(1146);
      expect((queryBinding as any).pattern.lh).toBe('*');
    });
  });
});
