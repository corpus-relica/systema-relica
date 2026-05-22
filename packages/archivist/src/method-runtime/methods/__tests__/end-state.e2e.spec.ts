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

describe('endState compound method — E2E (#739)', () => {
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

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_endState_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      // Provision a synthetic state kind (specialization of 790123)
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

      // Provision a synthetic occurrence kind (specialization of 193671)
      const occKindName = uniqueName('TestOccKind');
      occurrenceKindUid = uidService.reserveEntityUID(1)[0];
      const occKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [occKindFactUid, occurrenceKindUid, occKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${occurrenceKindUid}:facts`, String(occKindFactUid));
      createdFactUids.push(occKindFactUid);
      createdEntityUids.push(occurrenceKindUid);

      // Populate lineage caches
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (stateLineage.length === 0 || occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: State or Occurrence lineage not in Redis cache.');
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

  it('endState without atMs creates via-occurrence + wires 4672', async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('ActiveState'));

    const result: any = await runtime.invoke(
      stateUid,
      'endState',
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);
    createdFactUids.push(...raw.createdFacts);

    // Return should include state and viaOccurrence
    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe('number');

    // Find the via-occurrence: look for 4672 fact with stateUid on RH
    const causalRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);

    // returnMap.viaOccurrence matches the DB-queried via-occurrence
    expect(raw.returnMap?.viaOccurrence).toBe(viaOccUid);

    // Verify via-occurrence is classified under the given kind
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(classRows).toHaveLength(1);
  });

  it('endState with atMs + pre-established open period closes the period', async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('TimedState'));

    // Pre-establish an open period via setOccurrenceBegin
    const beginResult: any = await runtime.invoke(
      stateUid,
      'setOccurrenceBegin',
      { atMs: 1000000000000 },
      [collectionUid],
    );
    const beginRaw = unwrap(beginResult);
    createdFactUids.push(...beginRaw.createdFacts);
    if (beginRaw.returnMap) {
      createdEntityUids.push(...Object.values(beginRaw.returnMap).flat().filter((v): v is number => typeof v === 'number'));
    }

    // Now end the state with atMs
    const result: any = await runtime.invoke(
      stateUid,
      'endState',
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000060000 },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);
    createdFactUids.push(...raw.createdFacts);

    // Verify 4672 fact exists
    const causalRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);

    // Verify the period was closed: find 4872 period, check it has 1281
    const periodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows.length).toBeGreaterThanOrEqual(1);
    const periodUid = Number(periodRows[0].rh_object_uid);
    createdEntityUids.push(periodUid);

    const endRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [periodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);
  });

  it('endState with atMs but no pre-established period guard-skips temporal anchoring', async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('NoPeriodState'));

    const result: any = await runtime.invoke(
      stateUid,
      'endState',
      { viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000120000 },
      [collectionUid],
    );
    const raw = unwrap(result);

    // Should still get at least 2 facts (create classification + 4672)
    // but setOccurrenceEnd guard-skips with 0 period facts
    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);
    createdFactUids.push(...raw.createdFacts);

    // 4672 fact should still exist
    const causalRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    expect(causalRows).toHaveLength(1);
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);

    // No period should exist on this state (no 4872 fact)
    const periodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [stateUid, OCCURRED_DURING_REL],
    );
    expect(periodRows).toHaveLength(0);
  });

  it('returned UID is the state, not the via-occurrence', async () => {
    if (!servicesReady) return;

    const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('ReturnCheck'));

    const result: any = await runtime.invoke(
      stateUid,
      'endState',
      { viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    const returnedUid = raw.returnMap?.state;
    expect(returnedUid).toBe(stateUid);

    // The via-occurrence is a different UID
    const causalRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, stateUid],
    );
    const viaOccUid = Number(causalRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);
    expect(viaOccUid).not.toBe(stateUid);
  });
});
