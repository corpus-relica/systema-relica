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
 * End-to-end tests for subjectTo compound method (#732).
 *
 * Verifies:
 *   1. Default involvement relation: creates occurrence + wires 5644 involvement
 *   2. Explicit involvementRelUid: uses provided relation instead of default
 *   3. Returned UID is the new occurrence, classified under the given kind
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("subjectTo compound method — E2E (#732)", () => {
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

  const OCCURRENCE_UID = 193671;
  const PHYSICAL_OBJECT_UID = 730044;
  const DEFAULT_INVOLVEMENT_REL_UID = 5644;
  const CLASSIFICATION_REL = 1225;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let poKindUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_subjectTo_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      // Provision synthetic occurrence and physical-object kind
      // specializations. FactService maintains their lineage caches so
      // dispatch walks reach the right registrations.
      ({ uid: occurrenceKindUid } = await mintKind(factService, {
        name: uniqueName("TestOccKind"),
        parentUid: OCCURRENCE_UID,
        parentName: "occurrence",
        collectionUid,
      }));
      ({ uid: poKindUid } = await mintKind(factService, {
        name: uniqueName("TestPOKind"),
        parentUid: PHYSICAL_OBJECT_UID,
        parentName: "physical object",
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

  it("subjectTo with default involvement relation creates occurrence + 5644 involvement", async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Car"),
    );

    const result: any = await runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    // The return should include occurrence and involvementFact
    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();
    expect(typeof occUid).toBe("number");

    expect(raw.returnMap?.involvementFact).toBeDefined();
    expect(typeof raw.returnMap?.involvementFact).toBe("number");

    // Verify classification fact: occurrence → 1225 → occurrenceKindUid
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(classRows).toHaveLength(1);

    // Verify involvement fact: occurrence → 5644 → poUid
    const invRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, DEFAULT_INVOLVEMENT_REL_UID, poUid],
    );
    expect(invRows).toHaveLength(1);
  });

  it("subjectTo with explicit involvementRelUid uses provided relation", async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Person"),
    );
    const customInvolvementRelUid = 4785; // involvement as input — any real involvement subtype

    const result: any = await runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid, involvementRelUid: customInvolvementRelUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);

    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();

    // Verify involvement uses the custom relation, NOT the default 5644
    const customRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, customInvolvementRelUid, poUid],
    );
    expect(customRows).toHaveLength(1);

    // Verify no default-involvement fact was created
    const defaultRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, DEFAULT_INVOLVEMENT_REL_UID, poUid],
    );
    expect(defaultRows).toHaveLength(0);
  });

  it("returned UID is the occurrence, classified under the given kind", async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("Truck"),
    );

    const result: any = await runtime.invoke(
      poUid,
      "subjectTo",
      { occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(result);

    const occUid = raw.returnMap?.occurrence;
    expect(occUid).toBeDefined();

    // The returned UID should have a 1225 classification under occurrenceKindUid
    const rows = await queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
      occUid,
      CLASSIFICATION_REL,
    ]);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].rh_object_uid)).toBe(occurrenceKindUid);
  });
});
