import { MethodInterpreterService } from '../method-interpreter.service';
import { MethodContext } from '../../method-runtime.types';

describe('MethodInterpreterService', () => {
  let interpreter: MethodInterpreterService;
  let mockCtx: MethodContext;
  let submitBinaryFactCalls: any[];
  let factUidCounter: number;

  beforeEach(() => {
    interpreter = new MethodInterpreterService();
    submitBinaryFactCalls = [];
    factUidCounter = 9000;

    // Track temp UID → real UID mapping to simulate Archivist behavior
    let entityUidCounter = 500000;

    const mockSubmitBinaryFact = jest.fn().mockImplementation(async (fact) => {
      factUidCounter++;
      const returnFact = { ...fact, fact_uid: factUidCounter };

      // Simulate temp UID resolution: if lh/rh is 1-99, assign a real UID
      if (fact.lh_object_uid >= 1 && fact.lh_object_uid <= 99) {
        returnFact.lh_object_uid = ++entityUidCounter;
      }
      if (fact.rh_object_uid >= 1 && fact.rh_object_uid <= 99) {
        returnFact.rh_object_uid = ++entityUidCounter;
      }

      submitBinaryFactCalls.push({ input: fact, output: returnFact });
      return returnFact;
    });

    const mockGetNames = jest.fn().mockImplementation(async (uid: number) => {
      const nameMap: Record<number, string[]> = {
        100001: ['My Telescope'],
        100002: ['width'],
        100003: ['green'],
        100004: ['rational number'],
        100005: ['centimetre'],
        1225: ['is classified as a'],
        1726: ['is a qualification of'],
        1727: ['has as aspect'],
        5020: ['is qualified as'],
        5025: ['has on scale as value'],
      };
      return nameMap[uid] ?? [String(uid)];
    });

    mockCtx = {
      factService: {
        submitBinaryFact: mockSubmitBinaryFact,
      } as any,
      gellishBaseService: {
        getNames: mockGetNames,
      } as any,
      cacheService: {} as any,
      entityUid: 100001,
      kindUid: 730044,
      visibleCollections: [999],
      params: {},
    };
  });

  describe('addQualifiedAspect', () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $qualificationRef = $qualificationUid.$qualificationName
$aspect > 1225 > $aspectKindRef
$aspect > 5020 > $qualificationRef
$entityRef > 1727 > $aspect
    `.trim();

    it('should create 3 facts for a qualified aspect', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(3);
      expect(submitBinaryFactCalls).toHaveLength(3);
    });

    it('should use correct relation UIDs in order', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      await interpreter.execute(definition, mockCtx);

      expect(submitBinaryFactCalls[0].input.rel_type_uid).toBe(1225);
      expect(submitBinaryFactCalls[1].input.rel_type_uid).toBe(5020);
      expect(submitBinaryFactCalls[2].input.rel_type_uid).toBe(1727);
    });

    it('should set temp UID on first fact LH (new entity)', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      await interpreter.execute(definition, mockCtx);

      // First fact: aspect (temp UID 1) > 1225 > aspectKindUid
      expect(submitBinaryFactCalls[0].input.lh_object_uid).toBe(1);
      expect(submitBinaryFactCalls[0].input.rh_object_uid).toBe(100002);
    });

    it('should use resolved aspect UID in subsequent facts', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      await interpreter.execute(definition, mockCtx);

      // After first fact, temp UID 1 resolves to a real UID
      const aspectRealUid = submitBinaryFactCalls[0].output.lh_object_uid;

      // Second fact: aspect (real) > 5020 > qualification
      expect(submitBinaryFactCalls[1].input.lh_object_uid).toBe(aspectRealUid);

      // Third fact: entity > 1727 > aspect (real)
      expect(submitBinaryFactCalls[2].input.rh_object_uid).toBe(aspectRealUid);
    });

    it('should resolve names via getNames for missing name params', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      await interpreter.execute(definition, mockCtx);

      // Aspect entity name should be "My Telescope-width"
      expect(submitBinaryFactCalls[0].input.lh_object_name).toBe(
        'My Telescope-width',
      );

      // aspectKindRef name resolved
      expect(submitBinaryFactCalls[0].input.rh_object_name).toBe('width');

      // qualificationRef name resolved
      expect(submitBinaryFactCalls[1].input.rh_object_name).toBe('green');
    });

    it('should set collection_uid from visibleCollections', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      await interpreter.execute(definition, mockCtx);

      for (const call of submitBinaryFactCalls) {
        expect(call.input.collection_uid).toBe(999);
      }
    });

    it('should return first new entity UID as entityUid', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        qualificationUid: 100003,
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.entityUid).toBe(
        submitBinaryFactCalls[0].output.lh_object_uid,
      );
    });
  });

  describe('addQuantitativeAspect', () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $value = new($valueStr)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
    `.trim();

    it('should create 4 facts for a quantitative aspect', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        valueStr: '120',
        scalarKind: 100004,
        unit: 100005,
        unitName: 'cm',
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(4);
      expect(submitBinaryFactCalls).toHaveLength(4);
    });

    it('should use correct relation UIDs in order', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        valueStr: '120',
        scalarKind: 100004,
        unit: 100005,
        unitName: 'cm',
      };

      await interpreter.execute(definition, mockCtx);

      expect(submitBinaryFactCalls[0].input.rel_type_uid).toBe(1225);
      expect(submitBinaryFactCalls[1].input.rel_type_uid).toBe(1726);
      expect(submitBinaryFactCalls[2].input.rel_type_uid).toBe(5025);
      expect(submitBinaryFactCalls[3].input.rel_type_uid).toBe(1727);
    });

    it('should set UOM fields on the 5025 fact via bracket metadata', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        valueStr: '120',
        scalarKind: 100004,
        unit: 100005,
        unitName: 'cm',
      };

      await interpreter.execute(definition, mockCtx);

      // The 5025 fact (index 2) should have uom_uid and uom_name
      const scaleFact = submitBinaryFactCalls[2].input;
      expect(scaleFact.uom_uid).toBe(100005);
      expect(scaleFact.uom_name).toBe('cm');
    });

    it('should chain temp UIDs correctly across all 4 facts', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        valueStr: '120',
        scalarKind: 100004,
        unit: 100005,
        unitName: 'cm',
      };

      await interpreter.execute(definition, mockCtx);

      const aspectRealUid = submitBinaryFactCalls[0].output.lh_object_uid;
      const valueRealUid = submitBinaryFactCalls[1].output.lh_object_uid;

      // Fact 3 (5025): aspect → value
      expect(submitBinaryFactCalls[2].input.lh_object_uid).toBe(aspectRealUid);
      expect(submitBinaryFactCalls[2].input.rh_object_uid).toBe(valueRealUid);

      // Fact 4 (1727): entity → aspect
      expect(submitBinaryFactCalls[3].input.lh_object_uid).toBe(100001);
      expect(submitBinaryFactCalls[3].input.rh_object_uid).toBe(aspectRealUid);
    });

    it('should use value name expression for new value entity', async () => {
      mockCtx.params = {
        aspectKindUid: 100002,
        valueStr: '120',
        scalarKind: 100004,
        unit: 100005,
        unitName: 'cm',
      };

      await interpreter.execute(definition, mockCtx);

      // Value entity name should be "120" (from $valueStr param)
      expect(submitBinaryFactCalls[1].input.lh_object_name).toBe('120');
    });
  });

  describe('error handling', () => {
    it('should throw on unresolved reference in fact step', async () => {
      const definition = `
let $ref = $uid.$name
$ref > 1225 > $missing
      `.trim();

      mockCtx.params = { uid: 123 };

      await expect(
        interpreter.execute(definition, mockCtx),
      ).rejects.toThrow('Unresolved reference');
    });
  });
});
