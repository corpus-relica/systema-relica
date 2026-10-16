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

/**
 * End-to-end tests for causal write methods (#693):
 *   - relateCause (on State; reached from Occurrence via supertype walk)
 *   - unrelateCause (on State; inverse of relateCause)
 *
 * Verifies:
 *   1. `relateCause` creates a single 1922 fact when invoked on a state
 *      entity, stored cause first (`cause > 1922 > effect`: 1922's role 1 is
 *      the cause)
 *   2. `relateCause` dispatch works for occurrence entities (supertype walk —
 *      Occurrence (193671) is a subtype of State (790123))
 *   3. `unrelateCause` deprecates the 1922 fact by UID
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Causal write methods — E2E (#693)", () => {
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
  const HAS_AS_CAUSE_REL = 1922;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_cause_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      // Provision synthetic state and occurrence kinds. FactService maintains
      // their lineage caches — for Scenario B (occurrence-as-effect) that is
      // the load-bearing plumbing proving `relateCause` on State is reachable
      // from an occurrence entity (the lineage walk must include State 790123).
      ({ uid: stateKindUid } = await mintKind(factService, {
        name: uniqueName("TestStateKind"),
        parentUid: STATE_UID,
        parentName: "state",
        collectionUid,
      }));
      ({ uid: occurrenceKindUid } = await mintKind(factService, {
        name: uniqueName("TestOccurrenceKind"),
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

  describe("relateCause — state as effect", () => {
    it("creates exactly one 1922 fact with $cause lh and $effect rh", async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Overheating"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("CoolantFailure"),
      );

      const result: any = await runtime.invoke(
        stateUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [causeUid, HAS_AS_CAUSE_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("relateCause — occurrence as effect (supertype dispatch)", () => {
    it("dispatch reaches State-registered method from an occurrence entity and creates the 1922 fact", async () => {
      if (!servicesReady) return;

      const effectUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("SystemShutdown"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("PowerSurge"),
      );

      const result: any = await runtime.invoke(
        effectUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // If dispatch didn't walk up to State, the invoke would throw
      // (method not found for Occurrence) — getting here is itself evidence.
      expect(raw.createdFacts).toHaveLength(1);

      const rows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [causeUid, HAS_AS_CAUSE_REL, effectUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe("unrelateCause — deprecates the fact", () => {
    it("removes the 1922 fact between the state and the given cause", async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(
        stateKindUid,
        "state",
        uniqueName("Degraded"),
      );
      const causeUid = await createIndividual(
        occurrenceKindUid,
        "occurrence",
        uniqueName("Overload"),
      );

      const createResult: any = await runtime.invoke(
        stateUid,
        "relateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const createRaw = unwrap(createResult);
      const factUid = Number(createRaw.createdFacts[0]);

      const beforeRows = await queryFacts("fact_uid = $1", [factUid]);
      expect(beforeRows).toHaveLength(1);

      const unrelateResult: any = await runtime.invoke(
        stateUid,
        "unrelateCause",
        { causeUid },
        [collectionUid],
        collectionUid,
      );
      const unrelateRaw = unwrap(unrelateResult);
      expect(unrelateRaw.deletedFacts.map(Number)).toContain(factUid);

      const afterRows = await queryFacts("fact_uid = $1", [factUid]);
      expect(afterRows).toHaveLength(0);
    }, 15000);
  });
});
