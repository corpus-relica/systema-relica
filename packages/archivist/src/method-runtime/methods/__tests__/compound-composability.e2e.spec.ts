import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../../method-registry";
import { MethodRuntimeService } from "../../method-runtime.service";
import { MethodInterpreterService } from "../../dsl/method-interpreter.service";
import { QueryService } from "../../../query/query.service";
import { GellishToSQLConverter } from "../../../query/GellishToSQLConverter";
import { QueryResultProcessor } from "../../../query/query-result-processor.service";
import { GraphServicePg } from "../../../graph/graph.service.pg";
import { FactService } from "../../../fact/fact.service";
import { CacheService } from "../../../cache/cache.service";
import { GellishBaseService } from "../../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../../linearization/linearization.service";
import { UIDService } from "../../../uid/uid.service";
import { ConceptService } from "../../../concept/concept.service";
import { TypeDetectorService } from "../../resolution/type-detector";
import { ResolvedResult } from "../../resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../../test/e2e/harness";
import { withRealValidation } from "../../../../test/e2e/method-services";

describe("Compound method composability — E2E (#770)", () => {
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
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;
  const CLASSIFICATION_REL = 1225;
  const IS_PART_OF_REL = 1254;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_compose_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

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

  const createKind = async (
    parentKindUid: number,
    parentKindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintKind(factService, {
      name,
      parentUid: parentKindUid,
      parentName: parentKindName,
      collectionUid,
    });
    return uid;
  };

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL unavailable.",
        (err as Error).message,
      );
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn("Skipping E2E: Redis unavailable.", (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn("Skipping E2E: no collection found.");
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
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

      // Create kind hierarchy (FactService maintains the lineage caches)
      poKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("TestPOKind"),
      );
      stateKindUid = await createKind(
        STATE_UID,
        "state",
        uniqueName("TestStateKind"),
      );
      occKindUid = await createKind(
        OCCURRENCE_UID,
        "occurrence",
        uniqueName("TestOccKind"),
      );

      servicesReady = true;
    } catch (err) {
      console.warn(
        "Skipping E2E: service construction failed.",
        (err as Error).message,
      );
    }
  }, 15000);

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
  }, 15000);

  it("addPart with existing partUid skips creation — wires the provided UID", async () => {
    if (!servicesReady) return;

    const wholeUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("Whole"),
    );
    const existingPartUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("ExistingPart"),
    );

    const result: any = await runtime.invoke(
      wholeUid,
      "addPart",
      { partKindUid: occKindUid, partUid: existingPartUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.returnMap?.part).toBe(existingPartUid);

    const partFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingPartUid, IS_PART_OF_REL, wholeUid],
    );
    expect(partFacts).toHaveLength(1);

    // Only 1 fact created: the 1190 composition fact (no 1225 classification)
    expect(raw.createdFacts).toHaveLength(1);
  });

  it("transitionTo with viaOccurrenceUid uses existing occurrence for causal wiring", async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Machine"),
    );
    const existingOccUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("ExistingOcc"),
    );

    // Put PO in initial state via enterState
    const enterResult: any = await runtime.invoke(
      poUid,
      "enterState",
      { stateKindUid },
      [collectionUid],
      collectionUid,
    );
    const enterRaw = unwrap(enterResult);
    const initialStateUid = enterRaw.returnMap?.state;
    expect(initialStateUid).toBeDefined();

    // Now transition, reusing the existing occurrence
    const transResult: any = await runtime.invoke(
      poUid,
      "transitionTo",
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: existingOccUid,
      },
      [collectionUid],
      collectionUid,
    );
    const transRaw = unwrap(transResult);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // transitionTo returns viaOccurrence and fromState via destructured capture
    expect(transRaw.returnMap?.viaOccurrence).toBe(existingOccUid);
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // The existing occurrence should be in the causal facts — no new occurrence created
    const causeEndFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingOccUid, IS_CAUSE_OF_END_OF_REL, initialStateUid],
    );
    expect(causeEndFacts).toHaveLength(1);

    const causeBeginFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [existingOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginFacts).toHaveLength(1);

    // Verify no second occurrence was classified (only the pre-existing one)
    const occClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [existingOccUid, CLASSIFICATION_REL],
    );
    expect(occClassFacts).toHaveLength(1); // only the seed classification
  });

  it("compose: addPart → extract UID → transitionTo with viaOccurrenceUid", async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Robot"),
    );
    const wholeOccUid = await createIndividual(
      occKindUid,
      "occurrence",
      uniqueName("Assembly"),
    );

    // Put PO in a state
    const enterResult: any = await runtime.invoke(
      poUid,
      "enterState",
      { stateKindUid },
      [collectionUid],
      collectionUid,
    );
    const enterRaw = unwrap(enterResult);
    const initialStateUid = enterRaw.returnMap?.state;

    // Step 1: addPart — creates a sub-occurrence
    const addPartResult: any = await runtime.invoke(
      wholeOccUid,
      "addPart",
      { partKindUid: occKindUid },
      [collectionUid],
      collectionUid,
    );
    const addPartRaw = unwrap(addPartResult);
    const partUid = addPartRaw.returnMap?.part;
    expect(partUid).toBeDefined();
    expect(typeof partUid).toBe("number");

    // addPart also returns compositionFact
    expect(addPartRaw.returnMap?.compositionFact).toBeDefined();
    expect(typeof addPartRaw.returnMap?.compositionFact).toBe("number");

    // Step 2: transitionTo — reuse the part occurrence as viaOccurrenceUid
    const transResult: any = await runtime.invoke(
      poUid,
      "transitionTo",
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: partUid,
      },
      [collectionUid],
      collectionUid,
    );
    const transRaw = unwrap(transResult);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // transitionTo returns viaOccurrence (same as the partUid we passed)
    expect(transRaw.returnMap?.viaOccurrence).toBe(partUid);
    // transitionTo returns fromState (the initial state)
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // Verify the SAME occurrence UID from addPart is in the causal wiring
    const causeEndFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [partUid, IS_CAUSE_OF_END_OF_REL],
    );
    expect(causeEndFacts).toHaveLength(1);
    expect(Number(causeEndFacts[0].rh_object_uid)).toBe(initialStateUid);

    const causeBeginFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [partUid, IS_CAUSE_OF_BEGIN_OF_REL],
    );
    expect(causeBeginFacts).toHaveLength(1);
    expect(Number(causeBeginFacts[0].rh_object_uid)).toBe(newStateUid);

    // Verify part is also wired as part-of-whole
    const partFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [partUid, IS_PART_OF_REL, wholeOccUid],
    );
    expect(partFacts).toHaveLength(1);
  });
});
