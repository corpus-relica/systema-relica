import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodAuthorService } from '../../method-author.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';

/**
 * getCurrentStates — envelope T1 gap (#849)
 *
 * Read-only instance method (2069-wired) on physical object root 730044.
 * A state is CURRENT iff the entity holds it via 5448 and no
 * `4672 cause of end of state` fact exists against it.
 *
 * Returns an array — 0/1/N current states are all legitimate
 * (concurrent states are valid Gellish).
 */
describe('getCurrentStates envelope method — E2E (#849)', () => {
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
  let authorService: MethodAuthorService;
  let uidService: UIDService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const IS_CAUSE_OF_END_OF_REL = 4672;

  const METHOD_NAME = 'getCurrentStates';

  // NOTE (#849 decision): current-ness ships on the 4672 criterion alone.
  // The secondary period-open refinement (state's 4872 period lacking a
  // 1281 terminator) is NOT expressible in a single GEL query — it needs
  // a NOT EXISTS over a JOIN (state -4872-> period -1281-> point), while
  // GEL negated atoms are single fact patterns whose placeholders must be
  // bound by positive atoms (#760/#762). All canonical end-of-state paths
  // (endState, changeInto, transitionState, exitState-with-occurrence)
  // write 4672, so 4672-absence is the authoritative open-occupancy test.
  const GET_CURRENT_STATES_DSL = [
    'let $selfRef = $entityUid.$entityName',
    'let $currentStates = query:',
    '  $selfRef > 5448 > ?1',
    '  !? > 4672 > ?1',
    'return $currentStates',
  ].join('\n');

  const GET_CURRENT_STATES_RETURNS = [
    {
      key: 'currentStates',
      description:
        'State entities currently occupied (open occupancies — 5448 targets with no 4672 cause-of-end fact). Array: 0/1/N.',
    },
  ];

  let collectionUid: number;
  let poKindUid: number;
  let stateKindAUid: number;
  let stateKindBUid: number;
  let occurrenceKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_getCurrentStates_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];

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

  /** Invoke a method via the runtime, tracking created facts for cleanup. */
  const invokeTracked = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const result: any = await runtime.invoke(entityUid, methodName, params, [
      collectionUid,
    ]);
    const raw = unwrap(result);
    if (Array.isArray(raw?.createdFacts)) {
      createdFactUids.push(...raw.createdFacts);
    }
    return raw;
  };

  /** enterState via the runtime; returns the created state entity UID. */
  const enterState = async (
    poUid: number,
    stateKindUid: number,
  ): Promise<number> => {
    const raw = await invokeTracked(poUid, 'enterState', { stateKindUid });
    const stateUid = raw.returnMap?.state;
    expect(typeof stateUid).toBe('number');
    createdEntityUids.push(stateUid);
    return stateUid;
  };

  /** getCurrentStates via the runtime; returns the raw invoke result. */
  const getCurrentStates = async (poUid: number): Promise<any> =>
    invokeTracked(poUid, METHOD_NAME, {});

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
      registry = new MethodRegistry(graphService);
      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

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

      // Define getCurrentStates on 730044 if not already present.
      // defineMethod does NOT dedupe — guard with a lookup first.
      // The definition is deliberately left in place afterwards (target state).
      const existing = await registry.lookup(PHYSICAL_OBJECT_UID, METHOD_NAME);
      if (!existing) {
        const defined = await authorService.defineMethod(
          METHOD_NAME,
          PHYSICAL_OBJECT_UID,
          [],
          GET_CURRENT_STATES_DSL,
          GET_CURRENT_STATES_RETURNS,
          'Returns the states this physical object currently occupies — 5448 targets with no 4672 cause-of-end fact. Read-only; returns an array (0/1/N current states).',
        );
        expect(defined.methodEntityUid).toBeGreaterThan(0);
      }

      // Provision PO kind (specialization of 730044)
      const poKindName = uniqueName('TestPOKind');
      poKindUid = (await uidService.reserveEntityUID(1))[0];
      const poKindFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'physical object', $5)`,
        [poKindFactUid, poKindUid, poKindName, PHYSICAL_OBJECT_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${poKindUid}:facts`, String(poKindFactUid));
      createdFactUids.push(poKindFactUid);
      createdEntityUids.push(poKindUid);

      // Provision two state kinds (specializations of 790123) — concurrent states
      const stateKindAName = uniqueName('TestStateKindA');
      stateKindAUid = (await uidService.reserveEntityUID(1))[0];
      const stateKindAFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'state', $5)`,
        [stateKindAFactUid, stateKindAUid, stateKindAName, STATE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${stateKindAUid}:facts`, String(stateKindAFactUid));
      createdFactUids.push(stateKindAFactUid);
      createdEntityUids.push(stateKindAUid);

      const stateKindBName = uniqueName('TestStateKindB');
      stateKindBUid = (await uidService.reserveEntityUID(1))[0];
      const stateKindBFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'state', $5)`,
        [stateKindBFactUid, stateKindBUid, stateKindBName, STATE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${stateKindBUid}:facts`, String(stateKindBFactUid));
      createdFactUids.push(stateKindBFactUid);
      createdEntityUids.push(stateKindBUid);

      // Provision occurrence kind (specialization of 193671) for end-causes
      const occKindName = uniqueName('TestOccKind');
      occurrenceKindUid = (await uidService.reserveEntityUID(1))[0];
      const occKindFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [occKindFactUid, occurrenceKindUid, occKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${occurrenceKindUid}:facts`, String(occKindFactUid));
      createdFactUids.push(occKindFactUid);
      createdEntityUids.push(occurrenceKindUid);

      // Populate lineage caches — method dispatch walks the supertype chain
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (poLineage.length === 0 || stateLineage.length === 0 || occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: PO, State, or Occurrence lineage not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(poKindUid, [
        poKindUid,
        ...poLineage,
      ]);
      await cacheService.addToEntityLineageCache(stateKindAUid, [
        stateKindAUid,
        ...stateLineage,
      ]);
      await cacheService.addToEntityLineageCache(stateKindBUid, [
        stateKindBUid,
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
  }, 20000);

  afterAll(async () => {
    // NOTE: the getCurrentStates method definition is intentionally NOT
    // removed — leaving it defined in the live DB is the target state (#849).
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
  }, 20000);

  it('is defined on 730044 and resolvable via registry.lookup', async () => {
    if (!servicesReady) return;

    const def = await registry.lookup(PHYSICAL_OBJECT_UID, METHOD_NAME);
    expect(def).toBeDefined();
    expect(def!.name).toBe(METHOD_NAME);
  });

  it('returns an empty array for a PO that never entered any state (0-current)', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('StatelessPO'),
    );

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(0);
  });

  it('returns both states when a PO holds two concurrent open states (N-current)', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('ConcurrentPO'),
    );

    const stateAUid = await enterState(poUid, stateKindAUid);
    const stateBUid = await enterState(poUid, stateKindBUid);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(2);
    expect(currents).toEqual(expect.arrayContaining([stateAUid, stateBUid]));
  }, 20000);

  it('is read-only — invocation creates no facts', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('ReadOnlyPO'),
    );
    await enterState(poUid, stateKindAUid);

    const raw = await getCurrentStates(poUid);

    expect(raw.createdFacts ?? []).toHaveLength(0);
  }, 20000);

  it('excludes a state ended via endState — exactly the other remains current (1-current)', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('EndOnePO'),
    );

    const stateAUid = await enterState(poUid, stateKindAUid);
    const stateBUid = await enterState(poUid, stateKindBUid);

    // End state A (writes viaOcc > 4672 > stateA)
    const endRaw = await invokeTracked(stateAUid, 'endState', {
      viaOccurrenceKindUid: occurrenceKindUid,
    });
    const viaOccUid = endRaw.returnMap?.viaOccurrence;
    if (typeof viaOccUid === 'number') createdEntityUids.push(viaOccUid);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(1);
    expect(currents[0]).toBe(stateBUid);
    expect(currents).not.toContain(stateAUid);
  }, 20000);

  it('excludes the from-state after transitionTo — only the new state is current', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('TransitionPO'),
    );

    const fromStateUid = await enterState(poUid, stateKindAUid);

    const transRaw = await invokeTracked(poUid, 'transitionTo', {
      toStateKindUid: stateKindBUid,
      viaOccurrenceKindUid: occurrenceKindUid,
    });
    const newStateUid = transRaw.returnMap?.toState;
    expect(typeof newStateUid).toBe('number');
    createdEntityUids.push(newStateUid);
    const viaOccUid = transRaw.returnMap?.viaOccurrence;
    if (typeof viaOccUid === 'number') createdEntityUids.push(viaOccUid);

    // Sanity: the 4672 end-cause fact exists against the from-state
    const causeEndRows = await pgPool.query(
      `SELECT 1 FROM facts WHERE rel_type_uid = $1 AND rh_object_uid = $2`,
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows.rows.length).toBeGreaterThanOrEqual(1);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(1);
    expect(currents[0]).toBe(newStateUid);
    expect(currents).not.toContain(fromStateUid);
  }, 20000);

  it('returns an empty array after the sole state is ended (0-current after lifecycle)', async () => {
    if (!servicesReady) return;

    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('AllEndedPO'),
    );

    const stateUid = await enterState(poUid, stateKindAUid);

    const endRaw = await invokeTracked(stateUid, 'endState', {
      viaOccurrenceKindUid: occurrenceKindUid,
    });
    const viaOccUid = endRaw.returnMap?.viaOccurrence;
    if (typeof viaOccUid === 'number') createdEntityUids.push(viaOccUid);

    const raw = await getCurrentStates(poUid);
    const currents = raw.returnMap?.currentStates;

    expect(Array.isArray(currents)).toBe(true);
    expect(currents).toHaveLength(0);
  }, 20000);
});
