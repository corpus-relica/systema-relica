import { MethodRegistry } from '../method-registry';
import {
  MAX_CALL_DEPTH,
  MethodRuntimeService,
} from '../method-runtime.service';
import { MethodDefinition } from '../method-runtime.types';
import {
  EntityNature,
  QuintessentialType,
} from '../resolution/resolution.types';
import { MethodInterpreterService } from '../dsl';

const ANYTHING_UID = 730000;
const PHYSICAL_OBJECT_UID = 730044;
const KIND_UID = 910001;
const INDIVIDUAL_UID = 920001;
const PERIOD_KIND_UID = 2064;
const EVENT_KIND_UID = 193671;
const EVENT_INSTANCE_UID = 930001;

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
    interpreter = {
      execute: jest.fn().mockResolvedValue({ returnMap: { result: INDIVIDUAL_UID } }),
    };
    resolutionService = {
      resolve: jest.fn().mockResolvedValue({
        type: 'resolved',
        entities: [],
        facts: [],
        raw: { returnMap: { result: INDIVIDUAL_UID } },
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
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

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
    cacheService.lineageOf.mockResolvedValue([
      KIND_UID,
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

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
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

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
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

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

  it('invoke() should bind ctx.invokeMethod and callDepth=0 at the top level', async () => {
    registry.register(getEntityMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    gellishBaseService._getClassificationFactInternal.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    await service.invoke(INDIVIDUAL_UID, 'getEntity', {}, [111]);

    const calledCtx = interpreter.execute.mock.calls[0][1];
    expect(calledCtx.callDepth).toBe(0);
    expect(typeof calledCtx.invokeMethod).toBe('function');
  });
});

describe('MethodRuntimeService kind dispatch', () => {
  let registry: MethodRegistry;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: { _getClassificationFactInternal: jest.Mock };
  let service: MethodRuntimeService;

  const createMethod: MethodDefinition = {
    name: 'create',
    kindUid: PERIOD_KIND_UID,
    params: [],
    description: 'Create a period instance',
    definition: 'return $entityUid',
  };

  beforeEach(() => {
    registry = new MethodRegistry();
    interpreter = {
      execute: jest.fn().mockResolvedValue({ returnMap: { result: PERIOD_KIND_UID } }),
    };
    resolutionService = {
      resolve: jest.fn().mockResolvedValue({
        type: 'resolved',
        entities: [],
        facts: [],
        raw: { returnMap: { result: PERIOD_KIND_UID } },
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

  it('invoke() dispatches directly on a kind entity via lineageOf (no classification lookup)', async () => {
    registry.register(createMethod);

    // Target is a KIND — dispatch should walk the kind's own supertype chain
    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    });
    cacheService.lineageOf.mockResolvedValue([PERIOD_KIND_UID, ANYTHING_UID]);

    await service.invoke(PERIOD_KIND_UID, 'create', {}, [111]);

    // Direct lineage lookup on the kind itself
    expect(cacheService.lineageOf).toHaveBeenCalledWith(PERIOD_KIND_UID);
    // No classification lookup on individuals code path
    expect(
      gellishBaseService._getClassificationFactInternal,
    ).not.toHaveBeenCalled();

    // Dispatched through the interpreter with kindUid === entityUid for a kind target
    const calledCtx = interpreter.execute.mock.calls[0][1];
    expect(calledCtx.entityUid).toBe(PERIOD_KIND_UID);
    expect(calledCtx.kindUid).toBe(PERIOD_KIND_UID);
  });
});

describe('MethodRuntimeService call step dispatch', () => {
  let registry: MethodRegistry;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: { _getClassificationFactInternal: jest.Mock };
  let service: MethodRuntimeService;

  const outerMethod: MethodDefinition = {
    name: 'outer',
    kindUid: EVENT_KIND_UID,
    params: [],
    definition: '# outer method body — driven by mock interpreter',
  };
  const innerMethod: MethodDefinition = {
    name: 'inner',
    kindUid: PERIOD_KIND_UID,
    params: [],
    definition: '# inner method body — driven by mock interpreter',
  };

  beforeEach(() => {
    registry = new MethodRegistry();
    interpreter = { execute: jest.fn() };
    resolutionService = {
      resolve: jest
        .fn()
        .mockImplementation(async (raw) => ({ type: 'passthrough', raw })),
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

  it('outer method invoking an inner method via ctx.invokeMethod dispatches end-to-end', async () => {
    registry.register(outerMethod);
    registry.register(innerMethod);

    // Both targets are kinds
    typeDetector.detect.mockImplementation(async () => ({
      kind: 'entity',
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    }));

    // The outer target's lineage contains EVENT_KIND_UID; the inner target's lineage contains PERIOD_KIND_UID
    cacheService.lineageOf.mockImplementation(async (uid: number) => {
      if (uid === EVENT_INSTANCE_UID || uid === EVENT_KIND_UID) {
        return [EVENT_KIND_UID, ANYTHING_UID];
      }
      if (uid === PERIOD_KIND_UID) {
        return [PERIOD_KIND_UID, ANYTHING_UID];
      }
      return [ANYTHING_UID];
    });

    // Outer interpreter drives a nested call through ctx.invokeMethod
    let innerResult: any = null;
    interpreter.execute.mockImplementation(async (_def, ctx) => {
      if (ctx.entityUid === EVENT_KIND_UID) {
        // Outer body: call inner
        innerResult = await ctx.invokeMethod(
          PERIOD_KIND_UID,
          'inner',
          { fromOuter: true },
          ctx.visibleCollections,
          ctx.defaultCollectionId,
          ctx.collectionUid,
        );
        return {
          createdFacts: [],
          deletedFacts: [],
          innerCaptured: innerResult,
        };
      }
      if (ctx.entityUid === PERIOD_KIND_UID) {
        // Inner body: just return a canned result
        return { createdFacts: [5001], deletedFacts: [], returnMap: { result: 999999 } };
      }
      return { createdFacts: [], deletedFacts: [] };
    });

    await service.invoke(EVENT_KIND_UID, 'outer', {}, [111]);

    // Outer + inner both dispatched through the interpreter
    expect(interpreter.execute).toHaveBeenCalledTimes(2);
    // Outer + inner both resolved
    expect(resolutionService.resolve).toHaveBeenCalledTimes(2);

    // The inner was called with depth=1
    const innerCall = interpreter.execute.mock.calls.find(
      (c) => c[1].entityUid === PERIOD_KIND_UID,
    );
    expect(innerCall).toBeDefined();
    expect(innerCall![1].callDepth).toBe(1);
    expect(innerCall![1].params).toEqual({ fromOuter: true });

    // Inner result was available to the outer body
    expect(innerResult).toBeDefined();
    expect(innerResult.raw.returnMap).toEqual({ result: 999999 });
  });

  it('throws "Method call depth exceeded" when recursion breaches MAX_CALL_DEPTH', async () => {
    registry.register(outerMethod);

    typeDetector.detect.mockResolvedValue({
      kind: 'entity',
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    });
    cacheService.lineageOf.mockResolvedValue([EVENT_KIND_UID, ANYTHING_UID]);

    // Each dispatch of the outer method calls itself through invokeMethod.
    // Since there's only one registered method and it always targets EVENT_KIND_UID,
    // this recurses indefinitely until the depth guard fires.
    interpreter.execute.mockImplementation(async (_def, ctx) => {
      await ctx.invokeMethod(
        EVENT_KIND_UID,
        'outer',
        {},
        ctx.visibleCollections,
        ctx.defaultCollectionId,
        ctx.collectionUid,
      );
      return { createdFacts: [], deletedFacts: [] };
    });

    await expect(
      service.invoke(EVENT_KIND_UID, 'outer', {}, [111]),
    ).rejects.toThrow(
      new RegExp(
        `Method call depth exceeded \\(limit=${MAX_CALL_DEPTH}\\)\\. ` +
          `Invocation: outer on entity ${EVENT_KIND_UID} at depth ${MAX_CALL_DEPTH + 1}`,
      ),
    );
  });
});

/**
 * End-to-end integration using the REAL parser + REAL interpreter wired
 * into the real MethodRuntimeService. Only the data-layer dependencies
 * (fact/gellishBase/cache/conceptService/graph/resolution/typeDetector)
 * are mocked. The parser, interpreter, and the runtime→interpreter→runtime
 * call cycle execute for real — which is what actually exercises DSL call
 * steps from parse to dispatch to nested invocation.
 */
describe('MethodRuntimeService end-to-end (real parser + real interpreter)', () => {
  let registry: MethodRegistry;
  let interpreter: MethodInterpreterService;
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: {
    getNames: jest.Mock;
    _getClassificationFactInternal: jest.Mock;
  };
  let factService: { submitBinaryFacts: jest.Mock };
  let executeSpy: jest.SpyInstance;
  let service: MethodRuntimeService;

  const OUTER_KIND_UID = 930001;
  const INNER_KIND_UID = 930002;

  beforeEach(() => {
    registry = new MethodRegistry();
    interpreter = new MethodInterpreterService({ execute: jest.fn().mockResolvedValue({ facts: [], groundingFacts: [], vars: [], totalCount: 0 }) } as any);
    executeSpy = jest.spyOn(interpreter, 'execute');

    resolutionService = {
      resolve: jest
        .fn()
        .mockImplementation(async (raw) => ({ type: 'passthrough', raw })),
    };

    // Both test kinds are KIND-nature, so dispatch walks their own lineage.
    typeDetector = {
      detect: jest.fn().mockResolvedValue({
        kind: 'entity',
        nature: EntityNature.KIND,
        quintType: QuintessentialType.OCCURRENCE,
      }),
    };

    cacheService = {
      lineageOf: jest
        .fn()
        .mockImplementation(async (uid: number) => [uid, ANYTHING_UID]),
    };

    gellishBaseService = {
      getNames: jest
        .fn()
        .mockImplementation(async (uid: number) => [`entity-${uid}`]),
      _getClassificationFactInternal: jest.fn(),
    };

    factService = {
      submitBinaryFacts: jest
        .fn()
        .mockImplementation(async (facts: unknown[]) => ({ facts })),
    };

    service = new MethodRuntimeService(
      registry,
      interpreter,
      factService as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      {} as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  afterEach(() => {
    executeSpy.mockRestore();
  });

  it('outer method dispatches an inner method via "invoke:" through the real parser + interpreter + runtime cycle', async () => {
    const outerMethod: MethodDefinition = {
      name: 'outer',
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $inner = $innerKindUid.$innerKindName
invoke: create($inner)`,
    };
    const innerMethod: MethodDefinition = {
      name: 'create',
      kindUid: INNER_KIND_UID,
      params: [],
      definition: `return $entityUid`,
    };
    registry.register(outerMethod);
    registry.register(innerMethod);

    await service.invoke(
      OUTER_KIND_UID,
      'outer',
      { innerKindUid: INNER_KIND_UID, innerKindName: 'Inner Kind' },
      [111],
    );

    // Both methods were executed through the real interpreter
    expect(executeSpy).toHaveBeenCalledTimes(2);

    // Outer ran at depth 0
    const outerCall = executeSpy.mock.calls.find(
      (c) => c[1].entityUid === OUTER_KIND_UID,
    );
    expect(outerCall).toBeDefined();
    expect(outerCall![1].callDepth).toBe(0);
    expect(typeof outerCall![1].invokeMethod).toBe('function');

    // Inner ran at depth 1 — i.e. the callback-based depth threading worked
    const innerCall = executeSpy.mock.calls.find(
      (c) => c[1].entityUid === INNER_KIND_UID,
    );
    expect(innerCall).toBeDefined();
    expect(innerCall![1].callDepth).toBe(1);

    // Dispatch chain was resolved once per method
    expect(cacheService.lineageOf).toHaveBeenNthCalledWith(1, OUTER_KIND_UID);
    expect(cacheService.lineageOf).toHaveBeenNthCalledWith(2, INNER_KIND_UID);

    // Resolution ran twice: once for the inner result, then for the outer
    expect(resolutionService.resolve).toHaveBeenCalledTimes(2);

    // The inner method's `return $entityUid` resolved to INNER_KIND_UID
    // (because the inner ctx.entityUid is the target passed by the call step)
    const innerResolvedRaw = resolutionService.resolve.mock.calls[0][0];
    expect(innerResolvedRaw.returnMap).toBeDefined();
    expect(innerResolvedRaw.returnMap.entityUid).toBe(INNER_KIND_UID);

    // No facts were submitted — neither method has fact steps
    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it('outer method captures an inner method result into a ref and returns it', async () => {
    const outerMethod: MethodDefinition = {
      name: 'outer',
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $inner = $innerKindUid.$innerKindName
let $captured = invoke: create($inner)
return $captured`,
    };
    const innerMethod: MethodDefinition = {
      name: 'create',
      kindUid: INNER_KIND_UID,
      params: [],
      definition: `return $entityUid`,
    };
    registry.register(outerMethod);
    registry.register(innerMethod);

    await service.invoke(
      OUTER_KIND_UID,
      'outer',
      { innerKindUid: INNER_KIND_UID, innerKindName: 'Inner Kind' },
      [111],
    );

    // After the invoke step, the interpreter calls getNames to resolve the
    // captured ref's name — verify it was asked for the returned UID.
    expect(gellishBaseService.getNames).toHaveBeenCalledWith(INNER_KIND_UID);

    // The outer's return step pushed the captured UID into its returnMap
    // (resolution is called twice; the second is the outer's result)
    const outerResolvedRaw = resolutionService.resolve.mock.calls[1][0];
    expect(outerResolvedRaw.returnMap).toBeDefined();
    expect(outerResolvedRaw.returnMap.captured).toBe(INNER_KIND_UID);
  });

  it('depth guard fires end-to-end when real DSL bodies recurse past MAX_CALL_DEPTH', async () => {
    // Self-referencing method: calls itself indefinitely via the invoke step.
    // Uses $entityUid (always bound in context) so no params need threading.
    const recursiveMethod: MethodDefinition = {
      name: 'recurse',
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $self = $entityUid.$entityName
invoke: recurse($self)`,
    };
    registry.register(recursiveMethod);

    await expect(
      service.invoke(OUTER_KIND_UID, 'recurse', {}, [111]),
    ).rejects.toThrow(
      new RegExp(
        `Method call depth exceeded \\(limit=${MAX_CALL_DEPTH}\\)\\. ` +
          `Invocation: recurse on entity ${OUTER_KIND_UID} at depth ${MAX_CALL_DEPTH + 1}`,
      ),
    );

    // Verify the guard fired after running through MAX_CALL_DEPTH+1 real
    // interpreter invocations (0..MAX_CALL_DEPTH), each re-entering via the
    // runtime→interpreter→runtime cycle driven by the real DSL.
    expect(executeSpy).toHaveBeenCalledTimes(MAX_CALL_DEPTH + 1);
  });

  it('parameterized $relUid is resolved from params and different invocations write facts with different rel_type_uids', async () => {
    // Generic involvement-style method: takes a target entity and an
    // involvement relation UID, writes one fact using the param-supplied rel.
    const addInvolvementMethod: MethodDefinition = {
      name: 'addInvolvement',
      kindUid: OUTER_KIND_UID,
      params: [
        { name: 'objectUid', type: 'number', required: true },
        { name: 'involvementRelUid', type: 'number', required: true },
      ],
      definition: `let $occ = $entityUid.$entityName
let $obj = $objectUid.$objectName
$occ > $involvementRelUid > $obj`,
    };
    registry.register(addInvolvementMethod);

    // First invocation: "is performer of" (5644)
    await service.invoke(
      OUTER_KIND_UID,
      'addInvolvement',
      {
        entityName: 'Meeting',
        objectUid: 200,
        objectName: 'Person A',
        involvementRelUid: 5644,
      },
      [111],
    );

    expect(factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
    const firstBatch = factService.submitBinaryFacts.mock.calls[0][0];
    expect(firstBatch).toHaveLength(1);
    expect(firstBatch[0].rel_type_uid).toBe(5644);
    expect(firstBatch[0].lh_object_uid).toBe(OUTER_KIND_UID);
    expect(firstBatch[0].rh_object_uid).toBe(200);

    factService.submitBinaryFacts.mockClear();

    // Second invocation: "is subject of" (5478) — same method, different rel
    await service.invoke(
      OUTER_KIND_UID,
      'addInvolvement',
      {
        entityName: 'Meeting',
        objectUid: 300,
        objectName: 'Person B',
        involvementRelUid: 5478,
      },
      [111],
    );

    expect(factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
    const secondBatch = factService.submitBinaryFacts.mock.calls[0][0];
    expect(secondBatch).toHaveLength(1);
    expect(secondBatch[0].rel_type_uid).toBe(5478);
    expect(secondBatch[0].rh_object_uid).toBe(300);
  });

  it('throws when a parameterized $relUid references a missing param through the runtime cycle', async () => {
    const method: MethodDefinition = {
      name: 'addInvolvement',
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $occ = $entityUid.$entityName
let $obj = $objectUid.$objectName
$occ > $involvementRelUid > $obj`,
    };
    registry.register(method);

    await expect(
      service.invoke(
        OUTER_KIND_UID,
        'addInvolvement',
        {
          entityName: 'Meeting',
          objectUid: 200,
          objectName: 'Person',
          // involvementRelUid intentionally omitted
        },
        [111],
      ),
    ).rejects.toThrow(
      /Method parameter 'involvementRelUid' required for relation UID but not provided/,
    );
  });
});
