import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { MethodBootstrapper } from '../../method-bootstrapper.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';

describe('Directional causal write methods — E2E (#736)', () => {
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
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const IS_CAUSE_OF_END_OF_REL = 4672;

  let collectionUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_causalDir_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = uidService.reserveEntityUID(1)[0];
    const factUid = uidService.reserveFactUID(1)[0];

    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1225, 'is classified as a', $4, $5, $6)`,
      [factUid, entityUid, name, kindUid, kindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${entityUid}:facts`, String(factUid));

    createdFactUids.push(factUid);
    createdEntityUids.push(entityUid);
    return entityUid;
  };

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
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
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

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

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

      conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry();

      const bootstrapper = new MethodBootstrapper(registry);
      bootstrapper.onModuleInit();

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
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

      // Provision state kind (specialization of 790123)
      const stateKindName = uniqueName('TestStateKind');
      stateKindUid = uidService.reserveEntityUID(1)[0];
      const stateKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'state', $5)`,
        [stateKindFactUid, stateKindUid, stateKindName, STATE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${stateKindUid}:facts`, String(stateKindFactUid));
      createdFactUids.push(stateKindFactUid);
      createdEntityUids.push(stateKindUid);

      // Provision occurrence kind (specialization of 193671)
      const occurrenceKindName = uniqueName('TestOccKind');
      occurrenceKindUid = uidService.reserveEntityUID(1)[0];
      const occurrenceKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [occurrenceKindFactUid, occurrenceKindUid, occurrenceKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${occurrenceKindUid}:facts`, String(occurrenceKindFactUid));
      createdFactUids.push(occurrenceKindFactUid);
      createdEntityUids.push(occurrenceKindUid);

      // Populate lineage caches
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (stateLineage.length === 0 || occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: lineage not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(stateKindUid, [
        stateKindUid,
        ...stateLineage,
      ]);
      await cacheService.addToEntityLineageCache(occurrenceKindUid, [
        occurrenceKindUid,
        ...occurrenceLineage,
      ]);

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 15000);

  afterAll(async () => {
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
          if (redis) {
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

  describe('causeBeginOf — occurrence vantage', () => {
    it('creates a 4671 fact with occurrence on LH, state on RH', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Treatment'));
      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('Recovery'));

      const result: any = await runtime.invoke(
        occUid,
        'causeBeginOf',
        { stateUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      const rows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [occUid, IS_CAUSE_OF_BEGIN_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe('causeEndOf — occurrence vantage', () => {
    it('creates a 4672 fact with occurrence on LH, state on RH', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Collision'));
      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('PreCollision'));

      const result: any = await runtime.invoke(
        occUid,
        'causeEndOf',
        { stateUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      const rows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [occUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe('causedByBegin — state vantage (inverse)', () => {
    it('creates a 4671 fact with occurrence param on LH, state self on RH', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('PostTreatment'));
      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Surgery'));

      const result: any = await runtime.invoke(
        stateUid,
        'causedByBegin',
        { occurrenceUid: occUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      // Fact direction: occurrence on LH, state on RH (same as causeBeginOf)
      const rows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [occUid, IS_CAUSE_OF_BEGIN_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });

  describe('causedByEnd — state vantage (inverse)', () => {
    it('creates a 4672 fact with occurrence param on LH, state self on RH', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('Terminated'));
      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Shutdown'));

      const result: any = await runtime.invoke(
        stateUid,
        'causedByEnd',
        { occurrenceUid: occUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      // Fact direction: occurrence on LH, state on RH (same as causeEndOf)
      const rows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [occUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(rows).toHaveLength(1);
    }, 15000);
  });
});
