import { parseMethodDSL } from '../../dsl/method-dsl-parser';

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

// Universal methods (×5 kinds)
import { getKindMethods } from '../get-kind.method';
import { getSupertypesMethods } from '../get-supertypes.method';
import { getSubtypesMethods } from '../get-subtypes.method';

const PHYSICAL_OBJECT_UID = 730044;
const OCCURRENCE_UID = 193671;
const ROOT_KINDS = [730044, 790229, 193671, 160170, 2850];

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
  // Universal methods (×5 root kinds)
  // =====================================================================

  describe('getKind (×5)', () => {
    it('should produce 5 method definitions', () => {
      expect(getKindMethods).toHaveLength(5);
    });

    it('should register on all 5 root kinds', () => {
      const registeredKinds = getKindMethods.map((m) => m.kindUid);
      expect(registeredKinds).toEqual(expect.arrayContaining(ROOT_KINDS));
    });

    it('should all have the same name and DSL', () => {
      for (const method of getKindMethods) {
        expect(method.name).toBe('getKind');
        const parsed = parseMethodDSL(method.definition);
        const queryBinding = parsed.bindings.find((b) => b.type === 'query');
        expect((queryBinding as any).pattern.relUid).toBe(1225);
        expect((queryBinding as any).pattern.rh).toBe('*');
      }
    });
  });

  describe('getSupertypes (×5)', () => {
    it('should produce 5 method definitions', () => {
      expect(getSupertypesMethods).toHaveLength(5);
    });

    it('should register on all 5 root kinds', () => {
      const registeredKinds = getSupertypesMethods.map((m) => m.kindUid);
      expect(registeredKinds).toEqual(expect.arrayContaining(ROOT_KINDS));
    });

    it('should query forward on relation 1146', () => {
      const parsed = parseMethodDSL(getSupertypesMethods[0].definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(1146);
      expect((queryBinding as any).pattern.rh).toBe('*');
    });
  });

  describe('getSubtypes (×5)', () => {
    it('should produce 5 method definitions', () => {
      expect(getSubtypesMethods).toHaveLength(5);
    });

    it('should register on all 5 root kinds', () => {
      const registeredKinds = getSubtypesMethods.map((m) => m.kindUid);
      expect(registeredKinds).toEqual(expect.arrayContaining(ROOT_KINDS));
    });

    it('should query reverse on relation 1146', () => {
      const parsed = parseMethodDSL(getSubtypesMethods[0].definition);
      const queryBinding = parsed.bindings.find((b) => b.type === 'query');
      expect((queryBinding as any).pattern.relUid).toBe(1146);
      expect((queryBinding as any).pattern.lh).toBe('*');
    });
  });
});
