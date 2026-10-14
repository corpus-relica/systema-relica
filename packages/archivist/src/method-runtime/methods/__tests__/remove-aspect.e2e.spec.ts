import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodInterpreterService } from "../../dsl/method-interpreter.service";
import { QueryService } from "../../../query/query.service";
import { GellishToSQLConverter } from "../../../query/GellishToSQLConverter";
import { QueryResultProcessor } from "../../../query/query-result-processor.service";
import { MethodContext, MethodDefinition } from "../../method-runtime.types";
import { MethodRegistry } from "../../method-registry";
import { GraphServicePg } from "../../../graph/graph.service.pg";
import { FactService } from "../../../fact/fact.service";
import { CacheService } from "../../../cache/cache.service";
import { GellishBaseService } from "../../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../../linearization/linearization.service";
import { UIDService } from "../../../uid/uid.service";
import { ConceptService } from "../../../concept/concept.service";
import { e2ePool, e2eRedis } from "../../../../test/e2e/harness";

/**
 * End-to-end tests for removeAspect method.
 *
 * Lifecycle tests: create an aspect via addQualifiedAspect / addQuantitativeAspect,
 * then remove it via removeAspect(aspectUid) on its owner (#1315), verifying
 * cleanup in PostgreSQL. A number is interned by name, so another aspect may
 * share it: removeAspect deletes the number only when nothing else uses it.
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("removeAspect — E2E", () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let registry: MethodRegistry;
  let conceptService: ConceptService;
  let servicesReady = false;

  let addQualifiedAspectDef: MethodDefinition;
  let addQuantitativeAspectDef: MethodDefinition;
  let removeAspectDef: MethodDefinition;

  const PHYSICAL_OBJECT_UID = 730044;
  let instanceUid: number;
  let collectionUid: number;

  // Known aspect kind + qualification UIDs (must exist in DB)
  let aspectKindUid: number; // e.g. colour
  let qualificationUid: number; // e.g. green

  // A number no other aspect on the clone has, so it is new (interned by name).
  const uniqueNumber = () =>
    `${Math.floor(Math.random() * 1e6)}.${Math.floor(Math.random() * 90) + 10}`;

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return result.rows;
  };

  const queryFactsByEntity = async (entityUid: number): Promise<any[]> => {
    return queryFacts("lh_object_uid = $1 OR rh_object_uid = $1", [entityUid]);
  };

  const buildContext = (
    params: Record<string, unknown>,
    entityUid = instanceUid,
  ): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: conceptService as any,
    graphService: graphService as any,
    entityUid,
    kindUid: PHYSICAL_OBJECT_UID,
    visibleCollections: [collectionUid],
    defaultCollectionId: collectionUid,
    collectionUid,
    params,
  });

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn("Skipping E2E: PostgreSQL unavailable.", err.message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn("Skipping E2E: Redis unavailable.", err.message);
      return;
    }

    // Find a collection
    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn("Skipping E2E: no collection found.");
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    // Find an individual Physical Object
    const poRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
      [PHYSICAL_OBJECT_UID],
    );
    if (poRows.rows.length === 0) {
      console.warn("Skipping E2E: no Physical Object instance found.");
      return;
    }
    instanceUid = Number(poRows.rows[0].lh_object_uid);

    // Find a qualified aspect kind and a qualification value
    // Look for an existing "has as aspect" (1727) fact with a qualfied aspect
    // that has a 5020 (qualification) fact
    const aspectRows = await pgPool.query(
      `SELECT f1.rh_object_uid AS aspect_uid, f2.rh_object_uid AS aspect_kind_uid, f3.rh_object_uid AS qualification_uid
       FROM facts f1
       JOIN facts f2 ON f2.lh_object_uid = f1.rh_object_uid AND f2.rel_type_uid = 1225
       JOIN facts f3 ON f3.lh_object_uid = f1.rh_object_uid AND f3.rel_type_uid = 5020
       WHERE f1.rel_type_uid = 1727
       LIMIT 1`,
    );
    if (aspectRows.rows.length === 0) {
      console.warn(
        "Skipping E2E: no qualified aspect found in DB to derive kind/qualification UIDs.",
      );
      return;
    }
    aspectKindUid = Number(aspectRows.rows[0].aspect_kind_uid);
    qualificationUid = Number(aspectRows.rows[0].qualification_uid);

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

      const uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any, // conceptService stub (not used by submitBinaryFacts)
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      // Real ConceptService for delete: steps
      conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );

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

      const lookups = await Promise.all([
        registry.lookup(PHYSICAL_OBJECT_UID, "addQualifiedAspect"),
        registry.lookup(PHYSICAL_OBJECT_UID, "addQuantitativeAspect"),
        registry.lookup(PHYSICAL_OBJECT_UID, "removeAspect"),
      ]);
      if (lookups.some((d) => !d)) {
        console.warn("Skipping E2E: aspect methods not found in graph");
        return;
      }
      [addQualifiedAspectDef, addQuantitativeAspectDef, removeAspectDef] =
        lookups as MethodDefinition[];
      servicesReady = true;
    } catch (err) {
      console.warn("Skipping E2E: service construction failed.", err.message);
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

  // =====================================================================
  // Qualified aspect lifecycle: add → verify → remove → verify cleanup
  // =====================================================================

  describe("qualified aspect lifecycle", () => {
    it("should create and then fully remove a qualified aspect", async () => {
      if (!servicesReady) return;

      // Step 1: Create the qualified aspect via addQualifiedAspect
      const addCtx = buildContext({
        aspectKindUid,
        qualificationUid,
      });
      const addResult = await interpreter.execute(
        addQualifiedAspectDef.definition,
        addCtx,
      );

      expect(addResult.createdFacts).toBeDefined();
      expect(addResult.createdFacts!.length).toBe(3); // classification + qualification + relation

      const addedFactUids = addResult.createdFacts!;

      // Identify the aspect entity UID (LH of the classification fact — rel 1225)
      const classificationFact = await queryFacts("fact_uid = $1", [
        addedFactUids[0],
      ]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);

      // Identify the 1727 relation fact UID (the last one created)
      const relationFactUid = addedFactUids[2];

      // Verify the aspect entity has facts in PG
      const aspectFactsBefore = await queryFactsByEntity(aspectUid);
      expect(aspectFactsBefore.length).toBeGreaterThanOrEqual(3);

      // Step 2: Remove the aspect via removeAspect, on its owner
      const removeResult = await interpreter.execute(
        removeAspectDef.definition,
        buildContext({ aspectUid }),
      );

      expect(removeResult.deletedFacts!).toContain(relationFactUid);

      // Step 3: Verify all facts involving the aspect entity are gone from PG
      const aspectFactsAfter = await queryFactsByEntity(aspectUid);
      expect(aspectFactsAfter).toHaveLength(0);

      // The quality is shared vocabulary: it stays
      expect(await queryFactsByEntity(qualificationUid)).not.toHaveLength(0);
    });
  });

  // =====================================================================
  // Quantitative aspect lifecycle: add → verify → remove → verify cleanup
  // =====================================================================

  describe("quantitative aspect lifecycle", () => {
    it("should create and then fully remove a quantitative aspect including value entity", async () => {
      if (!servicesReady) return;

      // Step 1: Create the quantitative aspect via addQuantitativeAspect
      const addCtx = buildContext({
        aspectKindUid,
        valueStr: uniqueNumber(),
        scalarKind: 928234, // rational number 2 decimals
      });
      const addResult = await interpreter.execute(
        addQuantitativeAspectDef.definition,
        addCtx,
      );

      expect(addResult.createdFacts).toBeDefined();
      expect(addResult.createdFacts!.length).toBe(4); // classification + value-classification + scale-value + relation

      const addedFactUids = addResult.createdFacts!;

      // Identify entities: aspect (LH of first fact), value (LH of second fact)
      const classificationFact = await queryFacts("fact_uid = $1", [
        addedFactUids[0],
      ]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);

      const valueClassFact = await queryFacts("fact_uid = $1", [
        addedFactUids[1],
      ]);
      const valueUid = Number(valueClassFact[0].lh_object_uid);

      // Identify the 1727 relation fact UID (the last one created)
      const relationFactUid = addedFactUids[3];

      // Verify both entities have facts in PG
      const aspectFactsBefore = await queryFactsByEntity(aspectUid);
      expect(aspectFactsBefore.length).toBeGreaterThanOrEqual(3);
      const valueFactsBefore = await queryFactsByEntity(valueUid);
      expect(valueFactsBefore.length).toBeGreaterThanOrEqual(1);

      // Step 2: Remove the aspect via removeAspect, on its owner
      const removeResult = await interpreter.execute(
        removeAspectDef.definition,
        buildContext({ aspectUid }),
      );

      expect(removeResult.deletedFacts!).toContain(relationFactUid);

      // Step 3: Verify all facts involving the aspect entity are gone from PG
      const aspectFactsAfter = await queryFactsByEntity(aspectUid);
      expect(aspectFactsAfter).toHaveLength(0);

      // Step 4: Nothing else used the number, so it is gone too
      const valueFactsAfter = await queryFactsByEntity(valueUid);
      expect(valueFactsAfter).toHaveLength(0);
    });
  });

  // =====================================================================
  // A shared number, and the wrong owner (#1315)
  // =====================================================================

  const addNumber = async (valueStr: string) => {
    const result = await interpreter.execute(
      addQuantitativeAspectDef.definition,
      buildContext({ aspectKindUid, valueStr, scalarKind: 928234 }),
    );
    const facts = await Promise.all(
      result.createdFacts!.map(
        async (uid) => (await queryFacts("fact_uid = $1", [uid]))[0],
      ),
    );
    const aspectUid = Number(
      facts.find((f) => Number(f.rel_type_uid) === 1727).rh_object_uid,
    );
    const valueUid = Number(
      facts.find((f) => Number(f.rel_type_uid) === 5025).rh_object_uid,
    );
    return { aspectUid, valueUid };
  };

  describe("a number two aspects share", () => {
    it("stays while the other aspect uses it, and goes with the last one", async () => {
      if (!servicesReady) return;
      const valueStr = uniqueNumber();
      const first = await addNumber(valueStr);
      const second = await addNumber(valueStr);
      expect(second.valueUid).toBe(first.valueUid); // interned by name

      await interpreter.execute(
        removeAspectDef.definition,
        buildContext({ aspectUid: first.aspectUid }),
      );

      expect(await queryFactsByEntity(first.aspectUid)).toHaveLength(0);
      const kept = await queryFacts(
        "rel_type_uid = 5025 AND rh_object_uid = $1",
        [first.valueUid],
      );
      expect(kept.map((f) => Number(f.lh_object_uid))).toEqual([
        second.aspectUid,
      ]);

      await interpreter.execute(
        removeAspectDef.definition,
        buildContext({ aspectUid: second.aspectUid }),
      );

      expect(await queryFactsByEntity(second.aspectUid)).toHaveLength(0);
      expect(await queryFactsByEntity(first.valueUid)).toHaveLength(0);
    });
  });

  describe("an aspect of something else", () => {
    it("deletes nothing and doesn't fail", async () => {
      if (!servicesReady) return;
      const { aspectUid, valueUid } = await addNumber(uniqueNumber());
      const before = await queryFactsByEntity(aspectUid);

      const result = await interpreter.execute(
        removeAspectDef.definition,
        buildContext({ aspectUid }, PHYSICAL_OBJECT_UID), // not its owner
      );

      expect(result.deletedFacts ?? []).toHaveLength(0);
      expect(await queryFactsByEntity(aspectUid)).toHaveLength(before.length);
      expect(await queryFactsByEntity(valueUid)).not.toHaveLength(0);
    });
  });
});
