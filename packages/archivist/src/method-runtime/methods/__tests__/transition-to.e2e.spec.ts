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

describe('transitionTo compound method — E2E (#734, #761)', () => {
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
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const CLASSIFICATION_REL = 1225;
  const IS_IN_STATE_REL = 5448;
  const IS_CHANGED_INTO_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const OCCURRED_DURING_REL = 4872;
  const TERMINATES_AT_REL = 1281;
  const BEGINS_AT_REL = 1384;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let toStateKindUid: number;
  let occurrenceKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_transitionTo_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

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

  const createPOWithState = async (): Promise<{ poUid: number; stateUid: number }> => {
    const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('PO'));
    const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('FromState'));

    const factUid = uidService.reserveFactUID(1)[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 5448, 'is in state', $4, $5, $6)`,
      [factUid, poUid, 'PO', stateUid, 'FromState', collectionUid],
    );
    await redis.sadd(`rlc:entity:${poUid}:facts`, String(factUid));
    await redis.sadd(`rlc:entity:${stateUid}:facts`, String(factUid));

    createdFactUids.push(factUid);
    return { poUid, stateUid };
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

      // Provision PO kind (specialization of 730044)
      const poKindName = uniqueName('TestPOKind');
      poKindUid = uidService.reserveEntityUID(1)[0];
      const poKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'physical object', $5)`,
        [poKindFactUid, poKindUid, poKindName, PHYSICAL_OBJECT_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${poKindUid}:facts`, String(poKindFactUid));
      createdFactUids.push(poKindFactUid);
      createdEntityUids.push(poKindUid);

      // Provision state kind (specialization of 790123)
      const stateKindName = uniqueName('TestFromStateKind');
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

      // Provision target state kind (different from source)
      const toStateKindName = uniqueName('TestToStateKind');
      toStateKindUid = uidService.reserveEntityUID(1)[0];
      const toStateKindFactUid = uidService.reserveFactUID(1)[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'state', $5)`,
        [toStateKindFactUid, toStateKindUid, toStateKindName, STATE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${toStateKindUid}:facts`, String(toStateKindFactUid));
      createdFactUids.push(toStateKindFactUid);
      createdEntityUids.push(toStateKindUid);

      // Provision occurrence kind (specialization of 193671)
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
      await cacheService.addToEntityLineageCache(stateKindUid, [
        stateKindUid,
        ...stateLineage,
      ]);
      await cacheService.addToEntityLineageCache(toStateKindUid, [
        toStateKindUid,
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

  it('transitionTo without atMs — delegates to changeInto, wires 1199/4672/4671', async () => {
    if (!servicesReady) return;

    const { poUid, stateUid: fromStateUid } = await createPOWithState();

    const result: any = await runtime.invoke(
      poUid,
      'transitionTo',
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);
    createdFactUids.push(...raw.createdFacts);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    expect(newStateUid).not.toBe(fromStateUid);
    expect(newStateUid).not.toBe(poUid);
    createdEntityUids.push(newStateUid);

    // returnMap includes viaOccurrence and fromState (propagated from changeInto)
    expect(raw.returnMap?.fromState).toBe(fromStateUid);
    expect(raw.returnMap?.viaOccurrence).toBeDefined();
    expect(typeof raw.returnMap?.viaOccurrence).toBe('number');

    // New state is classified under toStateKindUid
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newStateUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);

    // PO has 5448 fact pointing to newState
    const isInStateRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [poUid, IS_IN_STATE_REL, newStateUid],
    );
    expect(isInStateRows).toHaveLength(1);

    // 1199: fromState -> changed into -> newState
    const changedIntoRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [fromStateUid, IS_CHANGED_INTO_REL, newStateUid],
    );
    expect(changedIntoRows).toHaveLength(1);

    // Find the via-occurrence via 4672 fact
    const causeEndRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);

    // 4671: viaOcc -> cause of begin of -> newState
    const causeBeginRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [viaOccUid, IS_CAUSE_OF_BEGIN_OF_REL, newStateUid],
    );
    expect(causeBeginRows).toHaveLength(1);

    // Via-occurrence classified under the given kind
    const viaOccClassRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [viaOccUid, CLASSIFICATION_REL, occurrenceKindUid],
    );
    expect(viaOccClassRows).toHaveLength(1);
  });

  it('transitionTo with atMs + pre-established period closes fromState and opens newState', async () => {
    if (!servicesReady) return;

    const { poUid, stateUid: fromStateUid } = await createPOWithState();

    // Pre-establish an open period on fromState
    const beginResult: any = await runtime.invoke(
      fromStateUid,
      'setOccurrenceBegin',
      { atMs: 1000000000000 },
      [collectionUid],
    );
    const beginRaw = unwrap(beginResult);
    createdFactUids.push(...beginRaw.createdFacts);
    if (beginRaw.returnMap) {
      createdEntityUids.push(...Object.values(beginRaw.returnMap).flat().filter((v): v is number => typeof v === 'number'));
    }

    // Invoke transitionTo on the PO with atMs
    const result: any = await runtime.invoke(
      poUid,
      'transitionTo',
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid, atMs: 1000000060000 },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);
    createdFactUids.push(...raw.createdFacts);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    createdEntityUids.push(newStateUid);

    // Track via-occurrence
    const causeEndRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    expect(causeEndRows).toHaveLength(1);
    createdEntityUids.push(Number(causeEndRows[0].lh_object_uid));

    // fromState period should be closed (has 1281)
    const fromPeriodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [fromStateUid, OCCURRED_DURING_REL],
    );
    expect(fromPeriodRows.length).toBeGreaterThanOrEqual(1);
    const fromPeriodUid = Number(fromPeriodRows[0].rh_object_uid);
    createdEntityUids.push(fromPeriodUid);

    const endRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [fromPeriodUid, TERMINATES_AT_REL],
    );
    expect(endRows).toHaveLength(1);

    // newState period should be opened (has 1384)
    const newPeriodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [newStateUid, OCCURRED_DURING_REL],
    );
    expect(newPeriodRows.length).toBeGreaterThanOrEqual(1);
    const newPeriodUid = Number(newPeriodRows[0].rh_object_uid);
    createdEntityUids.push(newPeriodUid);

    const beginRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [newPeriodUid, BEGINS_AT_REL],
    );
    expect(beginRows).toHaveLength(1);
  });

  it('guard-skips when PO has no states (no 5448 fact)', async () => {
    if (!servicesReady) return;

    // Create a PO with no state wired via 5448
    const poUid = await createIndividual(
      poKindUid,
      'physical object',
      uniqueName('StatelessPO'),
    );

    const result: any = await runtime.invoke(
      poUid,
      'transitionTo',
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toHaveLength(0);
  });

  it('returned UID is the new state, not the PO or via-occurrence', async () => {
    if (!servicesReady) return;

    const { poUid, stateUid: fromStateUid } = await createPOWithState();

    const result: any = await runtime.invoke(
      poUid,
      'transitionTo',
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    const returnedUid = raw.returnMap?.toState;
    expect(returnedUid).not.toBe(poUid);
    expect(returnedUid).not.toBe(fromStateUid);
    createdEntityUids.push(returnedUid);

    // The via-occurrence is a different UID
    const causeEndRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, fromStateUid],
    );
    const viaOccUid = Number(causeEndRows[0].lh_object_uid);
    createdEntityUids.push(viaOccUid);
    expect(returnedUid).not.toBe(viaOccUid);

    // Returned UID should be classified under toStateKindUid
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [returnedUid, CLASSIFICATION_REL, toStateKindUid],
    );
    expect(classRows).toHaveLength(1);
  });

  it('selects terminal state when PO has chained states (state1 > 1199 > state2) (#761)', async () => {
    if (!servicesReady) return;

    // Create PO + state1 (via helper)
    const { poUid, stateUid: state1Uid } = await createPOWithState();

    // Create state2 and wire PO > 5448 > state2
    const state2Uid = await createIndividual(stateKindUid, 'state', uniqueName('State2'));
    const state2LinkFactUid = uidService.reserveFactUID(1)[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, 'PO', 5448, 'is in state', $3, 'State2', $4)`,
      [state2LinkFactUid, poUid, state2Uid, collectionUid],
    );
    await redis.sadd(`rlc:entity:${poUid}:facts`, String(state2LinkFactUid));
    await redis.sadd(`rlc:entity:${state2Uid}:facts`, String(state2LinkFactUid));
    createdFactUids.push(state2LinkFactUid);

    // Wire state1 > 1199 > state2 (state1 is predecessor, state2 is terminal)
    const chainFactUid = uidService.reserveFactUID(1)[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, 'State1', 1199, 'is changed into', $3, 'State2', $4)`,
      [chainFactUid, state1Uid, state2Uid, collectionUid],
    );
    await redis.sadd(`rlc:entity:${state1Uid}:facts`, String(chainFactUid));
    await redis.sadd(`rlc:entity:${state2Uid}:facts`, String(chainFactUid));
    createdFactUids.push(chainFactUid);

    // Invoke transitionTo — should pick state2 as active (terminal, no outgoing 1199)
    const result: any = await runtime.invoke(
      poUid,
      'transitionTo',
      { toStateKindUid, viaOccurrenceKindUid: occurrenceKindUid },
      [collectionUid],
    );
    const raw = unwrap(result);

    expect(raw.createdFacts.length).toBeGreaterThanOrEqual(6);
    createdFactUids.push(...raw.createdFacts);

    const newStateUid = raw.returnMap?.toState;
    expect(newStateUid).toBeDefined();
    createdEntityUids.push(newStateUid);

    // The 1199 fact should link FROM state2 (terminal) → newState, NOT from state1
    const changedIntoFromState2 = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [state2Uid, IS_CHANGED_INTO_REL, newStateUid],
    );
    expect(changedIntoFromState2).toHaveLength(1);

    // state1 should NOT have a new 1199 to newState
    const changedIntoFromState1 = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [state1Uid, IS_CHANGED_INTO_REL, newStateUid],
    );
    expect(changedIntoFromState1).toHaveLength(0);

    // Track via-occurrence for cleanup
    const causeEndRows = await queryFacts(
      'rel_type_uid = $1 AND rh_object_uid = $2',
      [IS_CAUSE_OF_END_OF_REL, state2Uid],
    );
    if (causeEndRows.length > 0) {
      createdEntityUids.push(Number(causeEndRows[0].lh_object_uid));
    }
  }, 20000);
});
