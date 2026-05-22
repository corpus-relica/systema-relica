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

describe('Compound method composability — E2E (#770)', () => {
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

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;
  const CLASSIFICATION_REL = 1225;
  const IS_PART_OF_REL = 1190;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_compose_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const createKind = async (
    parentKindUid: number,
    parentKindName: string,
    name: string,
  ): Promise<number> => {
    const kindUid = uidService.reserveEntityUID(1)[0];
    const factUid = uidService.reserveFactUID(1)[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, $5, $6)`,
      [factUid, kindUid, name, parentKindUid, parentKindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${kindUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(kindUid);
    return kindUid;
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

      // Create kind hierarchy
      poKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('TestPOKind'));
      stateKindUid = await createKind(STATE_UID, 'state', uniqueName('TestStateKind'));
      occKindUid = await createKind(OCCURRENCE_UID, 'occurrence', uniqueName('TestOccKind'));

      // Populate lineage caches
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occLineage = await cacheService.lineageOf(OCCURRENCE_UID);

      if (poLineage.length === 0 || stateLineage.length === 0 || occLineage.length === 0) {
        console.warn('Skipping E2E: lineage caches not populated.');
        return;
      }

      await cacheService.addToEntityLineageCache(poKindUid, [poKindUid, ...poLineage]);
      await cacheService.addToEntityLineageCache(stateKindUid, [stateKindUid, ...stateLineage]);
      await cacheService.addToEntityLineageCache(occKindUid, [occKindUid, ...occLineage]);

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

  it('addPart with existing partUid skips creation — wires the provided UID', async () => {
    if (!servicesReady) return;

    const wholeUid = await createIndividual(occKindUid, 'occurrence', uniqueName('Whole'));
    const existingPartUid = await createIndividual(occKindUid, 'occurrence', uniqueName('ExistingPart'));

    const result: any = await runtime.invoke(
      wholeUid,
      'addPart',
      { partKindUid: occKindUid, partUid: existingPartUid },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    expect(raw.returnMap?.part).toBe(existingPartUid);

    const partFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [existingPartUid, IS_PART_OF_REL, wholeUid],
    );
    expect(partFacts).toHaveLength(1);

    // Only 1 fact created: the 1190 composition fact (no 1225 classification)
    expect(raw.createdFacts).toHaveLength(1);
  });

  it('transitionTo with viaOccurrenceUid uses existing occurrence for causal wiring', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Machine'));
    const existingOccUid = await createIndividual(occKindUid, 'occurrence', uniqueName('ExistingOcc'));

    // Put PO in initial state via enterState
    const enterResult: any = await runtime.invoke(
      poUid,
      'enterState',
      { stateKindUid },
      [collectionUid],
    );
    const enterRaw = unwrap(enterResult);
    createdFactUids.push(...enterRaw.createdFacts);
    const initialStateUid = enterRaw.returnMap?.state;
    expect(initialStateUid).toBeDefined();
    createdEntityUids.push(initialStateUid);

    // Now transition, reusing the existing occurrence
    const transResult: any = await runtime.invoke(
      poUid,
      'transitionTo',
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: existingOccUid,
      },
      [collectionUid],
    );
    const transRaw = unwrap(transResult);
    createdFactUids.push(...transRaw.createdFacts);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    createdEntityUids.push(newStateUid);

    // transitionTo returns viaOccurrence and fromState via destructured capture
    expect(transRaw.returnMap?.viaOccurrence).toBe(existingOccUid);
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // The existing occurrence should be in the causal facts — no new occurrence created
    const causeEndFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [existingOccUid, IS_CAUSE_OF_END_OF_REL, initialStateUid],
    );
    expect(causeEndFacts).toHaveLength(1);

    const causeBeginFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [existingOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginFacts).toHaveLength(1);

    // Verify no second occurrence was classified (only the pre-existing one)
    const occClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [existingOccUid, CLASSIFICATION_REL],
    );
    expect(occClassFacts).toHaveLength(1); // only the seed classification
  });

  it('compose: addPart → extract UID → transitionTo with viaOccurrenceUid', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Robot'));
    const wholeOccUid = await createIndividual(occKindUid, 'occurrence', uniqueName('Assembly'));

    // Put PO in a state
    const enterResult: any = await runtime.invoke(
      poUid,
      'enterState',
      { stateKindUid },
      [collectionUid],
    );
    const enterRaw = unwrap(enterResult);
    createdFactUids.push(...enterRaw.createdFacts);
    const initialStateUid = enterRaw.returnMap?.state;
    createdEntityUids.push(initialStateUid);

    // Step 1: addPart — creates a sub-occurrence
    const addPartResult: any = await runtime.invoke(
      wholeOccUid,
      'addPart',
      { partKindUid: occKindUid },
      [collectionUid],
    );
    const addPartRaw = unwrap(addPartResult);
    createdFactUids.push(...addPartRaw.createdFacts);
    const partUid = addPartRaw.returnMap?.part;
    expect(partUid).toBeDefined();
    expect(typeof partUid).toBe('number');
    createdEntityUids.push(partUid);

    // addPart also returns compositionFact
    expect(addPartRaw.returnMap?.compositionFact).toBeDefined();
    expect(typeof addPartRaw.returnMap?.compositionFact).toBe('number');

    // Step 2: transitionTo — reuse the part occurrence as viaOccurrenceUid
    const transResult: any = await runtime.invoke(
      poUid,
      'transitionTo',
      {
        toStateKindUid: stateKindUid,
        viaOccurrenceKindUid: occKindUid,
        viaOccurrenceUid: partUid,
      },
      [collectionUid],
    );
    const transRaw = unwrap(transResult);
    createdFactUids.push(...transRaw.createdFacts);
    const newStateUid = transRaw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    createdEntityUids.push(newStateUid);

    // transitionTo returns viaOccurrence (same as the partUid we passed)
    expect(transRaw.returnMap?.viaOccurrence).toBe(partUid);
    // transitionTo returns fromState (the initial state)
    expect(transRaw.returnMap?.fromState).toBe(initialStateUid);

    // Verify the SAME occurrence UID from addPart is in the causal wiring
    const causeEndFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [partUid, IS_CAUSE_OF_END_OF_REL],
    );
    expect(causeEndFacts).toHaveLength(1);
    expect(Number(causeEndFacts[0].rh_object_uid)).toBe(initialStateUid);

    const causeBeginFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [partUid, IS_CAUSE_OF_BEGIN_OF_REL],
    );
    expect(causeBeginFacts).toHaveLength(1);
    expect(Number(causeBeginFacts[0].rh_object_uid)).toBe(newStateUid);

    // Verify part is also wired as part-of-whole
    const partFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [partUid, IS_PART_OF_REL, wholeOccUid],
    );
    expect(partFacts).toHaveLength(1);
  });
});
