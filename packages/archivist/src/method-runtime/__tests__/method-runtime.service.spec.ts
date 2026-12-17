import {
  INVOKE_TIME_LIMIT_MS,
  MAX_CALL_DEPTH,
  MethodRuntimeService,
} from "../method-runtime.service";
import { MethodDefinition, MethodSide } from "../method-runtime.types";
import {
  EntityNature,
  QuintessentialType,
} from "../resolution/resolution.types";
import { MethodInterpreterService } from "../dsl";
import { Uid } from "@relica/types";

const ANYTHING_UID = "730000";
const PHYSICAL_OBJECT_UID = "730044";
const KIND_UID = "910001";
const INDIVIDUAL_UID = "920001";
const PERIOD_KIND_UID = "2064";
const EVENT_KIND_UID = "193671";
const EVENT_INSTANCE_UID = "930001";

/** GraphServicePg's transaction scopes, reduced to running the work (#1054). */
/** And its queries: an individual's classification (1225), a value's 1726. */
let graphService: {
  runCommitted: jest.Mock;
  runRolledBack: jest.Mock;
  execQuery: jest.Mock;
};
beforeEach(() => {
  graphService = {
    runCommitted: jest.fn((fn: () => Promise<unknown>) => fn()),
    runRolledBack: jest.fn((fn: () => Promise<unknown>) => fn()),
    execQuery: jest.fn().mockResolvedValue([]),
  };
});

/**
 * In-memory mock that mimics the async MethodRegistry API for unit tests.
 * Graph-backed MethodRegistry queries the DB; tests use this instead.
 */
function createMockRegistry() {
  // Like TestMethodRegistry: a method is for one side (#1304) or both.
  const store = new Map<
    Uid,
    Map<string, { method: MethodDefinition; sides: MethodSide[] }>
  >();

  return {
    register(method: MethodDefinition, side: MethodSide | "both" = "both") {
      let kindMethods = store.get(method.kindUid);
      if (!kindMethods) {
        kindMethods = new Map();
        store.set(method.kindUid, kindMethods);
      }
      kindMethods.set(method.name, {
        method,
        sides: side === "both" ? ["kind", "individual"] : [side],
      });
    },
    lookup: jest.fn(
      async (kindUid: Uid, methodName: string, side?: MethodSide) => {
        const entry = store.get(kindUid)?.get(methodName);
        return entry && (!side || entry.sides.includes(side))
          ? entry.method
          : undefined;
      },
    ),
    listForKind: jest.fn(async (kindUid: Uid, side?: MethodSide) => {
      const kindMethods = store.get(kindUid);
      if (!kindMethods) return [];
      return Array.from(kindMethods.values())
        .filter((e) => !side || e.sides.includes(side))
        .map((e) => e.method);
    }),
  };
}

