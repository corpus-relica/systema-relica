import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { MethodContext, MethodDefinition } from '../../method-runtime.types';
import { MethodRegistry } from '../../method-registry';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';

/**
 * End-to-end tests for removeAspect method.
 *
 * Lifecycle tests: create an aspect via addQualifiedAspect / addQuantitativeAspect,
 * then remove it via removeAspect, verifying complete cleanup in PostgreSQL and Redis.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('removeAspect — E2E', () => {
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
  let aspectKindUid: number;   // e.g. colour
  let qualificationUid: number; // e.g. green

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return result.rows;
  };

  const queryFactsByEntity = async (entityUid: number): Promise<any[]> => {
    return queryFacts(
      'lh_object_uid = $1 OR rh_object_uid = $1',
      [entityUid],
    );
  };

  const buildContext = (params: Record<string, unknown>): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: conceptService as any,
    graphService: graphService as any,
    entityUid: instanceUid,
    kindUid: PHYSICAL_OBJECT_UID,
    visibleCollections: [collectionUid],
    defaultCollectionId: collectionUid,
    collectionUid,
    params,
  });

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });

    redis = new Redis({
      host: 'localhost',
      port: 6379,
      password: 'redis',
      lazyConnect: true,
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', err.message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', err.message);
      return;
    }

    // Find a collection
    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    // Find an individual Physical Object
    const poRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
      [PHYSICAL_OBJECT_UID],
    );
    if (poRows.rows.length === 0) {
      console.warn('Skipping E2E: no Physical Object instance found.');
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
      console.warn('Skipping E2E: no qualified aspect found in DB to derive kind/qualification UIDs.');
      return;
    }
    aspectKindUid = Number(aspectRows.rows[0].aspect_kind_uid);
    qualificationUid = Number(aspectRows.rows[0].qualification_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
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
      conceptService = new ConceptService(graphService, cacheService, gellishBaseService);

      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const lookups = await Promise.all([
        registry.lookup(PHYSICAL_OBJECT_UID, 'addQualifiedAspect'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'addQuantitativeAspect'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'removeAspect'),
      ]);
      if (lookups.some(d => !d)) {
        console.warn('Skipping E2E: aspect methods not found in graph');
        return;
      }
      [addQualifiedAspectDef, addQuantitativeAspectDef, removeAspectDef] = lookups as MethodDefinition[];
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
    }
  }, 15000);

  afterAll(async () => {
    // Clean up any remaining facts/entities from test runs
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      if (createdEntityUids.length > 0) {
        for (const uid of createdEntityUids) {
          try {
            await pgPool.query(
              `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
              [uid],
            );
          } catch { /* ignore */ }
        }
        if (redis) {
          for (const uid of createdEntityUids) {
            try {
              await redis.del(`rlc:entity:${uid}:subtypes`);
              await redis.del(`rlc:entity:${uid}:lineage`);
              await redis.del(`rlc:entity:${uid}:facts`);
            } catch { /* ignore */ }
          }
        }
      }
    }
    if (graphService) {
      try { await (graphService as any)?.pool?.end?.(); } catch { /* ignore */ }
    }
    if (redis) {
      try { redis.disconnect(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  }, 15000);

  // =====================================================================
  // Qualified aspect lifecycle: add → verify → remove → verify cleanup
  // =====================================================================

  describe('qualified aspect lifecycle', () => {
    it('should create and then fully remove a qualified aspect', async () => {
      if (!servicesReady) return;

      // Step 1: Create the qualified aspect via addQualifiedAspect
      const addCtx = buildContext({
        aspectKindUid,
        qualificationUid,
      });
      const addResult = await interpreter.execute(addQualifiedAspectDef.definition, addCtx);

      expect(addResult.createdFacts).toBeDefined();
      expect(addResult.createdFacts!.length).toBe(3); // classification + qualification + relation

      const addedFactUids = addResult.createdFacts!;
      createdFactUids.push(...addedFactUids);

      // Identify the aspect entity UID (LH of the classification fact — rel 1225)
      const classificationFact = await queryFacts('fact_uid = $1', [addedFactUids[0]]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(aspectUid);

      // Identify the 1727 relation fact UID (the last one created)
      const relationFactUid = addedFactUids[2];

      // Verify the aspect entity has facts in PG
      const aspectFactsBefore = await queryFactsByEntity(aspectUid);
      expect(aspectFactsBefore.length).toBeGreaterThanOrEqual(3);

      // Verify Redis cache has entries for the aspect entity
      const redisBefore = await redis.smembers(`rlc:entity:${aspectUid}:facts`);
      expect(redisBefore.length).toBeGreaterThanOrEqual(3);

      // Step 2: Remove the aspect via removeAspect
      const removeCtx = buildContext({
        factUid: relationFactUid,
        aspectUid,
      });
      const removeResult = await interpreter.execute(removeAspectDef.definition, removeCtx);

      expect(removeResult.deletedFacts).toBeDefined();
      expect(removeResult.deletedFacts!).toContain(relationFactUid);

      // Step 3: Verify all facts involving the aspect entity are gone from PG
      const aspectFactsAfter = await queryFactsByEntity(aspectUid);
      expect(aspectFactsAfter).toHaveLength(0);

      // Step 4: Verify Redis cache is cleaned up for the aspect entity
      const redisAfter = await redis.smembers(`rlc:entity:${aspectUid}:facts`);
      expect(redisAfter).toHaveLength(0);
    });
  });

  // =====================================================================
  // Quantitative aspect lifecycle: add → verify → remove → verify cleanup
  // =====================================================================

  describe('quantitative aspect lifecycle', () => {
    it('should create and then fully remove a quantitative aspect including value entity', async () => {
      if (!servicesReady) return;

      // Step 1: Create the quantitative aspect via addQuantitativeAspect
      const addCtx = buildContext({
        aspectKindUid,
        valueStr: '42.00',
        scalarKind: 928234, // rational number 2 decimals
      });
      const addResult = await interpreter.execute(addQuantitativeAspectDef.definition, addCtx);

      expect(addResult.createdFacts).toBeDefined();
      expect(addResult.createdFacts!.length).toBe(4); // classification + value-classification + scale-value + relation

      const addedFactUids = addResult.createdFacts!;
      createdFactUids.push(...addedFactUids);

      // Identify entities: aspect (LH of first fact), value (LH of second fact)
      const classificationFact = await queryFacts('fact_uid = $1', [addedFactUids[0]]);
      const aspectUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(aspectUid);

      const valueClassFact = await queryFacts('fact_uid = $1', [addedFactUids[1]]);
      const valueUid = Number(valueClassFact[0].lh_object_uid);
      createdEntityUids.push(valueUid);

      // Identify the 1727 relation fact UID (the last one created)
      const relationFactUid = addedFactUids[3];

      // Verify both entities have facts in PG
      const aspectFactsBefore = await queryFactsByEntity(aspectUid);
      expect(aspectFactsBefore.length).toBeGreaterThanOrEqual(3);
      const valueFactsBefore = await queryFactsByEntity(valueUid);
      expect(valueFactsBefore.length).toBeGreaterThanOrEqual(1);

      // Verify Redis cache has entries for both entities
      const aspectRedisBefore = await redis.smembers(`rlc:entity:${aspectUid}:facts`);
      expect(aspectRedisBefore.length).toBeGreaterThanOrEqual(3);
      const valueRedisBefore = await redis.smembers(`rlc:entity:${valueUid}:facts`);
      expect(valueRedisBefore.length).toBeGreaterThanOrEqual(1);

      // Step 2: Remove the aspect via removeAspect
      const removeCtx = buildContext({
        factUid: relationFactUid,
        aspectUid,
      });
      const removeResult = await interpreter.execute(removeAspectDef.definition, removeCtx);

      expect(removeResult.deletedFacts).toBeDefined();
      expect(removeResult.deletedFacts!).toContain(relationFactUid);

      // Step 3: Verify all facts involving the aspect entity are gone from PG
      const aspectFactsAfter = await queryFactsByEntity(aspectUid);
      expect(aspectFactsAfter).toHaveLength(0);

      // Step 4: Verify all facts involving the value entity are gone from PG (orphan cleanup)
      const valueFactsAfter = await queryFactsByEntity(valueUid);
      expect(valueFactsAfter).toHaveLength(0);

      // Step 5: Verify Redis cache is cleaned up for both entities
      const aspectRedisAfter = await redis.smembers(`rlc:entity:${aspectUid}:facts`);
      expect(aspectRedisAfter).toHaveLength(0);
      const valueRedisAfter = await redis.smembers(`rlc:entity:${valueUid}:facts`);
      expect(valueRedisAfter).toHaveLength(0);
    });
  });

  // =====================================================================
  // Error handling
  // =====================================================================

  describe('error handling', () => {
    it('should throw when deprecating a non-existent factUid', async () => {
      if (!servicesReady) return;

      const removeCtx = buildContext({
        factUid: 9999999999,
        aspectUid: instanceUid, // valid entity, but factUid doesn't exist
      });

      await expect(
        interpreter.execute(removeAspectDef.definition, removeCtx),
      ).rejects.toThrow(/not found for deprecation/);
    });
  });
});
