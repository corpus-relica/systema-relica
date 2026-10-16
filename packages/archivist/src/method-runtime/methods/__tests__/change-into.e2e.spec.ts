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
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../../test/e2e/harness";
import { withRealValidation } from "../../../../test/e2e/method-services";

describe("changeInto compound method — E2E (#733)", () => {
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
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const CLASSIFICATION_REL = 1225;
  const IS_IN_STATE_REL = 5448;
  const IS_CHANGED_INTO_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const OCCURRED_DURING_REL = 4872;
  const TERMINATES_AT_REL = 1281;
  const BEGINS_AT_REL = 1384;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let toStateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_changeInto_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const createPOWithState = async (): Promise<{
    poUid: number;
    stateUid: number;
  }> => {
    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("PO"),
    );
    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("FromState"),
    );

    await insertFacts(factService, [
      {
        lh_object_uid: poUid,
        lh_object_name: "PO",
        rel_type_uid: IS_IN_STATE_REL,
        rel_type_name: "is in state",
        rh_object_uid: stateUid,
        rh_object_name: "FromState",
        collection_uid: collectionUid,
      },
    ]);
    return { poUid, stateUid };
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

      // PO kind (⊂ 730044), source and target state kinds (⊂ 790123) and
      // occurrence kind (⊂ 193671). FactService maintains their lineage caches.
      ({ uid: poKindUid } = await mintKind(factService, {
        name: uniqueName("TestPOKind"),
        parentUid: PHYSICAL_OBJECT_UID,
        parentName: "physical object",
        collectionUid,
      }));
      ({ uid: stateKindUid } = await mintKind(factService, {
        name: uniqueName("TestFromStateKind"),
        parentUid: STATE_UID,
        parentName: "state",
        collectionUid,
      }));
      ({ uid: toStateKindUid } = await mintKind(factService, {
        name: uniqueName("TestToStateKind"),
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

  it("changeInto without atMs creates new state + via-occurrence + wires 1199/4672/4671", async () => {
    if (!servicesReady) return;

    const { poUid, stateUid: fromStateUid } = await createPOWithState();

    const result: any = await runtime.invoke(
      fromStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    expect(newStateUid).not.toBe(fromStateUid);

    // returnMap includes fromState and viaOccurrence
    expect(raw.returnMap?.fromState).toBe(fromStateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe("number");

    // New state is classified under toStateKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [newStateUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);

    // PO has 5448 fact pointing to newState
    const isInStateRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [poUid, IS_IN_STATE_REL, newStateUid],
    );
    expect(isInStateRows).toHaveLength(1);

    // 1199: fromState -> changed into -> newState
    const changedIntoRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [fromStateUid, IS_CHANGED_INTO_REL, newStateUid],
    );
    expect(changedIntoRows).toHaveLength(1);

    // Find the via-occurrence via 4672 fact
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);

    // 4671: viaOcc -> cause of begin of -> newState
    const causeBeginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginRows).toHaveLength(1);

    // Via-occurrence classified under the given kind
    const viaOccClassRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(viaOccClassRows).toHaveLength(1);
  });

  it("changeInto with atMs + pre-established period closes fromState and opens newState", async () => {
    if (!servicesReady) return;

    const { stateUid: fromStateUid } = await createPOWithState();

    // Pre-establish an open period on fromState
    await runtime.invoke(
      fromStateUid,
      "setOccurrenceBegin",
      { atMs: 1000000000000 },
      [collectionUid],
      collectionUid,
    );

    // Invoke changeInto with atMs
    const result: any = await runtime.invoke(
      fromStateUid,
      "changeInto",
      {
        toStateKindUid,
        viaOccurrenceKindUid: occurrenceKindUid,
        atMs: 1000000060000,
      },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // Via-occurrence
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);

    // fromState period should be closed (has 1281)
    const fromPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromStateUid, OCCURRED_DURING_REL],
    );
    expect(fromPeriodRows.length).toBeGreaterThanOrEqual(1);
    const fromPeriodUid = Number(fromPeriodRows[0].rh_object_uid);

    const endRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);

    // newState period should be opened (has 1384)
    const newPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newStateUid, OCCURRED_DURING_REL],
    );
    expect(newPeriodRows.length).toBeGreaterThanOrEqual(1);
    const newPeriodUid = Number(newPeriodRows[0].rh_object_uid);

    const beginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newPeriodUid, BEGINS_AT_REL],
    );
    expect(beginRows).toHaveLength(1);
  });

  it("changeInto with atMs but no pre-established period gives fromState a period that only ends, and opens newState (#1349)", async () => {
    if (!servicesReady) return;

    const { stateUid: fromStateUid } = await createPOWithState();

    const result: any = await runtime.invoke(
      fromStateUid,
      "changeInto",
      {
        toStateKindUid,
        viaOccurrenceKindUid: occurrenceKindUid,
        atMs: 1000000120000,
      },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();

    // Via-occurrence
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);

    // fromState gets a period that ends at atMs and has no begin (#1349)
    const fromPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromStateUid, OCCURRED_DURING_REL],
    );
    expect(fromPeriodRows).toHaveLength(1);
    const fromPeriodUid = Number(fromPeriodRows[0].rh_object_uid);
    const fromBeginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, BEGINS_AT_REL],
    );
    expect(fromBeginRows).toHaveLength(0);
    const fromEndRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [fromPeriodUid, TERMINATES_AT_REL],
    );
    expect(fromEndRows).toHaveLength(1);

    // newState SHOULD have a period (setOccurrenceBegin ran)
    const newPeriodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newStateUid, OCCURRED_DURING_REL],
    );
    expect(newPeriodRows.length).toBeGreaterThanOrEqual(1);
  });

  it("guard-skips when no PO occupies the state (no 5448 fact)", async () => {
    if (!servicesReady) return;

    // Create an orphaned state with no PO wired via 5448
    const orphanStateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("OrphanState"),
    );

    const result: any = await runtime.invoke(
      orphanStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toHaveLength(0);
  });

  it("returned UID is the new state, not the via-occurrence or fromState", async () => {
    if (!servicesReady) return;

    const { stateUid: fromStateUid } = await createPOWithState();

    const result: any = await runtime.invoke(
      fromStateUid,
      "changeInto",
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const returnedUid = raw.returnMap?.toState;
    expect(returnedUid).not.toBe(fromStateUid);

    // The via-occurrence is a different UID
    const causeEndRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);
    expect(returnedUid).not.toBe(viaOccUid);

    // Returned UID should be classified under toStateKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [returnedUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);
  });
});