describe("MethodRuntimeService root inheritance", () => {
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: Record<string, jest.Mock>;
  let service: MethodRuntimeService;

  const getEntityMethod: MethodDefinition = {
    name: "getEntity",
    kindUid: ANYTHING_UID,
    params: [],
    description: "Return entity UID",
    definition: "return $entityUid",
  };

  const getSupertypesMethod: MethodDefinition = {
    name: "getSupertypes",
    kindUid: ANYTHING_UID,
    params: [],
    description: "Get supertypes",
    definition: "return $entityUid",
  };

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = {
      execute: jest
        .fn()
        .mockResolvedValue({ returnMap: { result: INDIVIDUAL_UID } }),
    };
    resolutionService = {
      resolve: jest.fn().mockResolvedValue({
        type: "resolved",
        entities: [],
        facts: [],
        raw: { returnMap: { result: INDIVIDUAL_UID } },
      }),
    };
    typeDetector = { detect: jest.fn() };
    cacheService = { lineageOf: jest.fn() };
    gellishBaseService = {};

    service = new MethodRuntimeService(
      registry as any,
      interpreter as any,
      {} as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      graphService as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  it("resolve() should inherit a root-registered method for an individual", async () => {
    registry.register(getEntityMethod, "individual");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    graphService.execQuery.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    const result = await service.resolve(INDIVIDUAL_UID, "getEntity", []);

    expect(result.resolvedFrom).toBe(ANYTHING_UID);
    expect(result.chain).toEqual([PHYSICAL_OBJECT_UID, ANYTHING_UID]);
    expect(result.params).toEqual([]);
  });

  it("resolve() should inherit a root-registered method for a kind", async () => {
    registry.register(getSupertypesMethod, "kind");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    cacheService.lineageOf.mockResolvedValue([
      KIND_UID,
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    const result = await service.resolve(KIND_UID, "getSupertypes", []);

    expect(result.resolvedFrom).toBe(ANYTHING_UID);
    expect(result.chain).toEqual([KIND_UID, PHYSICAL_OBJECT_UID, ANYTHING_UID]);
  });

  it("listMethods() should show root methods as inherited from ANYTHING", async () => {
    registry.register(getEntityMethod, "individual");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    graphService.execQuery.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    const methods = await service.listMethods(INDIVIDUAL_UID, []);

    expect(methods).toContainEqual(
      expect.objectContaining({
        name: "getEntity",
        definedOn: ANYTHING_UID,
        inherited: true,
      }),
    );
  });

  it("invoke() should dispatch through ANYTHING when the root method is not defined lower in the chain", async () => {
    registry.register(getEntityMethod, "individual");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    graphService.execQuery.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    await service.invoke(INDIVIDUAL_UID, "getEntity", {}, ["111"]);

    expect(interpreter.execute).toHaveBeenCalledWith(
      "return $entityUid",
      expect.objectContaining({
        entityUid: INDIVIDUAL_UID,
        kindUid: PHYSICAL_OBJECT_UID,
        visibleCollections: ["111"],
      }),
    );
    expect(resolutionService.resolve).toHaveBeenCalled();
  });

  it("invoke() should bind ctx.invokeMethod and callDepth=0 at the top level", async () => {
    registry.register(getEntityMethod, "individual");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    graphService.execQuery.mockResolvedValue([
      { rh_object_uid: PHYSICAL_OBJECT_UID },
    ]);
    cacheService.lineageOf.mockResolvedValue([
      PHYSICAL_OBJECT_UID,
      ANYTHING_UID,
    ]);

    await service.invoke(INDIVIDUAL_UID, "getEntity", {}, ["111"]);

    const calledCtx = interpreter.execute.mock.calls[0][1];
    expect(calledCtx.callDepth).toBe(0);
    expect(typeof calledCtx.invokeMethod).toBe("function");
  });
});

describe("MethodRuntimeService kind dispatch", () => {
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: Record<string, jest.Mock>;
  let service: MethodRuntimeService;

  const createMethod: MethodDefinition = {
    name: "create",
    kindUid: PERIOD_KIND_UID,
    params: [],
    description: "Create a period instance",
    definition: "return $entityUid",
  };

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = {
      execute: jest
        .fn()
        .mockResolvedValue({ returnMap: { result: PERIOD_KIND_UID } }),
    };
    resolutionService = {
      resolve: jest.fn().mockResolvedValue({
        type: "resolved",
        entities: [],
        facts: [],
        raw: { returnMap: { result: PERIOD_KIND_UID } },
      }),
    };
    typeDetector = { detect: jest.fn() };
    cacheService = { lineageOf: jest.fn() };
    gellishBaseService = {};

    service = new MethodRuntimeService(
      registry as any,
      interpreter as any,
      {} as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      graphService as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  it("invoke() dispatches directly on a kind entity via lineageOf (no classification lookup)", async () => {
    registry.register(createMethod, "kind");

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    });
    cacheService.lineageOf.mockResolvedValue([PERIOD_KIND_UID, ANYTHING_UID]);

    await service.invoke(PERIOD_KIND_UID, "create", {}, ["111"]);

    expect(cacheService.lineageOf).toHaveBeenCalledWith(PERIOD_KIND_UID);
    expect(graphService.execQuery).not.toHaveBeenCalled();

    const calledCtx = interpreter.execute.mock.calls[0][1];
    expect(calledCtx.entityUid).toBe(PERIOD_KIND_UID);
    expect(calledCtx.kindUid).toBe(PERIOD_KIND_UID);
  });
});

describe("MethodRuntimeService sides (#1304)", () => {
  const VEHICLE_UID = "670122";
  const CAR_KIND_UID = "910002";
  const ZEPHYRS_CAR_UID = "920002";
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: { execute: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: Record<string, jest.Mock>;
  let service: MethodRuntimeService;

  const method = (name: string, kindUid: Uid): MethodDefinition => ({
    name,
    kindUid,
    params: [],
    definition: "return $entityUid",
  });

  // The kind "car" (under vehicle) and Zephyr's car, one of its individuals.
  const asKind = () => {
    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    cacheService.lineageOf.mockResolvedValue([
      CAR_KIND_UID,
      VEHICLE_UID,
      ANYTHING_UID,
    ]);
  };
  const asIndividual = () => {
    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.INDIVIDUAL,
      quintType: QuintessentialType.PHYSICAL_OBJECT,
    });
    graphService.execQuery.mockResolvedValue([{ rh_object_uid: CAR_KIND_UID }]);
    cacheService.lineageOf.mockResolvedValue([
      CAR_KIND_UID,
      VEHICLE_UID,
      ANYTHING_UID,
    ]);
  };

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = { execute: jest.fn().mockResolvedValue({ returnMap: {} }) };
    typeDetector = { detect: jest.fn() };
    cacheService = { lineageOf: jest.fn() };
    gellishBaseService = {};
    service = new MethodRuntimeService(
      registry as any,
      interpreter as any,
      {} as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      graphService as any,
      { resolve: jest.fn().mockResolvedValue({ raw: {} }) } as any,
      typeDetector as any,
    );
    registry.register(method("getDriver", VEHICLE_UID), "individual");
    registry.register(method("addSynonym", ANYTHING_UID), "kind");
    registry.register(method("rename", ANYTHING_UID), "both");
  });

  it("a kind is not sent a method of its individuals, and is told so", async () => {
    asKind();
    await expect(
      service.invoke(CAR_KIND_UID, "getDriver", {}, ["111"]),
    ).rejects.toThrow(
      `No method "getDriver" for a kind: it is a method of a kind's individuals, not of the kind itself. Entity ${CAR_KIND_UID} is a kind; send it to one of its individuals.`,
    );
    expect(interpreter.execute).not.toHaveBeenCalled();
  });

  it("an individual is not sent a method of its kind, and is told which kind", async () => {
    asIndividual();
    await expect(
      service.invoke(ZEPHYRS_CAR_UID, "addSynonym", {}, ["111"]),
    ).rejects.toThrow(
      `No method "addSynonym" for an individual: it is a method of a kind itself, not of its individuals. Entity ${ZEPHYRS_CAR_UID} is an individual; send it to its kind (${CAR_KIND_UID}).`,
    );
    expect(interpreter.execute).not.toHaveBeenCalled();
  });

  it("resolve() refuses the wrong side the same way", async () => {
    asKind();
    await expect(
      service.resolve(CAR_KIND_UID, "getDriver", []),
    ).rejects.toThrow(/No method "getDriver" for a kind/);
  });

  it("a method on neither side of the chain is simply not found", async () => {
    asKind();
    await expect(
      service.invoke(CAR_KIND_UID, "fly", {}, ["111"]),
    ).rejects.toThrow(/No method "fly" found in supertype chain/);
  });

  it("a method wired for both runs on the kind and on an individual", async () => {
    asKind();
    await service.invoke(CAR_KIND_UID, "rename", {}, ["111"]);
    asIndividual();
    await service.invoke(ZEPHYRS_CAR_UID, "rename", {}, ["111"]);
    expect(interpreter.execute).toHaveBeenCalledTimes(2);
  });

  it("a kind's menu has the kind's methods; forIndividuals gives its individuals' menu", async () => {
    asKind();
    const own = (await service.listMethods(CAR_KIND_UID, [])).map(
      (m) => m.name,
    );
    expect(own.sort()).toEqual(["addSynonym", "rename"]);
    const theirs = (
      await service.listMethods(CAR_KIND_UID, [], { forIndividuals: true })
    ).map((m) => m.name);
    expect(theirs.sort()).toEqual(["getDriver", "rename"]);
  });

  it("an individual's menu has its individual methods, and forIndividuals is refused", async () => {
    asIndividual();
    const own = (await service.listMethods(ZEPHYRS_CAR_UID, [])).map(
      (m) => m.name,
    );
    expect(own.sort()).toEqual(["getDriver", "rename"]);
    await expect(
      service.listMethods(ZEPHYRS_CAR_UID, [], { forIndividuals: true }),
    ).rejects.toThrow(/is an individual, so it has no individuals/);
  });
});

