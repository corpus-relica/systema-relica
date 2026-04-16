import { MethodBootstrapper } from '../method-bootstrapper.service';
import { MethodRegistry } from '../method-registry';

const PHYSICAL_OBJECT_UID = 730044;
const STATE_UID = 790123;
const OCCURRENCE_UID = 193671;

const ASPECT_METHOD_NAMES = [
  'addQualifiedAspect',
  'addQuantitativeAspect',
  'removeAspect',
  'getAspects',
];

/** Occurrence-write helpers registered on both Occurrence and State (#692). */
const OCCURRENCE_BEGIN_END_METHOD_NAMES = [
  'setOccurrenceBegin',
  'setOccurrenceEnd',
];

/** State lifecycle methods registered only on State (#692). */
const STATE_LIFECYCLE_METHOD_NAMES = ['transitionState', 'exitState'];

const NON_ASPECT_METHOD_NAMES_NOT_ON_STATE = [
  'connect',
  'createKind',
  'create',
  'disconnect',
  'getEntity',
  'getConnections',
  'getParticipants',
];

describe('MethodBootstrapper', () => {
  let registry: MethodRegistry;
  let bootstrapper: MethodBootstrapper;

  beforeEach(() => {
    registry = new MethodRegistry();
    bootstrapper = new MethodBootstrapper(registry);
    bootstrapper.onModuleInit();
  });

  describe('aspect methods registered on both Physical Object and State (#689)', () => {
    it.each(ASPECT_METHOD_NAMES)(
      '%s is registered on Physical Object (730044)',
      (name) => {
        expect(registry.lookup(PHYSICAL_OBJECT_UID, name)).toBeDefined();
      },
    );

    it.each(ASPECT_METHOD_NAMES)(
      '%s is registered on State (790123)',
      (name) => {
        expect(registry.lookup(STATE_UID, name)).toBeDefined();
      },
    );

    it.each(ASPECT_METHOD_NAMES)(
      '%s has identical definition and params on both kinds',
      (name) => {
        const onPO = registry.lookup(PHYSICAL_OBJECT_UID, name);
        const onState = registry.lookup(STATE_UID, name);
        expect(onPO).toBeDefined();
        expect(onState).toBeDefined();
        expect(onState!.definition).toBe(onPO!.definition);
        expect(onState!.params).toEqual(onPO!.params);
        expect(onState!.name).toBe(onPO!.name);
        expect(onState!.kindUid).toBe(STATE_UID);
        expect(onPO!.kindUid).toBe(PHYSICAL_OBJECT_UID);
      },
    );
  });

  describe('non-aspect methods are NOT registered on State (regression guard)', () => {
    it.each(NON_ASPECT_METHOD_NAMES_NOT_ON_STATE)(
      '%s is not registered on State (790123)',
      (name) => {
        expect(registry.lookup(STATE_UID, name)).toBeUndefined();
      },
    );

    it('aspect methods + occurrence-write helpers + state lifecycle methods are registered on State', () => {
      const stateMethods = registry.listForKind(STATE_UID);
      const stateMethodNames = stateMethods.map((m) => m.name).sort();
      expect(stateMethodNames).toEqual(
        [
          ...ASPECT_METHOD_NAMES,
          ...OCCURRENCE_BEGIN_END_METHOD_NAMES,
          ...STATE_LIFECYCLE_METHOD_NAMES,
        ].sort(),
      );
    });
  });

  describe('state lifecycle methods registered on State only (#692)', () => {
    it.each(STATE_LIFECYCLE_METHOD_NAMES)(
      '%s is registered on State (790123)',
      (name) => {
        expect(registry.lookup(STATE_UID, name)).toBeDefined();
      },
    );

    it.each(STATE_LIFECYCLE_METHOD_NAMES)(
      '%s is NOT registered on Physical Object (730044)',
      (name) => {
        expect(registry.lookup(PHYSICAL_OBJECT_UID, name)).toBeUndefined();
      },
    );
  });

  describe('aspect method registration is not duplicated on Physical Object', () => {
    it.each(ASPECT_METHOD_NAMES)(
      '%s appears exactly once in Physical Object methods',
      (name) => {
        const poMethods = registry.listForKind(PHYSICAL_OBJECT_UID);
        const matches = poMethods.filter((m) => m.name === name);
        expect(matches).toHaveLength(1);
      },
    );
  });

  describe('occurrence-write helpers registered on both Occurrence and State (#692)', () => {
    it.each(OCCURRENCE_BEGIN_END_METHOD_NAMES)(
      '%s is registered on Occurrence (193671)',
      (name) => {
        expect(registry.lookup(OCCURRENCE_UID, name)).toBeDefined();
      },
    );

    it.each(OCCURRENCE_BEGIN_END_METHOD_NAMES)(
      '%s is registered on State (790123)',
      (name) => {
        expect(registry.lookup(STATE_UID, name)).toBeDefined();
      },
    );

    it.each(OCCURRENCE_BEGIN_END_METHOD_NAMES)(
      '%s has identical definition and params on both kinds',
      (name) => {
        const onOccurrence = registry.lookup(OCCURRENCE_UID, name);
        const onState = registry.lookup(STATE_UID, name);
        expect(onOccurrence).toBeDefined();
        expect(onState).toBeDefined();
        expect(onState!.definition).toBe(onOccurrence!.definition);
        expect(onState!.params).toEqual(onOccurrence!.params);
        expect(onState!.name).toBe(onOccurrence!.name);
        expect(onState!.kindUid).toBe(STATE_UID);
        expect(onOccurrence!.kindUid).toBe(OCCURRENCE_UID);
      },
    );
  });
});
