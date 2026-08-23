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
 * End-to-end tests for createKind and create methods.
 *
 * Manually constructs the real FactService → PostgreSQL → CacheService → Redis
 * pipeline. Services not needed by submitBinaryFacts are stubbed.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Entity creation methods — E2E', () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let registry: MethodRegistry;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  let instanceUid: number;
  let collectionUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return result.rows;
  };

  const buildContext = (params: Record<string, unknown>): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: { deleteEntity: jest.fn() } as any,
    graphService: graphService as any,
    entityUid: instanceUid,
    kindUid: PHYSICAL_OBJECT_UID,
    visibleCollections: [collectionUid],
    defaultCollectionId: null,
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

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    const instanceRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
      [PHYSICAL_OBJECT_UID],
    );
    if (instanceRows.rows.length === 0) {
      console.warn('Skipping E2E: no Physical Object instance found.');
      return;
    }
    instanceUid = Number(instanceRows.rows[0].lh_object_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      // Circular dep: LinearizationService ↔ GellishBaseService ↔ CacheService
      // Construct with null, then wire up manually.
      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      gellishBaseService = new GellishBaseService(graphService, cacheService);
      // Patch the circular reference
      (linearizationService as any).gellishBaseService = gellishBaseService;
      const uidService = new UIDService(graphService);
      await uidService.onModuleInit(); // sync with DB to avoid UID collisions

      // FactService needs validationService and queryService, but submitBinaryFacts
      // only uses graphService, gellishBaseService, cacheService, and uidService.
      // Stub the unused deps.
      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any, // conceptService
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any, // validationService
        { executeQuery: jest.fn() } as any, // queryService
      );

      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
    }
  }, 15000);

  afterAll(async () => {
    if (pgPool && createdFactUids.length > 0) {
      try {
        await pgPool.query(
          `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
          [createdFactUids],
        );
      } catch { /* ignore */ }
    }
    if (pgPool && createdEntityUids.length > 0) {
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
    // Close the GraphServicePg pool (separate from pgPool)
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
  // createKind — real DB + cache verification
  // =====================================================================

  describe('createKind', () => {
    let createKindDef: MethodDefinition;

    beforeAll(async () => {
      if (!servicesReady) return;
      const def = await registry.lookup(PHYSICAL_OBJECT_UID, 'createKind');
      if (!def) {
        console.warn('Skipping E2E: createKind method not found in graph for kind 730044');
        return;
      }
      createKindDef = def;
    });

    it('should create a specialization fact (1146) in PostgreSQL', async () => {
      if (!servicesReady || !createKindDef) return;

      const kindName = uniqueName('TestKind');
      const ctx = buildContext({
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
      });

      const result = await interpreter.execute(createKindDef.definition, ctx);

      expect(result.createdFacts).toBeDefined();
      expect(result.createdFacts!.length).toBe(1);

      const factUid = result.createdFacts![0];
      createdFactUids.push(factUid);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      expect(facts).toHaveLength(1);

      const fact = facts[0];
      expect(Number(fact.rel_type_uid)).toBe(1146);
      expect(fact.lh_object_name).toBe(kindName);
      expect(Number(fact.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);

      createdEntityUids.push(Number(fact.lh_object_uid));
    });

    it('should persist partial_definition and full_definition in PostgreSQL', async () => {
      if (!servicesReady || !createKindDef) return;

      const kindName = uniqueName('DescribedKind');
      const description = 'A kind for E2E definition metadata testing';
      const ctx = buildContext({
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
        description,
      });

      const result = await interpreter.execute(createKindDef.definition, ctx);
      const factUid = result.createdFacts![0];
      createdFactUids.push(factUid);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      expect(facts).toHaveLength(1);
      expect(facts[0].partial_definition).toBe(description);
      expect(facts[0].full_definition).toBe(description);

      createdEntityUids.push(Number(facts[0].lh_object_uid));
    });

    it('should update the Redis descendants cache for the supertype', async () => {
      if (!servicesReady || !createKindDef) return;

      const kindName = uniqueName('CacheTestKind');
      const ctx = buildContext({
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
      });

      const result = await interpreter.execute(createKindDef.definition, ctx);
      const factUid = result.createdFacts![0];
      createdFactUids.push(factUid);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      const newEntityUid = Number(facts[0].lh_object_uid);
      createdEntityUids.push(newEntityUid);

      const descendants = await redis.smembers(
        `rlc:entity:${PHYSICAL_OBJECT_UID}:subtypes`,
      );
      const descendantUids = descendants.map((d) => parseInt(d, 10));
      expect(descendantUids).toContain(newEntityUid);
    });
  });

  // =====================================================================
  // create — real DB verification
  // =====================================================================

  describe('create', () => {
    let createDef: MethodDefinition;

    beforeAll(async () => {
      if (!servicesReady) return;
      const def = await registry.lookup(PHYSICAL_OBJECT_UID, 'create');
      if (!def) {
        console.warn('Skipping E2E: create method not found in graph for kind 730044');
        return;
      }
      createDef = def;
    });

    it('should create a classification fact (1225) in PostgreSQL', async () => {
      if (!servicesReady || !createDef) return;

      const entityName = uniqueName('TestIndividual');
      const ctx = buildContext({
        name: entityName,
        kindUid: PHYSICAL_OBJECT_UID,
      });

      const result = await interpreter.execute(createDef.definition, ctx);

      expect(result.createdFacts).toBeDefined();
      expect(result.createdFacts!.length).toBe(1);

      const factUid = result.createdFacts![0];
      createdFactUids.push(factUid);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      expect(facts).toHaveLength(1);

      const fact = facts[0];
      expect(Number(fact.rel_type_uid)).toBe(1225);
      expect(fact.lh_object_name).toBe(entityName);
      expect(Number(fact.rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);

      // #1008 omission contract: no description → both definition columns
      // carry no content (the insert path stores '' for unset text columns)
      expect(fact.partial_definition || null).toBeNull();
      expect(fact.full_definition || null).toBeNull();

      createdEntityUids.push(Number(fact.lh_object_uid));
    });

    it('should persist partial_definition and full_definition when description is provided', async () => {
      if (!servicesReady || !createDef) return;

      const entityName = uniqueName('DescribedIndividual');
      const description = 'An individual for E2E definition metadata testing';
      const ctx = buildContext({
        name: entityName,
        kindUid: PHYSICAL_OBJECT_UID,
        description,
      });

      const result = await interpreter.execute(createDef.definition, ctx);
      const factUid = result.createdFacts![0];
      createdFactUids.push(factUid);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      expect(facts).toHaveLength(1);
      expect(Number(facts[0].rel_type_uid)).toBe(1225);
      expect(facts[0].partial_definition).toBe(description);
      expect(facts[0].full_definition).toBe(description);

      createdEntityUids.push(Number(facts[0].lh_object_uid));
    });
  });
});