describe("MethodRuntimeService values (#1186)", () => {
  const INFORMATION_UID = "970002";
  const ASPECT_UID = "790229";
  const NOTE_KIND_UID = "490217";
  const COLOUR_KIND_UID = "910003";
  const A_NOTE_UID = "940001";
  const TEAL_UID = "940002";
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: { execute: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let service: MethodRuntimeService;

  const method = (name: string, kindUid: Uid): MethodDefinition => ({
    name,
    kindUid,
    params: [],
    definition: "return $entityUid",
  });

  // A value: no 1225, the given 1726 rows (lowest fact UID first).
  const asValue = (...kinds: [Uid, string][]) => {
    graphService.execQuery.mockImplementation(async (sql: string) =>
      sql.includes("rel_type_uid = '1726'")
        ? kinds.map(([uid, name]) => ({
            lh_object_name: "the value",
            rh_object_uid: uid,
            rh_object_name: name,
          }))
        : [],
    );
  };

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = { execute: jest.fn().mockResolvedValue({ returnMap: {} }) };
    typeDetector = {
      detect: jest.fn().mockResolvedValue({
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.ASPECT,
      }),
    };
    const lineages: Record<Uid, Uid[]> = {
      [A_NOTE_UID]: [
        A_NOTE_UID,
        NOTE_KIND_UID,
        INFORMATION_UID,
        ASPECT_UID,
        ANYTHING_UID,
      ],
      [NOTE_KIND_UID]: [
        NOTE_KIND_UID,
        INFORMATION_UID,
        ASPECT_UID,
        ANYTHING_UID,
      ],
      [TEAL_UID]: [TEAL_UID, COLOUR_KIND_UID, ASPECT_UID, ANYTHING_UID],
      [COLOUR_KIND_UID]: [COLOUR_KIND_UID, ASPECT_UID, ANYTHING_UID],
    };
    cacheService = {
      lineageOf: jest.fn(async (uid: Uid) => lineages[uid] ?? []),
    };
    service = new MethodRuntimeService(
      registry as any,
      interpreter as any,
      {} as any,
      {} as any,
      cacheService as any,
      {} as any,
      graphService as any,
      { resolve: jest.fn().mockResolvedValue({ raw: {} }) } as any,
      typeDetector as any,
    );
    registry.register(method("describes", INFORMATION_UID), "individual");
    registry.register(method("recordInformation", INFORMATION_UID), "kind");
  });

  it("a piece of information stored as a value runs its kind's individual methods", async () => {
    asValue([NOTE_KIND_UID, "note"]);

    await service.invoke(A_NOTE_UID, "describes", {}, ["111"]);

    const ctx = interpreter.execute.mock.calls[0][1];
    expect(ctx.entityUid).toBe(A_NOTE_UID);
    expect(ctx.kindUid).toBe(NOTE_KIND_UID);
    expect(
      (await service.listMethods(A_NOTE_UID, [])).map((m) => m.name),
    ).toEqual(["describes"]);
  });

  it("dispatches along the value's own lineage, by the kind under information", async () => {
    asValue([COLOUR_KIND_UID, "colour"], [NOTE_KIND_UID, "note"]);
    cacheService.lineageOf.mockImplementation(async (uid: Uid) =>
      uid === A_NOTE_UID
        ? [
            A_NOTE_UID,
            NOTE_KIND_UID,
            INFORMATION_UID,
            COLOUR_KIND_UID,
            ASPECT_UID,
            ANYTHING_UID,
          ]
        : uid === NOTE_KIND_UID
          ? [NOTE_KIND_UID, INFORMATION_UID, ASPECT_UID, ANYTHING_UID]
          : [COLOUR_KIND_UID, ASPECT_UID, ANYTHING_UID],
    );

    const resolved = await service.resolve(A_NOTE_UID, "describes", []);

    expect(resolved.chain).toEqual([
      NOTE_KIND_UID,
      INFORMATION_UID,
      COLOUR_KIND_UID,
      ASPECT_UID,
      ANYTHING_UID,
    ]);
    await service.invoke(A_NOTE_UID, "describes", {}, ["111"]);
    expect(interpreter.execute.mock.calls[0][1].kindUid).toBe(NOTE_KIND_UID);
  });

  it("a value of any other kind takes no methods, and is told what it is a value of", async () => {
    asValue([COLOUR_KIND_UID, "colour"]);

    await expect(
      service.invoke(TEAL_UID, "describes", {}, ["111"]),
    ).rejects.toThrow(
      `Entity "the value" (${TEAL_UID}) is a value of "colour" (${COLOUR_KIND_UID}), so it takes no methods: of the values, only pieces of information do`,
    );
    await expect(service.listMethods(TEAL_UID, [])).rejects.toThrow(
      /takes no methods/,
    );
    expect(interpreter.execute).not.toHaveBeenCalled();
  });

  it("a method of the kind sent to a value is redirected to the kind", async () => {
    asValue([NOTE_KIND_UID, "note"]);

    await expect(
      service.invoke(A_NOTE_UID, "recordInformation", {}, ["111"]),
    ).rejects.toThrow(
      `it is a method of a kind itself, not of its individuals. Entity ${A_NOTE_UID} is an individual; send it to its kind (${NOTE_KIND_UID}).`,
    );
  });
});

