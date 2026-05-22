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

describe('addPart compound method — E2E (#735)', () => {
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
  const CLASSIFICATION_REL = 1225;
  const IS_PART_OF_REL = 1190;

  let collectionUid: number;
  let wholeKindUid: number;
  let partKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_addPart_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

      // Provision "whole" occurrence kind (specialization of 193671)
      const wholeKindName = uniqueName('TestWholeOccKind');
      wholeKindUid = uidService.reserveEntityUID(1)[0];
      const wholeKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [wholeKindFactUid, wholeKindUid, wholeKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${wholeKindUid}:facts`, String(wholeKindFactUid));
      createdFactUids.push(wholeKindFactUid);
      createdEntityUids.push(wholeKindUid);

      // Provision "part" occurrence kind (also specialization of 193671)
      const partKindName = uniqueName('TestPartOccKind');
      partKindUid = uidService.reserveEntityUID(1)[0];
      const partKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [partKindFactUid, partKindUid, partKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${partKindUid}:facts`, String(partKindFactUid));
      createdFactUids.push(partKindFactUid);
      createdEntityUids.push(partKindUid);

      // Populate lineage caches
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: Occurrence lineage not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(wholeKindUid, [
        wholeKindUid,
        ...occurrenceLineage,
      ]);
      await cacheService.addToEntityLineageCache(partKindUid, [
        partKindUid,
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

  it('addPart creates sub-occurrence + wires 1190 to whole', async () => {
    if (!servicesReady) return;

    const wholeUid = await createIndividual(wholeKindUid, 'occurrence', uniqueName('Case'));

    const result: any = await runtime.invoke(
      wholeUid,
      'addPart',
      { partKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(2);
    createdFactUids.push(...raw.createdFacts);

    const partUid = raw.returnMap?.part;
    expect(partUid).toBeDefined();
    expect(typeof partUid).toBe('number');
    createdEntityUids.push(partUid);

    // returnMap includes compositionFact
    expect(raw.returnMap?.compositionFact).toBeDefined();
    expect(typeof raw.returnMap?.compositionFact).toBe('number');

    // Verify classification fact: part → 1225 → partKindUid
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [partUid, CLASSIFICATION_REL, partKindUid],
    );
    expect(classRows).toHaveLength(1);

    // Verify composition fact: part → 1190 → whole
    const partRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [partUid, IS_PART_OF_REL, wholeUid],
    );
    expect(partRows).toHaveLength(1);
  });

  it('returned UID is the sub-occurrence, classified under the given kind', async () => {
    if (!servicesReady) return;

    const wholeUid = await createIndividual(wholeKindUid, 'occurrence', uniqueName('Discovery'));

    const result: any = await runtime.invoke(
      wholeUid,
      'addPart',
      { partKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    const partUid = raw.returnMap?.part;
    expect(partUid).toBeDefined();
    createdEntityUids.push(partUid);

    // The returned UID should have a 1225 classification under partKindUid
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [partUid, CLASSIFICATION_REL],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].rh_object_uid)).toBe(partKindUid);
  });
});
