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

describe("endState compound method — E2E (#739)", () => {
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

  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const CLASSIFICATION_REL = 1225;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const OCCURRED_DURING_REL = 4872;
  const TERMINATES_AT_REL = 1281;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_endState_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      // Synthetic state kind (⊂ 790123) and occurrence kind (⊂ 193671).
      // FactService maintains their lineage caches.
      ({ uid: stateKindUid } = await mintKind(factService, {
        name: uniqueName("TestStateKind"),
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

  it("endState without atMs creates via-occurrence + wires 4672", async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("ActiveState"),
    );

    const result: any = await runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // Return should include state and viaOccurrence
    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe("number");

    // Find the via-occurrence: look for 4672 fact with stateUid on RH
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);
    const viaOccUid = Number(causalRows[0].lh_object_uid);

    // returnMap.viaOccurrence matches the DB-queried via-occurrence
    expect(raw.returnMap?.viaOccurrence).toBe(viaOccUid);

    // Verify via-occurrence is classified under the given kind
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(classRows).toHaveLength(1);
  });

  it("endState with atMs + pre-established open period closes the period", async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("TimedState"),
    );

    // Pre-establish an open period via setOccurrenceBegin
    await runtime.invoke(
      stateUid,
      "setOccurrenceBegin",
      { atMs: 1000000000000 },
      [collectionUid],
      collectionUid,
    );

    // Now end the state with atMs
    const result: any = await runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000060000 },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // Verify 4672 fact exists
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);

    // Verify the period was closed: find 4872 period, check it has 1281
    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows.length).toBeGreaterThanOrEqual(1);
    const periodUid = Number(periodRows[0].rh_object_uid);

    const endRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [periodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);
  });

  it("endState with atMs but no pre-established period gives the state a period that only ends (#1349)", async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("NoPeriodState"),
    );

    const result: any = await runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000120000 },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    // The via-occurrence's facts + 4672, and setOccurrenceEnd's period
    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(5);

    // 4672 fact should still exist
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);

    // setOccurrenceEnd made a period (4872) that ends at atMs and has no begin
    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows).toHaveLength(1);
    const periodUid = Number(periodRows[0].rh_object_uid);
    const beginRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1384",
      [periodUid],
    );
    expect(beginRows).toHaveLength(0);
    const endValues = await queryFacts(
      `rel_type_uid = 5025 AND lh_object_uid IN
         (SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2)`,
      [periodUid, TERMINATES_AT_REL],
    );
    expect(endValues.map((r) => r.rh_object_name)).toEqual(["1000000120000"]);
  });

  it("returned UID is the state, not the via-occurrence", async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(
      stateKindUid,
      "state",
      uniqueName("ReturnCheck"),
    );

    const result: any = await runtime.invoke(
      stateUid,
      "endState",
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);

    // The via-occurrence is a different UID
    const causalRows = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    expect(viaOccUid).not.toBe(stateUid);
  });
});