describe("MethodRuntimeService call step dispatch", () => {
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: Record<string, jest.Mock>;
  let service: MethodRuntimeService;

  const outerMethod: MethodDefinition = {
    name: "outer",
    kindUid: EVENT_KIND_UID,
    params: [],
    definition: "# outer method body — driven by mock interpreter",
  };
  const innerMethod: MethodDefinition = {
    name: "inner",
    kindUid: PERIOD_KIND_UID,
    params: [],
    definition: "# inner method body — driven by mock interpreter",
  };

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = { execute: jest.fn() };
    resolutionService = {
      resolve: jest
        .fn()
        .mockImplementation(async (raw) => ({ type: "passthrough", raw })),
    };
    typeDetector = { detect: jest.fn() };
    cacheService = { lineageOf: jest.fn() };
    gellishBaseService = {};

    service = new MethodRuntimeService(
      registry as any,
      interpreter as any,
      {} as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      graphService as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  it("outer method invoking an inner method via ctx.invokeMethod dispatches end-to-end", async () => {
    registry.register(outerMethod);
    registry.register(innerMethod);

    typeDetector.detect.mockImplementation(async () => ({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    }));

    cacheService.lineageOf.mockImplementation(async (uid: Uid) => {
      if (uid === EVENT_INSTANCE_UID || uid === EVENT_KIND_UID) {
        return [EVENT_KIND_UID, ANYTHING_UID];
      }
      if (uid === PERIOD_KIND_UID) {
        return [PERIOD_KIND_UID, ANYTHING_UID];
      }
      return [ANYTHING_UID];
    });

    let innerResult: any = null;
    interpreter.execute.mockImplementation(async (_def, ctx) => {
      if (ctx.entityUid === EVENT_KIND_UID) {
        innerResult = await ctx.invokeMethod(
          PERIOD_KIND_UID,
          "inner",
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
        return {
          createdFacts: ["5001"],
          deletedFacts: [],
          returnMap: { result: "999999" },
        };
      }
      return { createdFacts: [], deletedFacts: [] };
    });

    await service.invoke(EVENT_KIND_UID, "outer", {}, ["111"]);

    expect(interpreter.execute).toHaveBeenCalledTimes(2);
    expect(resolutionService.resolve).toHaveBeenCalledTimes(2);

    const innerCall = interpreter.execute.mock.calls.find(
      (c) => c[1].entityUid === PERIOD_KIND_UID,
    );
    expect(innerCall).toBeDefined();
    expect(innerCall![1].callDepth).toBe(1);
    expect(innerCall![1].params).toEqual({ fromOuter: true });

    expect(innerResult).toBeDefined();
    expect(innerResult.raw.returnMap).toEqual({ result: "999999" });

    // One transaction for the whole invoke; the nested call joins it (#1054)
    expect(graphService.runCommitted).toHaveBeenCalledTimes(1);
    expect(graphService.runCommitted.mock.calls[0][1]).toEqual({
      timeoutMs: INVOKE_TIME_LIMIT_MS,
      verify: expect.any(Function),
    });
  });

  it("lets a failing invoke's error through the transaction, which rolls it back (#1054)", async () => {
    registry.register(outerMethod);
    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    });
    cacheService.lineageOf.mockResolvedValue([EVENT_KIND_UID, ANYTHING_UID]);
    interpreter.execute.mockRejectedValue(
      new Error("not found for deprecation"),
    );

    await expect(
      service.invoke(EVENT_KIND_UID, "outer", {}, ["111"]),
    ).rejects.toThrow("not found for deprecation");
    expect(graphService.runCommitted).toHaveBeenCalledTimes(1);
  });

  it('throws "Method call depth exceeded" when recursion breaches MAX_CALL_DEPTH', async () => {
    registry.register(outerMethod);

    typeDetector.detect.mockResolvedValue({
      kind: "entity",
      nature: EntityNature.KIND,
      quintType: QuintessentialType.OCCURRENCE,
    });
    cacheService.lineageOf.mockResolvedValue([EVENT_KIND_UID, ANYTHING_UID]);

    interpreter.execute.mockImplementation(async (_def, ctx) => {
      await ctx.invokeMethod(
        EVENT_KIND_UID,
        "outer",
        {},
        ctx.visibleCollections,
        ctx.defaultCollectionId,
        ctx.collectionUid,
      );
      return { createdFacts: [], deletedFacts: [] };
    });

    await expect(
      service.invoke(EVENT_KIND_UID, "outer", {}, ["111"]),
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
 * (fact/gellishBase/cache/entityService/graph/resolution/typeDetector)
 * are mocked. The parser, interpreter, and the runtime→interpreter→runtime
 * call cycle execute for real.
 */
describe("MethodRuntimeService end-to-end (real parser + real interpreter)", () => {
  let registry: ReturnType<typeof createMockRegistry>;
  let interpreter: MethodInterpreterService;
  let resolutionService: { resolve: jest.Mock };
  let typeDetector: { detect: jest.Mock };
  let cacheService: { lineageOf: jest.Mock };
  let gellishBaseService: { getNames: jest.Mock };
  let factService: { submitBinaryFacts: jest.Mock };
  let executeSpy: jest.SpyInstance;
  let service: MethodRuntimeService;

  const OUTER_KIND_UID = "930001";
  const INNER_KIND_UID = "930002";

  beforeEach(() => {
    registry = createMockRegistry();
    interpreter = new MethodInterpreterService({
      execute: jest.fn().mockResolvedValue({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      }),
    } as any);
    executeSpy = jest.spyOn(interpreter, "execute");

    resolutionService = {
      resolve: jest
        .fn()
        .mockImplementation(async (raw) => ({ type: "passthrough", raw })),
    };

    typeDetector = {
      detect: jest.fn().mockResolvedValue({
        kind: "entity",
        nature: EntityNature.KIND,
        quintType: QuintessentialType.OCCURRENCE,
      }),
    };

    cacheService = {
      lineageOf: jest
        .fn()
        .mockImplementation(async (uid: Uid) => [uid, ANYTHING_UID]),
    };

    gellishBaseService = {
      getNames: jest
        .fn()
        .mockImplementation(async (uid: Uid) => [`entity-${uid}`]),
    };

    factService = {
      submitBinaryFacts: jest
        .fn()
        .mockImplementation(async (facts: unknown[]) => ({ facts })),
    };

    service = new MethodRuntimeService(
      registry as any,
      interpreter,
      factService as any,
      gellishBaseService as any,
      cacheService as any,
      {} as any,
      graphService as any,
      resolutionService as any,
      typeDetector as any,
    );
  });

  afterEach(() => {
    executeSpy.mockRestore();
  });

  it('outer method dispatches an inner method via "invoke:" through the real parser + interpreter + runtime cycle', async () => {
    const outerMethod: MethodDefinition = {
      name: "outer",
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $inner = $innerKindUid.$innerKindName
invoke: create($inner)`,
    };
    const innerMethod: MethodDefinition = {
      name: "create",
      kindUid: INNER_KIND_UID,
      params: [],
      definition: `return $entityUid`,
    };
    registry.register(outerMethod);
    registry.register(innerMethod);

    await service.invoke(
      OUTER_KIND_UID,
      "outer",
      { innerKindUid: INNER_KIND_UID, innerKindName: "Inner Kind" },
      ["111"],
    );

    expect(executeSpy).toHaveBeenCalledTimes(2);

    const outerCall = executeSpy.mock.calls.find(
      (c) => c[1].entityUid === OUTER_KIND_UID,
    );
    expect(outerCall).toBeDefined();
    expect(outerCall![1].callDepth).toBe(0);
    expect(typeof outerCall![1].invokeMethod).toBe("function");

    const innerCall = executeSpy.mock.calls.find(
      (c) => c[1].entityUid === INNER_KIND_UID,
    );
    expect(innerCall).toBeDefined();
    expect(innerCall![1].callDepth).toBe(1);

    expect(cacheService.lineageOf).toHaveBeenNthCalledWith(1, OUTER_KIND_UID);
    expect(cacheService.lineageOf).toHaveBeenNthCalledWith(2, INNER_KIND_UID);

    expect(resolutionService.resolve).toHaveBeenCalledTimes(2);

    const innerResolvedRaw = resolutionService.resolve.mock.calls[0][0];
    expect(innerResolvedRaw.returnMap).toBeDefined();
    expect(innerResolvedRaw.returnMap.entityUid).toBe(INNER_KIND_UID);

    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it("outer method captures an inner method result into a ref and returns it", async () => {
    const outerMethod: MethodDefinition = {
      name: "outer",
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $inner = $innerKindUid.$innerKindName
let $captured = invoke: create($inner)
return $captured`,
    };
    const innerMethod: MethodDefinition = {
      name: "create",
      kindUid: INNER_KIND_UID,
      params: [],
      definition: `return $entityUid`,
    };
    registry.register(outerMethod);
    registry.register(innerMethod);

    await service.invoke(
      OUTER_KIND_UID,
      "outer",
      { innerKindUid: INNER_KIND_UID, innerKindName: "Inner Kind" },
      ["111"],
    );

    expect(gellishBaseService.getNames).toHaveBeenCalledWith(INNER_KIND_UID);

    const outerResolvedRaw = resolutionService.resolve.mock.calls[1][0];
    expect(outerResolvedRaw.returnMap).toBeDefined();
    expect(outerResolvedRaw.returnMap.captured).toBe(INNER_KIND_UID);
  });

  it("depth guard fires end-to-end when real DSL bodies recurse past MAX_CALL_DEPTH", async () => {
    const recursiveMethod: MethodDefinition = {
      name: "recurse",
      kindUid: OUTER_KIND_UID,
      params: [],
      definition: `let $self = $entityUid.$entityName
invoke: recurse($self)`,
    };
    registry.register(recursiveMethod);

    await expect(
      service.invoke(OUTER_KIND_UID, "recurse", {}, ["111"]),
    ).rejects.toThrow(
      new RegExp(
        `Method call depth exceeded \\(limit=${MAX_CALL_DEPTH}\\)\\. ` +
          `Invocation: recurse on entity ${OUTER_KIND_UID} at depth ${MAX_CALL_DEPTH + 1}`,
      ),
    );

    expect(executeSpy).toHaveBeenCalledTimes(MAX_CALL_DEPTH + 1);
  });

  it("parameterized $relUid is resolved from params and different invocations write facts with different rel_type_uids", async () => {
    const addInvolvementMethod: MethodDefinition = {
      name: "addInvolvement",
      kindUid: OUTER_KIND_UID,
      params: [
        { name: "objectUid", type: "number", required: true },
        { name: "involvementRelUid", type: "number", required: true },
      ],
      definition: `let $occ = $entityUid.$entityName
let $obj = $objectUid.$objectName
$occ > $involvementRelUid > $obj`,
    };
    registry.register(addInvolvementMethod);

    await service.invoke(
      OUTER_KIND_UID,
      "addInvolvement",
      {
        entityName: "Meeting",
        objectUid: "200",
        objectName: "Person A",
        involvementRelUid: "5644",
      },
      ["111"],
    );

    expect(factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
    const firstBatch = factService.submitBinaryFacts.mock.calls[0][0];
    expect(firstBatch).toHaveLength(1);
    expect(firstBatch[0].rel_type_uid).toBe("5644");
    expect(firstBatch[0].lh_object_uid).toBe(OUTER_KIND_UID);
    expect(firstBatch[0].rh_object_uid).toBe("200");

    factService.submitBinaryFacts.mockClear();

    await service.invoke(
      OUTER_KIND_UID,
      "addInvolvement",
      {
        entityName: "Meeting",
        objectUid: "300",
        objectName: "Person B",
        involvementRelUid: "5478",
      },
      ["111"],
    );

    expect(factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
    const secondBatch = factService.submitBinaryFacts.mock.calls[0][0];
    expect(secondBatch).toHaveLength(1);
    expect(secondBatch[0].rel_type_uid).toBe("5478");
    expect(secondBatch[0].rh_object_uid).toBe("300");
  });

  it("throws when a parameterized $relUid references a missing param through the runtime cycle", async () => {
    const method: MethodDefinition = {
      name: "addInvolvement",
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
        "addInvolvement",
        {
          entityName: "Meeting",
          objectUid: "200",
          objectName: "Person",
        },
        ["111"],
      ),
    ).rejects.toThrow(
      /Method parameter 'involvementRelUid' required for relation UID but not provided/,
    );
  });
});
