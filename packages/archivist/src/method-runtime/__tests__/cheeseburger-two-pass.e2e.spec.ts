import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../method-registry';
import { MethodRuntimeService } from '../method-runtime.service';
import { MethodInterpreterService } from '../dsl/method-interpreter.service';
import { MethodAuthorService } from '../method-author.service';
import { QueryService } from '../../query/query.service';
import { GellishToSQLConverter } from '../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../query/query-result-processor.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { ConceptService } from '../../concept/concept.service';
import { TypeDetectorService } from '../resolution/type-detector';
import { ResolvedResult } from '../resolution/resolution.types';

describe('Cheeseburger two-pass — E2E (#784)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;

  let collectionUid: number;

  // --- Pass 1: Ontology kinds ---
  let burgerPattyKindUid: number;
  let cheeseKindUid: number;
  let bunKindUid: number;
  let cheeseburgerKindUid: number;
  let chefKindUid: number;

  let cookingStateKindUid: number;
  let assembledStateKindUid: number;
  let servedStateKindUid: number;

  let cookingOccKindUid: number;
  let servingOccKindUid: number;
  let eatingOccKindUid: number;

  // --- Pass 2: Individuals ---
  let pattyUid: number;
  let cheeseUid: number;
  let bunUid: number;
  let cheeseburgerUid: number;
  let chefUid: number;

  // --- Tracking ---
  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];
  const createdMethodUids: number[] = [];

  const suffix = `cb_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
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
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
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

      const conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      const typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      const interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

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

      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

      // ========================================
      // PASS 1: Create Cheeseburger World ontology
      // ========================================

      // Physical object kinds
      burgerPattyKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('BurgerPatty'));
      cheeseKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('Cheese'));
      bunKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('Bun'));
      cheeseburgerKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('Cheeseburger'));
      chefKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('Chef'));

      // State kinds
      cookingStateKindUid = await createKind(STATE_UID, 'state', uniqueName('CookingState'));
      assembledStateKindUid = await createKind(STATE_UID, 'state', uniqueName('AssembledState'));
      servedStateKindUid = await createKind(STATE_UID, 'state', uniqueName('ServedState'));

      // Occurrence kinds
      cookingOccKindUid = await createKind(OCCURRENCE_UID, 'occurrence', uniqueName('CookingOcc'));
      servingOccKindUid = await createKind(OCCURRENCE_UID, 'occurrence', uniqueName('ServingOcc'));
      eatingOccKindUid = await createKind(OCCURRENCE_UID, 'occurrence', uniqueName('EatingOcc'));

      // Populate lineage caches
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occLineage = await cacheService.lineageOf(OCCURRENCE_UID);

      if (poLineage.length === 0 || stateLineage.length === 0 || occLineage.length === 0) {
        console.warn('Skipping E2E: lineage caches not populated.');
        return;
      }

      for (const uid of [burgerPattyKindUid, cheeseKindUid, bunKindUid, cheeseburgerKindUid, chefKindUid]) {
        await cacheService.addToEntityLineageCache(uid, [uid, ...poLineage]);
      }
      for (const uid of [cookingStateKindUid, assembledStateKindUid, servedStateKindUid]) {
        await cacheService.addToEntityLineageCache(uid, [uid, ...stateLineage]);
      }
      for (const uid of [cookingOccKindUid, servingOccKindUid, eatingOccKindUid]) {
        await cacheService.addToEntityLineageCache(uid, [uid, ...occLineage]);
      }

      // Define domain methods
      const cookResult = await authorService.defineMethod(
        'cook',
        burgerPattyKindUid,
        [
          { name: 'chefUid', type: 'uid', required: true },
          { name: 'cookingOccKindUid', type: 'uid', required: true },
          { name: 'cookingStateKindUid', type: 'uid', required: true },
          { name: 'atMs', type: 'number', required: true },
        ],
        [
          'let $entityRef = $entityUid.$entityName',
          'let { occurrence: $cookOcc } = invoke: subjectTo($entityRef, occurrenceKindUid=$cookingOccKindUid)',
          'invoke: addParticipant($cookOcc, participantUid=$chefUid)',
          'invoke: enterState($entityRef, stateKindUid=$cookingStateKindUid)',
          'invoke: anchorBegin($cookOcc, atMs=$atMs)',
          'return:',
          '  cookOcc: $cookOcc',
        ].join('\n'),
      );
      createdMethodUids.push(cookResult.methodEntityUid);

      const assembleResult = await authorService.defineMethod(
        'assembleBurger',
        cheeseburgerKindUid,
        [
          { name: 'pattyUid', type: 'uid', required: true },
          { name: 'cheeseUid', type: 'uid', required: true },
          { name: 'bunUid', type: 'uid', required: true },
          { name: 'assembledStateKindUid', type: 'uid', required: true },
        ],
        [
          'let $entityRef = $entityUid.$entityName',
          'let $pattyRef = $pattyUid.$pattyName',
          'let $cheeseRef = $cheeseUid.$cheeseName',
          'let $bunRef = $bunUid.$bunName',
          'invoke: makePartOf($pattyRef, wholeUid=$entityUid)',
          'invoke: makePartOf($cheeseRef, wholeUid=$entityUid)',
          'invoke: makePartOf($bunRef, wholeUid=$entityUid)',
          'invoke: enterState($entityRef, stateKindUid=$assembledStateKindUid)',
        ].join('\n'),
      );
      createdMethodUids.push(assembleResult.methodEntityUid);

      const serveResult = await authorService.defineMethod(
        'serve',
        cheeseburgerKindUid,
        [
          { name: 'chefUid', type: 'uid', required: true },
          { name: 'servingOccKindUid', type: 'uid', required: true },
          { name: 'servedStateKindUid', type: 'uid', required: true },
        ],
        [
          'let $entityRef = $entityUid.$entityName',
          'let { viaOccurrence: $servOcc } = invoke: transitionTo($entityRef, toStateKindUid=$servedStateKindUid, viaOccurrenceKindUid=$servingOccKindUid)',
          'invoke: addParticipant($servOcc, participantUid=$chefUid)',
          'return:',
          '  servOcc: $servOcc',
        ].join('\n'),
      );
      createdMethodUids.push(serveResult.methodEntityUid);

      const eatResult = await authorService.defineMethod(
        'eat',
        cheeseburgerKindUid,
        [
          { name: 'dinerUid', type: 'uid', required: true },
          { name: 'eatingOccKindUid', type: 'uid', required: true },
        ],
        [
          'let $entityRef = $entityUid.$entityName',
          'let $terminalStates = query:',
          '  $entityRef > 5448 > ?1',
          '  !?1 > 1199 > ?',
          'let $activeState = first($terminalStates)',
          'guard: $activeState exists',
          'let { viaOccurrence: $eatOcc } = invoke: endState($activeState, viaOccurrenceKindUid=$eatingOccKindUid)',
          'invoke: addParticipant($eatOcc, participantUid=$dinerUid)',
          'return:',
          '  eatOcc: $eatOcc',
        ].join('\n'),
      );
      createdMethodUids.push(eatResult.methodEntityUid);

      // ========================================
      // PASS 2 setup: Create individuals
      // ========================================
      pattyUid = await createIndividual(burgerPattyKindUid, uniqueName('BurgerPatty'), uniqueName('ThePatty'));
      cheeseUid = await createIndividual(cheeseKindUid, uniqueName('Cheese'), uniqueName('TheCheese'));
      bunUid = await createIndividual(bunKindUid, uniqueName('Bun'), uniqueName('TheBun'));
      cheeseburgerUid = await createIndividual(cheeseburgerKindUid, uniqueName('Cheeseburger'), uniqueName('TheCheeseburger'));
      chefUid = await createIndividual(chefKindUid, uniqueName('Chef'), uniqueName('Gordon'));

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    if (servicesReady) {
      for (const uid of createdMethodUids) {
        try {
          await authorService.removeDefinition(uid);
        } catch { /* cleanup best-effort */ }
      }
    }
    if (pgPool) {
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
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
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
  }, 30000);

  // ================================================================
  // PASS 2: Scenario — domain methods only, no primitives or rel UIDs
  // Tests run sequentially; shared entity state is intentional.
  // ================================================================

  it('cook: patty enters cooking state with chef involvement and temporal anchor', async () => {
    if (!servicesReady) return;

    const atMs = 1000000000000;

    const result: any = await runtime.invoke(
      pattyUid,
      'cook',
      {
        chefUid,
        cookingOccKindUid,
        cookingStateKindUid,
        atMs,
      },
      [collectionUid],
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);
    createdFactUids.push(...raw.createdFacts);

    const cookOccUid = raw.returnMap?.cookOcc;
    expect(cookOccUid).toBeDefined();
    createdEntityUids.push(cookOccUid);

    // Temporal: cooking occurrence is classified under cookingOccKindUid
    const occClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [cookOccUid, cookingOccKindUid],
    );
    expect(occClassFacts.length).toBe(1);

    // Relational: patty is subject of cooking occurrence (5644)
    const subjectFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5644 AND rh_object_uid = $2',
      [cookOccUid, pattyUid],
    );
    expect(subjectFacts.length).toBe(1);

    // Relational: chef is participant in cooking occurrence (5644)
    const chefFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5644 AND rh_object_uid = $2',
      [cookOccUid, chefUid],
    );
    expect(chefFacts.length).toBe(1);

    // State: patty is in cooking state (5448)
    const stateFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5448',
      [pattyUid],
    );
    expect(stateFacts.length).toBeGreaterThanOrEqual(1);
    const stateUid = Number(stateFacts[0].rh_object_uid);
    createdEntityUids.push(stateUid);

    // State is classified under cookingStateKindUid
    const stateClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [stateUid, cookingStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);
  }, 30000);

  it('assembleBurger: wires parts and enters assembled state', async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      'assembleBurger',
      {
        pattyUid,
        cheeseUid,
        bunUid,
        assembledStateKindUid,
      },
      [collectionUid],
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);
    createdFactUids.push(...raw.createdFacts);

    // Spatial: 3 part-of facts (1190) — each ingredient is part of cheeseburger
    const partFacts = await queryFacts(
      'rel_type_uid = 1190 AND rh_object_uid = $1',
      [cheeseburgerUid],
    );
    expect(partFacts.length).toBe(3);

    const partUids = partFacts.map((f: any) => Number(f.lh_object_uid)).sort();
    const expectedParts = [pattyUid, cheeseUid, bunUid].sort();
    expect(partUids).toEqual(expectedParts);

    // State: cheeseburger is in assembled state
    const stateFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5448',
      [cheeseburgerUid],
    );
    expect(stateFacts.length).toBeGreaterThanOrEqual(1);
    const stateUid = Number(stateFacts[0].rh_object_uid);
    createdEntityUids.push(stateUid);

    const stateClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [stateUid, assembledStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);
  }, 30000);

  it('serve: transitions cheeseburger from assembled to served with chef involvement', async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      'serve',
      {
        chefUid,
        servingOccKindUid,
        servedStateKindUid,
      },
      [collectionUid],
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);
    createdFactUids.push(...raw.createdFacts);

    const servOccUid = raw.returnMap?.servOcc;
    expect(servOccUid).toBeDefined();
    createdEntityUids.push(servOccUid);

    // Causal: serving occurrence causes end of assembled state (4672)
    const causeEndFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4672',
      [servOccUid],
    );
    expect(causeEndFacts.length).toBe(1);
    const assembledStateUid = Number(causeEndFacts[0].rh_object_uid);

    // Causal: serving occurrence causes begin of served state (4671)
    const causeBeginFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4671',
      [servOccUid],
    );
    expect(causeBeginFacts.length).toBe(1);
    const servedStateUid = Number(causeBeginFacts[0].rh_object_uid);
    createdEntityUids.push(servedStateUid);

    // State succession: assembled > 1199 > served
    const successionFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1199 AND rh_object_uid = $2',
      [assembledStateUid, servedStateUid],
    );
    expect(successionFacts.length).toBe(1);

    // Served state is classified under servedStateKindUid
    const stateClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [servedStateUid, servedStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);

    // Relational: chef is participant in serving occurrence
    const chefFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5644 AND rh_object_uid = $2',
      [servOccUid, chefUid],
    );
    expect(chefFacts.length).toBe(1);
  }, 30000);

  it('eat: ends served state via eating occurrence with diner involvement', async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      'eat',
      {
        dinerUid: chefUid,
        eatingOccKindUid,
      },
      [collectionUid],
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);
    createdFactUids.push(...raw.createdFacts);

    const eatOccUid = raw.returnMap?.eatOcc;
    expect(eatOccUid).toBeDefined();
    createdEntityUids.push(eatOccUid);

    // Causal: eating occurrence causes end of served state (4672)
    const causeEndFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4672',
      [eatOccUid],
    );
    expect(causeEndFacts.length).toBe(1);

    // The ended state should be the served state (classified under servedStateKindUid)
    const endedStateUid = Number(causeEndFacts[0].rh_object_uid);
    const stateClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [endedStateUid, servedStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);

    // Relational: diner (chef reused) is participant in eating occurrence
    const dinerFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 5644 AND rh_object_uid = $2',
      [eatOccUid, chefUid],
    );
    expect(dinerFacts.length).toBe(1);

    // No successor state — cheeseburger lifecycle ends
    const servedStateFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1199',
      [endedStateUid],
    );
    expect(servedStateFacts.length).toBe(0);
  }, 30000);
});
