import { MethodRegistry } from '../method-registry';
import { MethodRuntimeService } from '../method-runtime.service';
import { MethodDefinition } from '../method-runtime.types';
import { EntityNature, QuintessentialType } from '../resolution/resolution.types';

const ANYTHING_UID = 730000;
const PHYSICAL_OBJECT_UID = 730044;
const KIND_UID = 910001;
const INDIVIDUAL_UID = 920001;

describe('MethodRuntimeService root inheritance', () => {
  let registry: MethodRegistry;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: { _getClassificationFactInternal: jest.Mock };
  let service: MethodRuntimeService;

  const getEntityMethod: MethodDefinition = {
    name: 'getEntity',
    kindUid: ANYTHING_UID,
    params: [],
    description: 'Return entity UID',
    definition: 'return $entityUid',
  };

  const getSupertypesMethod: MethodDefinition = {
    name: 'getSupertypes',
    kindUid: ANYTHING_UID,
    params: [],
    description: 'Get supertypes',
    definition: 'return $entityUid',
  };

  beforeEach(() => {
    registry = new MethodRegistry();
    interpreter = { execute: jest.fn().mockResolvedValue({ returnUids: [INDIVIDUAL_UID] }) };
    resolutionService = {
      resolve: jest.fn().mockResolvedValue({
        type: 'resolved',
        entities: [],
        facts: [],
        raw: { returnUids: [INDIVIDUAL_UID] },
      }),
    };
    typeDetector = { detect: jest.fn() };
    cacheService = { lineageOf: jest.fn() };
    gellishBaseService = { _getClassificationFactInternal: jest.fn() };

    service = new MethodRuntimeService(
      registry,
      interpreter as any,
      {} as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      {} as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  it('resolve() should inherit a root-registered method for an individual', async () => {
    registry.register(getEntityMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    gellishBaseService._getClassificationFactInternal.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([PHYSICAL_OBJECT_UID, ANYTHING_UID]);

    const result = await service.resolve(INDIVIDUAL_UID, 'getEntity', []);

    expect(result.resolvedFrom).toBe(ANYTHING_UID);
    expect(result.chain).toEqual([PHYSICAL_OBJECT_UID, ANYTHING_UID]);
    expect(result.params).toEqual([]);
  });

  it('resolve() should inherit a root-registered method for a kind', async () => {
    registry.register(getSupertypesMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.KIND,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    cacheService.lineageOf.mockResolvedValue([KIND_UID, PHYSICAL_OBJECT_UID, ANYTHING_UID]);

    const result = await service.resolve(KIND_UID, 'getSupertypes', []);

    expect(result.resolvedFrom).toBe(ANYTHING_UID);
    expect(result.chain).toEqual([KIND_UID, PHYSICAL_OBJECT_UID, ANYTHING_UID]);
  });

  it('listMethods() should show root methods as inherited from ANYTHING', async () => {
    registry.register(getEntityMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    gellishBaseService._getClassificationFactInternal.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([PHYSICAL_OBJECT_UID, ANYTHING_UID]);

    const methods = await service.listMethods(INDIVIDUAL_UID, []);

    expect(methods).toContainEqual(
      expect.objectContaining({
        name: 'getEntity',
        definedOn: ANYTHING_UID,
        inherited: true,
      }),
    );
  });

  it('invoke() should dispatch through ANYTHING when the root method is not defined lower in the chain', async () => {
    registry.register(getEntityMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    gellishBaseService._getClassificationFactInternal.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([PHYSICAL_OBJECT_UID, ANYTHING_UID]);

    await service.invoke(INDIVIDUAL_UID, 'getEntity', {}, [111]);

    expect(interpreter.execute).toHaveBeenCalledWith(
      'return $entityUid',
      expect.objectContaining({
        entityUid: INDIVIDUAL_UID,
        kindUid: PHYSICAL_OBJECT_UID,
        visibleCollections: [111],
      }),
    );
    expect(resolutionService.resolve).toHaveBeenCalled();
  });
});
