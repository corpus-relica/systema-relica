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

/**
 * End-to-end tests for removal methods (disconnect, removePart, takeOut).
 *
 * Manually constructs the real FactService → PostgreSQL → CacheService → Redis
 * pipeline. Seeds facts via submitBinaryFacts, then invokes removal methods
 * and verifies deletion in both PostgreSQL and Redis.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Removal methods — E2E', () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let registry: MethodRegistry;
  let uidService: UIDService;
  let servicesReady = false;

  let disconnectDef: MethodDefinition;
  let removePartDef: MethodDefinition;
  let takeOutDef: MethodDefinition;
  let removeFromLocationDef: MethodDefinition;

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;

  let instanceUid: number;       // an individual Physical Object
  let occurrenceUid: number;     // an individual Occurrence
  let collectionUid: number;

  // Track seeded data for cleanup
  const cleanupFactUids: number[] = [];
  const cleanupEntityUids: number[] = [];

  /** Relation UIDs matching the create-side methods from #639 */
  const CONNECT_REL = 1487;
  const PART_OF_REL = 1190;
  const CONTAINMENT_REL = 4692;
  const PARTICIPATION_REL = 5644;

  const queryFact = async (factUid: number): Promise<any | null> => {
    const result = await pgPool.query(
      `SELECT * FROM facts WHERE fact_uid = $1`,
      [factUid],
    );
    return result.rows[0] || null;
  };

  /**
   * Seed a binary fact between two existing entities.
   * Returns the newly assigned fact_uid.
   */
  const seedFact = async (
    lhUid: number,
    lhName: string,
    relTypeUid: number,
    relTypeName: string,
    rhUid: number,
    rhName: string,
  ): Promise<number> => {
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [factUid, lhUid, lhName, relTypeUid, relTypeName, rhUid, rhName, collectionUid],
    );
    // Also populate Redis cache so deleteFact can clean it up
    await redis.sadd(`rlc:entity:${lhUid}:facts`, String(factUid));
    await redis.sadd(`rlc:entity:${rhUid}:facts`, String(factUid));
    cleanupFactUids.push(factUid);
    return factUid;
  };

  const buildContext = (
    entityUid: number,
    kindUid: number,
    params: Record<string, unknown>,
  ): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: { deleteEntity: jest.fn() } as any,
    graphService: graphService as any,
    entityUid,
    kindUid,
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

    // Find an individual Occurrence
    const occRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
      [OCCURRENCE_UID],
    );
    if (occRows.rows.length === 0) {
      console.warn('Skipping E2E: no Occurrence instance found.');
      return;
    }
    occurrenceUid = Number(occRows.rows[0].lh_object_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      // Circular dep: LinearizationService ↔ GellishBaseService ↔ CacheService
      const linearizationService = new LinearizationService(graphService, null as any);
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
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const lookups = await Promise.all([
        registry.lookup(PHYSICAL_OBJECT_UID, 'disconnect'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'removePart'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'takeOut'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'removeFromLocation'),
      ]);
      if (lookups.some(d => !d)) {
        console.warn('Skipping E2E: removal methods not found in graph');
        return;
      }
      [disconnectDef, removePartDef, takeOutDef, removeFromLocationDef] = lookups as MethodDefinition[];
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
    }
  }, 15000);

  afterAll(async () => {
    // Clean up any remaining seeded facts
    if (pgPool && cleanupFactUids.length > 0) {
      try {
        await pgPool.query(
          `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
          [cleanupFactUids],
        );
      } catch { /* ignore */ }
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
  // Per-method removal tests — seed fact, invoke, verify deleted
  // =====================================================================

  const removalMethods = [
    {
      method: disconnectDef,
      name: 'disconnect',
      relTypeUid: CONNECT_REL,
      relTypeName: 'is connected to',
      getEntityUid: () => instanceUid,
      kindUid: PHYSICAL_OBJECT_UID,
    },
    {
      method: removePartDef,
      name: 'removePart',
      relTypeUid: PART_OF_REL,
      relTypeName: 'is a part of',
      getEntityUid: () => instanceUid,
      kindUid: PHYSICAL_OBJECT_UID,
    },
    {
      method: takeOutDef,
      name: 'takeOut',
      relTypeUid: CONTAINMENT_REL,
      relTypeName: 'is contained in',
      getEntityUid: () => instanceUid,
      kindUid: PHYSICAL_OBJECT_UID,
    },
  ];

  describe.each(removalMethods)(
    '$name',
    ({ method, relTypeUid, relTypeName, getEntityUid, kindUid }) => {
      it('should delete the seeded fact from PostgreSQL', async () => {
        if (!servicesReady) return;

        const entityUid = getEntityUid();
        const targetUid = instanceUid; // reuse as target

        const factUid = await seedFact(
          entityUid,
          'e2e_lh_entity',
          relTypeUid,
          relTypeName,
          targetUid,
          'e2e_rh_entity',
        );

        // Verify fact exists before removal
        const before = await queryFact(factUid);
        expect(before).not.toBeNull();

        // Invoke removal method
        const ctx = buildContext(entityUid, kindUid, { factUid });
        const result = await interpreter.execute(method.definition, ctx);

        expect(result.deletedFacts).toBeDefined();
        expect(result.deletedFacts).toContain(factUid);

        // Verify fact is gone from PostgreSQL
        const after = await queryFact(factUid);
        expect(after).toBeNull();
      });
    },
  );

  // =====================================================================
  // removeFromLocation — query-based removal (takes locationUid, not factUid)
  // =====================================================================

  const LOCATION_REL = 5138;

  describe('removeFromLocation', () => {
    it('should deprecate the seeded 5138 fact between the entity and the given location', async () => {
      if (!servicesReady) return;

      const entityUid = instanceUid;
      const locationUid = instanceUid; // reuse as target — query matches same-UID rows too

      const factUid = await seedFact(
        entityUid,
        'e2e_rfl_entity',
        LOCATION_REL,
        'is located in',
        locationUid,
        'e2e_rfl_location',
      );

      // Fact present before
      const before = await queryFact(factUid);
      expect(before).not.toBeNull();

      // Invoke — locationUid is the param, entityUid is ambient on context
      const ctx = buildContext(entityUid, PHYSICAL_OBJECT_UID, { locationUid });
      const result = await interpreter.execute(
        removeFromLocationDef.definition,
        ctx,
      );

      expect(result.deletedFacts).toBeDefined();
      expect(result.deletedFacts.map(Number)).toContain(factUid);

      // Fact gone from Postgres after deprecation (deleteFact physically removes the row)
      const after = await queryFact(factUid);
      expect(after).toBeNull();
    });

    it('should be a no-op when no matching 5138 fact exists', async () => {
      if (!servicesReady) return;

      // Use an arbitrary locationUid for which no fact has been seeded
      const locationUid = 9999999998;
      const ctx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, { locationUid });

      const result = await interpreter.execute(
        removeFromLocationDef.definition,
        ctx,
      );

      // for_each over an empty $facts set — no deletions, no error
      expect(result.deletedFacts ?? []).toEqual([]);
    });
  });

  // =====================================================================
  // Invalid fact UID — error handling
  // =====================================================================

  describe('error handling', () => {
    it('should throw when deprecating a non-existent fact UID', async () => {
      if (!servicesReady) return;

      const nonExistentUid = 9999999999;
      const ctx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, {
        factUid: nonExistentUid,
      });

      await expect(
        interpreter.execute(disconnectDef.definition, ctx),
      ).rejects.toThrow(/not found for deprecation/);
    });
  });

  // =====================================================================
  // Cache cleanup — verify Redis entries removed
  // =====================================================================

  describe('cache cleanup', () => {
    it('should remove the fact from Redis entity fact sets after deprecation', async () => {
      if (!servicesReady) return;

      const entityUid = instanceUid;
      const targetUid = instanceUid;

      const factUid = await seedFact(
        entityUid,
        'e2e_cache_lh',
        CONNECT_REL,
        'is connected to',
        targetUid,
        'e2e_cache_rh',
      );

      // Verify fact appears in Redis cache
      const lhBefore = await redis.smembers(`rlc:entity:${entityUid}:facts`);
      expect(lhBefore.map(Number)).toContain(factUid);

      // Invoke removal
      const ctx = buildContext(entityUid, PHYSICAL_OBJECT_UID, { factUid });
      await interpreter.execute(disconnectDef.definition, ctx);

      // Verify fact removed from Redis
      const lhAfter = await redis.smembers(`rlc:entity:${entityUid}:facts`);
      expect(lhAfter.map(Number)).not.toContain(factUid);
    });
  });
});
