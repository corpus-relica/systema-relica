import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../src/method-runtime/method-registry";
import { MethodRuntimeService } from "../src/method-runtime/method-runtime.service";
import { MethodInterpreterService } from "../src/method-runtime/dsl/method-interpreter.service";
import { QueryService } from "../src/query/query.service";
import { GellishToSQLConverter } from "../src/query/GellishToSQLConverter";
import { QueryResultProcessor } from "../src/query/query-result-processor.service";
import { GraphServicePg } from "../src/graph/graph.service.pg";
import { FactService } from "../src/fact/fact.service";
import { CacheService } from "../src/cache/cache.service";
import { GellishBaseService } from "../src/gellish-base/gellish-base.service";
import { LinearizationService } from "../src/linearization/linearization.service";
import { UIDService } from "../src/uid/uid.service";
import { ConceptService } from "../src/concept/concept.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * getCurrentStates — envelope T1 gap (#849)
 *
 * Read-only instance method (2069-wired) on physical object root 730044.
 * A state is CURRENT iff the entity holds it via 5448 and no
 * `4672 cause of end of state` fact exists against it.
 *
 * Returns an array — 0/1/N current states are all legitimate
 * (concurrent states are valid Gellish).
 *
 * Content check (#1056): checks this method as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist content:check`).
 * It installs nothing, and fails if a method is missing. A failure is a
 * finding about dev content.
 */
describe("getCurrentStates envelope method — content check (#849)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let conceptService: ConceptService;
  let typeDetector: TypeDetectorService;
  let interpreter: MethodInterpreterService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let uidService: UIDService;

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const IS_CAUSE_OF_END_OF_REL = 4672;

  const METHOD_NAME = "getCurrentStates";

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT_UID, name: METHOD_NAME },
    { kindUid: PHYSICAL_OBJECT_UID, name: "enterState" },
  ];

  let collectionUid: number;
  let poKindUid: number;
  let stateKindAUid: number;
  let stateKindBUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_getCurrentStates_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  /** Invoke a method via the runtime; returns the unwrapped result. */
  const invokeTracked = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const result: any = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid, // the caller owns it, so writes are allowed (#1102)
    );
    return unwrap(result);
  };

  /** enterState via the runtime; returns the created state entity UID. */
  const enterState = async (
    poUid: number,
    stateKindUid: number,
  ): Promise<number> => {
    const raw = await invokeTracked(poUid, "enterState", { stateKindUid });
    const stateUid = raw.returnMap?.state;
    expect(typeof stateUid).toBe("number");
    return stateUid;
  };

  /** getCurrentStates via the runtime; returns the raw invoke result. */
  const getCurrentStates = async (poUid: number): Promise<any> =>
    invokeTracked(poUid, METHOD_NAME, {});

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    await redis.connect();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      throw new Error("Content check: no collection found in the dev snapshot");
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    const configService = new ConfigService();
    graphService = new GraphServicePg(configService);
    await graphService.execQuery("SELECT 1");

    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    cacheService = new CacheService(redis, linearizationService);
    gellishBaseService = new GellishBaseService(graphService, cacheService);
    (linearizationService as any).gellishBaseService = gellishBaseService;

    uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      null as any, // validationService: the real one, below
      { executeQuery: jest.fn() } as any,
    );
    withRealValidation(factService);

    conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    typeDetector = new TypeDetectorService(graphService, cacheService);
    const converter = new GellishToSQLConverter({} as any);
    const processor = new QueryResultProcessor();
    const queryService = new QueryService(
      graphService,
      gellishBaseService,
      converter,
      processor,
    );
    interpreter = new MethodInterpreterService(queryService);
    registry = new MethodRegistry(graphService);

    const passthroughResolution = {
      resolve: async (raw: any): Promise<ResolvedResult> => ({
        type: "passthrough",
        raw,
      }),
    };

    runtime = new MethodRuntimeService(
      registry,
      interpreter,
      factService,
      gellishBaseService,
      cacheService,
      conceptService as any,
      graphService,
      passthroughResolution as any,
      typeDetector,
    );

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    // Provision PO kind (specialization of 730044), two state kinds
    // (specializations of 790123, concurrent states) and an occurrence kind
    // (specialization of 193671) for end-causes. FactService maintains
    // their lineage caches.
    ({ uid: poKindUid } = await mintKind(factService, {
      name: uniqueName("TestPOKind"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    }));
    ({ uid: stateKindAUid } = await mintKind(factService, {
      name: uniqueName("TestStateKindA"),
      parentUid: STATE_UID,
      parentName: "state",
      collectionUid,
    }));
    ({ uid: stateKindBUid } = await mintKind(factService, {
      name: uniqueName("TestStateKindB"),
      parentUid: STATE_UID,
      parentName: "state",
      collectionUid,
    }));
    ({ uid: occurrenceKindUid } = await mintKind(factService, {
      name: uniqueName("TestOccKind"),
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
  }, 20000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (redis) {
      try {
        redis.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  }, 20000);

  it("is defined on 730044 and resolvable via registry.lookup", async () => {
    const def = await registry.lookup(PHYSICAL_OBJECT_UID, METHOD_NAME);
    expect(def).toBeDefined();
    expect(def!.name).toBe(METHOD_NAME);
  });

  it("returns an empty array for a PO that never entered any state (0-current)", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("StatelessPO"),
    );

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(0);
  });

  it("returns both states when a PO holds two concurrent open states (N-current)", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("ConcurrentPO"),
    );

    const stateAUid = await enterState(poUid, stateKindAUid);
    const stateBUid = await enterState(poUid, stateKindBUid);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(2);
    expect(currents).toEqual(expect.arrayContaining([stateAUid, stateBUid]));
  }, 20000);

  it("is read-only — invocation creates no facts", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("ReadOnlyPO"),
    );
    await enterState(poUid, stateKindAUid);

    const raw = await getCurrentStates(poUid);

    expect(raw.createdFacts ?? []).toHaveLength(0);
  }, 20000);

  it("excludes a state ended via endState — exactly the other remains current (1-current)", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("EndOnePO"),
    );

    const stateAUid = await enterState(poUid, stateKindAUid);
    const stateBUid = await enterState(poUid, stateKindBUid);

    // End state A (writes viaOcc > 4672 > stateA)
    await invokeTracked(stateAUid, "endState", {
      viaOccurrenceKindUid: occurrenceKindUid,
    });

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(1);
    expect(currents[0]).toBe(stateBUid);
    expect(currents).not.toContain(stateAUid);
  }, 20000);

  it("excludes the from-state after transitionTo — only the new state is current", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("TransitionPO"),
    );

    const fromStateUid = await enterState(poUid, stateKindAUid);

    const transRaw = await invokeTracked(poUid, "transitionTo", {
      toStateKindUid: stateKindBUid,
      viaOccurrenceKindUid: occurrenceKindUid,
    });
    const newStateUid = transRaw.returnMap?.toState;
    expect(typeof newStateUid).toBe("number");

    // Sanity: the 4672 end-cause fact exists against the from-state
    const causeEndRows = await pgPool.query(
      `SELECT 1 FROM facts WHERE rel_type_uid = $1 AND rh_object_uid = $2`,
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows.rows.length).toBeGreaterThanOrEqual(1);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(1);
    expect(currents[0]).toBe(newStateUid);
    expect(currents).not.toContain(fromStateUid);
  }, 20000);

  it("returns an empty array after the sole state is ended (0-current after lifecycle)", async () => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("AllEndedPO"),
    );

    const stateUid = await enterState(poUid, stateKindAUid);

    await invokeTracked(stateUid, "endState", {
      viaOccurrenceKindUid: occurrenceKindUid,
    });

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(0);
  }, 20000);
});
