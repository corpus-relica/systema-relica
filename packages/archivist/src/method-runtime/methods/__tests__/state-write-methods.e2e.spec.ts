import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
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
 * End-to-end tests for state write methods (#692):
 *   - enterState, enterStateAt (on Physical Object)
 *   - transitionState, exitState (on State)
 *   - setOccurrenceBegin, setOccurrenceEnd (helpers registered on both kinds)
 *
 * Verifies:
 *   1. Basic write paths for each method (fact counts and relUids)
 *   2. Fact direction for 5448: PO (lh, adopter) > 5448 > state (rh, adopted)
 *   3. DSL v2d `if:` block-scoped conditionals produce correct fact counts for
 *      each combination of optional params in exitState
 *   4. Full state-lifecycle integration: PO enters → transitions → another
 *      state linked to same PO, with the transition bundle (1199/4672/4671)
 *      wired atomically
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('State write methods — E2E (#692)', () => {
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
  const IS_IN_STATE_REL = 5448;
  const IS_CHANGED_INTO_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const IS_CAUSE_OF_BEGIN_OF_REL = 4671;
  const BEGINS_AT_REL = 1384;
  const TERMINATES_AT_REL = 1281;
  const OCCURRED_DURING_PERIOD_REL = 4872;

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_state_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  /** Seed a synthetic individual entity classified under a given kind. */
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

      // Provision a synthetic physical-object kind specialization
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

      // Provision a synthetic state kind specialization
      const stateKindName = uniqueName('TestStateKind');
      stateKindUid = (await uidService.reserveEntityUID(1))[0];
      const stateKindFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'state', $5)`,
        [stateKindFactUid, stateKindUid, stateKindName, STATE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${stateKindUid}:facts`, String(stateKindFactUid));
      createdFactUids.push(stateKindFactUid);
      createdEntityUids.push(stateKindUid);

      // Provision a synthetic occurrence kind specialization
      const occurrenceKindName = uniqueName('TestOccurrenceKind');
      occurrenceKindUid = (await uidService.reserveEntityUID(1))[0];
      const occurrenceKindFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [occurrenceKindFactUid, occurrenceKindUid, occurrenceKindName, OCCURRENCE_UID, collectionUid],
      );
      await redis.sadd(`rlc:entity:${occurrenceKindUid}:facts`, String(occurrenceKindFactUid));
      createdFactUids.push(occurrenceKindFactUid);
      createdEntityUids.push(occurrenceKindUid);

      // Populate lineage caches so dispatch walks reach the right registrations
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (poLineage.length === 0 || stateLineage.length === 0 || occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: lineage not in Redis cache for one or more roots.');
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

  describe('enterState (no time)', () => {
    it('creates a state entity + classification + 5448 fact (PO lh, state rh) — 2 facts total', async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Pump'));

      const result: any = await runtime.invoke(
        poUid,
        'enterState',
        { stateKindUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(2);
      expect(raw.returnMap).toBeDefined();
      const stateUid = Number(raw.returnMap.state);
      createdEntityUids.push(stateUid);
      createdFactUids.push(...raw.createdFacts);

      // Classification fact under stateKindUid
      const classRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [stateUid],
      );
      expect(classRows).toHaveLength(1);
      expect(Number(classRows[0].rh_object_uid)).toBe(stateKindUid);

      // #975: state name carries the classifying kind (not generic "- state")
      const poName = (await pgPool.query(
        `SELECT lh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225 LIMIT 1`,
        [poUid],
      )).rows[0].lh_object_name;
      const skName = (await pgPool.query(
        `SELECT lh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146 LIMIT 1`,
        [stateKindUid],
      )).rows[0].lh_object_name;
      expect(classRows[0].lh_object_name).toBe(`${poName} - ${skName}`);

      // 5448 fact: PO lh, state rh
      const isInStateRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [poUid, IS_IN_STATE_REL, stateUid],
      );
      expect(isInStateRows).toHaveLength(1);
    }, 15000);
  });

  describe('enterStateAt (with begin time)', () => {
    it('creates state + 5448 + full begin-period chain — 8 facts total', async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Reactor'));
      const beginMs = Date.now();

      const result: any = await runtime.invoke(
        poUid,
        'enterStateAt',
        { stateKindUid, beginAtMs: beginMs },
        [collectionUid],
      );
      const raw = unwrap(result);

      // Nested invoke chain: enterState (2 facts) + setOccurrenceBegin (6 facts) = 8
      expect(raw.createdFacts).toHaveLength(8);
      const stateUid = Number(raw.returnMap.state);
      createdEntityUids.push(stateUid);
      createdFactUids.push(...raw.createdFacts);

      // 5448 fact exists
      const isInStateRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [poUid, IS_IN_STATE_REL, stateUid],
      );
      expect(isInStateRows).toHaveLength(1);

      // State has 4872 fact pointing at a period
      const duringRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Period has 1384 (begins at) but no 1281 (single-endpoint)
      const beginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, BEGINS_AT_REL],
      );
      expect(beginRows).toHaveLength(1);
      const endRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, TERMINATES_AT_REL],
      );
      expect(endRows).toHaveLength(0);
    }, 15000);
  });

  describe('setOccurrenceBegin → setOccurrenceEnd sequence (#728)', () => {
    it('opens then closes one period — no duplicate periods created', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-seq'));
      const t0 = Date.now() - 10_000;
      const t1 = Date.now();

      // Step 1: open a period via setOccurrenceBegin
      const beginRes: any = await runtime.invoke(
        stateUid,
        'setOccurrenceBegin',
        { atMs: t0 },
        [collectionUid],
      );
      const beginRaw = unwrap(beginRes);

      // openPeriod (5 facts) + 4872 (1 fact) = 6
      expect(beginRaw.createdFacts).toHaveLength(6);
      createdFactUids.push(...beginRaw.createdFacts);

      // State has 1 period with 1384 but no 1281 yet
      const midPeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(midPeriodRows).toHaveLength(1);
      const periodUid = Number(midPeriodRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      const midBeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, BEGINS_AT_REL],
      );
      expect(midBeginRows).toHaveLength(1);
      const midEndRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, TERMINATES_AT_REL],
      );
      expect(midEndRows).toHaveLength(0);

      // Step 2: close the period via setOccurrenceEnd
      const endRes: any = await runtime.invoke(
        stateUid,
        'setOccurrenceEnd',
        { atMs: t1 },
        [collectionUid],
      );
      const endRaw = unwrap(endRes);

      // closePeriod: findOrCreatePoint (3 facts, new end point) + 1281 (1) = 4
      expect(endRaw.createdFacts).toHaveLength(4);
      createdFactUids.push(...endRaw.createdFacts);

      // Still exactly 1 period — no duplicate created
      const finalPeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(finalPeriodRows).toHaveLength(1);
      expect(Number(finalPeriodRows[0].rh_object_uid)).toBe(periodUid);

      // Period now has both 1384 and 1281
      const finalBeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, BEGINS_AT_REL],
      );
      expect(finalBeginRows).toHaveLength(1);
      const finalEndRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, TERMINATES_AT_REL],
      );
      expect(finalEndRows).toHaveLength(1);
    }, 15000);
  });

  describe('setOccurrenceEnd guard-skip — no prior period (#728)', () => {
    it('returns 0 facts when entity has no open period', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-noPeriod'));

      const result: any = await runtime.invoke(
        stateUid,
        'setOccurrenceEnd',
        { atMs: Date.now() },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(0);

      // No period, begin, or end facts exist
      const periodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid IN ($2, $3, $4)',
        [stateUid, OCCURRED_DURING_PERIOD_REL, BEGINS_AT_REL, TERMINATES_AT_REL],
      );
      expect(periodRows).toHaveLength(0);
    }, 15000);
  });

  describe('Point interning — same timestamp yields same point entity (#728)', () => {
    it('two setOccurrenceBegin calls at the same instant share one point UID', async () => {
      if (!servicesReady) return;

      const stateA = await createIndividual(stateKindUid, 'state', uniqueName('S-internA'));
      const stateB = await createIndividual(stateKindUid, 'state', uniqueName('S-internB'));
      const sharedMs = Date.now();

      // First call — point is new (6 facts)
      const resA: any = await runtime.invoke(
        stateA,
        'setOccurrenceBegin',
        { atMs: sharedMs },
        [collectionUid],
      );
      const rawA = unwrap(resA);
      expect(rawA.createdFacts).toHaveLength(6);
      createdFactUids.push(...rawA.createdFacts);

      // Second call — point already interned (3 facts: create period + 1384 + 4872)
      const resB: any = await runtime.invoke(
        stateB,
        'setOccurrenceBegin',
        { atMs: sharedMs },
        [collectionUid],
      );
      const rawB = unwrap(resB);
      expect(rawB.createdFacts).toHaveLength(3);
      createdFactUids.push(...rawB.createdFacts);

      // Extract begin point UIDs from each state's period
      const periodRowsA = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateA, OCCURRED_DURING_PERIOD_REL],
      );
      const periodUidA = Number(periodRowsA[0].rh_object_uid);
      createdEntityUids.push(periodUidA);

      const periodRowsB = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateB, OCCURRED_DURING_PERIOD_REL],
      );
      const periodUidB = Number(periodRowsB[0].rh_object_uid);
      createdEntityUids.push(periodUidB);

      // Periods are different entities
      expect(periodUidA).not.toBe(periodUidB);

      // But their begin points are the SAME interned entity
      const beginA = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUidA, BEGINS_AT_REL],
      );
      const beginB = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUidB, BEGINS_AT_REL],
      );
      const pointUidA = Number(beginA[0].rh_object_uid);
      const pointUidB = Number(beginB[0].rh_object_uid);
      createdEntityUids.push(pointUidA);

      expect(pointUidA).toBe(pointUidB);
    }, 15000);
  });

  describe('transitionState (no atMs)', () => {
    it('wires 3 structural facts (1199, 4672, 4671) without any period chain', async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Valve'));
      const fromStateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-open'));
      const toStateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-closed'));
      const viaOccurrenceUid = await createIndividual(
        occurrenceKindUid,
        'occurrence',
        uniqueName('CloseEvent'),
      );
      // Link the PO to fromState so the transition has context
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, 'po', 5448, 'is in state', $3, 'state', $4)`,
        [(await uidService.reserveFactUID(1))[0], poUid, fromStateUid, collectionUid],
      );

      const result: any = await runtime.invoke(
        fromStateUid,
        'transitionState',
        { toStateUid, viaOccurrenceUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(3);
      createdFactUids.push(...raw.createdFacts);

      // 1199: fromState → toState
      const changedIntoRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [fromStateUid, IS_CHANGED_INTO_REL, toStateUid],
      );
      expect(changedIntoRows).toHaveLength(1);

      // 4672: via → fromState (cause of end)
      const causeOfEndRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_END_OF_REL, fromStateUid],
      );
      expect(causeOfEndRows).toHaveLength(1);

      // 4671: via → toState (cause of begin)
      const causeOfBeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_BEGIN_OF_REL, toStateUid],
      );
      expect(causeOfBeginRows).toHaveLength(1);

      // NO 4872 period facts on either state
      const fromStatePeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [fromStateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(fromStatePeriodRows).toHaveLength(0);
      const toStatePeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [toStateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(toStatePeriodRows).toHaveLength(0);
    }, 15000);
  });

  describe('transitionState (with atMs) — fromState has no prior period (#727)', () => {
    it('wires 3 structural + 0 (setOccurrenceEnd guard-skips) + 6 (setOccurrenceBegin) = 9 facts', async () => {
      if (!servicesReady) return;

      const fromStateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-idle'));
      const toStateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-running'));
      const viaOccurrenceUid = await createIndividual(
        occurrenceKindUid,
        'occurrence',
        uniqueName('StartEvent'),
      );
      const transitionMs = Date.now();

      const result: any = await runtime.invoke(
        fromStateUid,
        'transitionState',
        { toStateUid, viaOccurrenceUid, atMs: transitionMs },
        [collectionUid],
      );
      const raw = unwrap(result);

      // 3 structural + 0 (setOccurrenceEnd guard-skips: no open period) + 6 (setOccurrenceBegin) = 9
      expect(raw.createdFacts).toHaveLength(9);
      createdFactUids.push(...raw.createdFacts);

      // fromState has NO period (setOccurrenceEnd guard-skipped — no prior open period)
      const fromPeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [fromStateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(fromPeriodRows).toHaveLength(0);

      // toState has begin-period (1384)
      const toPeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [toStateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(toPeriodRows).toHaveLength(1);
      const toPeriodUid = Number(toPeriodRows[0].rh_object_uid);
      createdEntityUids.push(toPeriodUid);
      const toBeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [toPeriodUid, BEGINS_AT_REL],
      );
      expect(toBeginRows).toHaveLength(1);
    }, 15000);
  });

  describe('Full lifecycle — enterStateAt → transitionState integration', () => {
    it('PO enters S-1, transitions to S-2 via occurrence: both states linked to PO, transition bundle complete', async () => {
      if (!servicesReady) return;

      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Pump'));
      const t0 = Date.now();
      const t1 = t0 + 3600_000;

      // Enter S-1
      const enter1Res: any = await runtime.invoke(
        poUid,
        'enterStateAt',
        { stateKindUid, beginAtMs: t0 },
        [collectionUid],
      );
      const enter1Raw = unwrap(enter1Res);
      const s1Uid = Number(enter1Raw.returnMap.state);
      createdEntityUids.push(s1Uid);
      createdFactUids.push(...enter1Raw.createdFacts);

      // Enter S-2 (also on the same PO — second state)
      const enter2Res: any = await runtime.invoke(
        poUid,
        'enterStateAt',
        { stateKindUid, beginAtMs: t1 },
        [collectionUid],
      );
      const enter2Raw = unwrap(enter2Res);
      const s2Uid = Number(enter2Raw.returnMap.state);
      createdEntityUids.push(s2Uid);
      createdFactUids.push(...enter2Raw.createdFacts);

      // Create an occurrence to cause the transition
      const viaOccurrenceUid = await createIndividual(
        occurrenceKindUid,
        'occurrence',
        uniqueName('TransitionEvent'),
      );

      // Transition S-1 → S-2 via the occurrence
      const transRes: any = await runtime.invoke(
        s1Uid,
        'transitionState',
        { toStateUid: s2Uid, viaOccurrenceUid, atMs: t1 },
        [collectionUid],
      );
      const transRaw = unwrap(transRes);
      // 3 structural + 1 (closePeriod on s1: 1281 only, t1 point interned) + 3 (setOccurrenceBegin on s2: openPeriod reuses t1 point) = 7
      expect(transRaw.createdFacts).toHaveLength(7);
      createdFactUids.push(...transRaw.createdFacts);

      // Verify: both states linked to PO (two 5448 facts)
      const poStateLinks = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [poUid, IS_IN_STATE_REL],
      );
      expect(poStateLinks).toHaveLength(2);
      const linkedStateUids = poStateLinks.map((r) => Number(r.rh_object_uid)).sort();
      expect(linkedStateUids).toEqual([s1Uid, s2Uid].sort());

      // Verify: transition bundle complete
      const changedIntoRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [s1Uid, IS_CHANGED_INTO_REL, s2Uid],
      );
      expect(changedIntoRows).toHaveLength(1);

      const causeOfEndRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_END_OF_REL, s1Uid],
      );
      expect(causeOfEndRows).toHaveLength(1);

      const causeOfBeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_BEGIN_OF_REL, s2Uid],
      );
      expect(causeOfBeginRows).toHaveLength(1);

      // S-1 has ONE 4872 fact — the period from enterStateAt, now closed by transitionState (#727)
      const s1PeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [s1Uid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(s1PeriodRows).toHaveLength(1);

      // S-1's period now has both 1384 (begin) and 1281 (end) — single-period semantics
      const s1PeriodUid = Number(s1PeriodRows[0].rh_object_uid);
      const s1BeginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [s1PeriodUid, BEGINS_AT_REL],
      );
      expect(s1BeginRows).toHaveLength(1);
      const s1EndRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [s1PeriodUid, TERMINATES_AT_REL],
      );
      expect(s1EndRows).toHaveLength(1);

      // S-2 has TWO 4872 facts (one from enterStateAt, one from transitionState's setOccurrenceBegin)
      const s2PeriodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [s2Uid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(s2PeriodRows).toHaveLength(2);

      // Track entities for cleanup
      for (const row of [...s1PeriodRows, ...s2PeriodRows]) {
        createdEntityUids.push(Number(row.rh_object_uid));
      }

      // Point interning assertion (#728): S-1's end point (at t1) should be the
      // SAME interned entity as S-2's begin points (also at t1)
      const s1EndPointUid = Number(s1EndRows[0].rh_object_uid);
      const s2BeginPointUids: number[] = [];
      for (const row of s2PeriodRows) {
        const bRows = await queryFacts(
          'lh_object_uid = $1 AND rel_type_uid = $2',
          [Number(row.rh_object_uid), BEGINS_AT_REL],
        );
        for (const b of bRows) s2BeginPointUids.push(Number(b.rh_object_uid));
      }
      // All t1 points should be the same interned entity
      expect(s2BeginPointUids).toContain(s1EndPointUid);
    }, 20000);
  });

  describe('exitState — if: independent blocks', () => {
    it('exitState() with no args — 0 facts', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-noop'));

      const result: any = await runtime.invoke(
        stateUid,
        'exitState',
        {},
        [collectionUid],
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(0);
    }, 15000);

    it('exitState(atMs only) — pre-established period is closed (#727)', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-timed'));
      const beginMs = Date.now() - 10_000;
      const atMs = Date.now();

      // Pre-establish open period so setOccurrenceEnd has something to close
      const beginRes: any = await runtime.invoke(
        stateUid,
        'setOccurrenceBegin',
        { atMs: beginMs },
        [collectionUid],
      );
      const beginRaw = unwrap(beginRes);
      createdFactUids.push(...beginRaw.createdFacts);

      const result: any = await runtime.invoke(
        stateUid,
        'exitState',
        { atMs },
        [collectionUid],
      );
      const raw = unwrap(result);

      // closePeriod: findOrCreatePoint (3 facts, new end point) + 1281 (1 fact) = 4
      expect(raw.createdFacts).toHaveLength(4);
      createdFactUids.push(...raw.createdFacts);

      // State still has 1 period (the one opened by setOccurrenceBegin, now closed)
      const periodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(periodRows).toHaveLength(1);
      const periodUid = Number(periodRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Period has both 1384 (begin) and 1281 (end)
      const beginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, BEGINS_AT_REL],
      );
      expect(beginRows).toHaveLength(1);
      const endRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, TERMINATES_AT_REL],
      );
      expect(endRows).toHaveLength(1);

      // No cause-of-end
      const causeRows = await queryFacts(
        'rel_type_uid = $1 AND rh_object_uid = $2',
        [IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(causeRows).toHaveLength(0);
    }, 15000);

    it('exitState(viaOccurrenceUid only) — second if block runs, 1 fact (4672 cause-of-end)', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-caused'));
      const viaOccurrenceUid = await createIndividual(
        occurrenceKindUid,
        'occurrence',
        uniqueName('ShutdownEvent'),
      );

      const result: any = await runtime.invoke(
        stateUid,
        'exitState',
        { viaOccurrenceUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      // Only the cause-of-end fact — no end-period
      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      const causeRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(causeRows).toHaveLength(1);

      // No 4872 period facts
      const periodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(periodRows).toHaveLength(0);
    }, 15000);

    it('exitState(atMs + via) — both if blocks run, 5 facts total (closePeriod 4 + cause-of-end 1)', async () => {
      if (!servicesReady) return;

      const stateUid = await createIndividual(stateKindUid, 'state', uniqueName('S-full'));
      const viaOccurrenceUid = await createIndividual(
        occurrenceKindUid,
        'occurrence',
        uniqueName('DestroyEvent'),
      );
      const beginMs = Date.now() - 10_000;
      const atMs = Date.now();

      // Pre-establish open period so setOccurrenceEnd has something to close
      const beginRes: any = await runtime.invoke(
        stateUid,
        'setOccurrenceBegin',
        { atMs: beginMs },
        [collectionUid],
      );
      const beginRaw = unwrap(beginRes);
      createdFactUids.push(...beginRaw.createdFacts);

      const result: any = await runtime.invoke(
        stateUid,
        'exitState',
        { atMs, viaOccurrenceUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      // closePeriod chain (4 facts) + cause-of-end (1 fact) = 5
      expect(raw.createdFacts).toHaveLength(5);
      createdFactUids.push(...raw.createdFacts);

      // Cause-of-end
      const causeRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [viaOccurrenceUid, IS_CAUSE_OF_END_OF_REL, stateUid],
      );
      expect(causeRows).toHaveLength(1);

      // Still 1 period (opened by setOccurrenceBegin, now closed by exitState)
      const periodRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [stateUid, OCCURRED_DURING_PERIOD_REL],
      );
      expect(periodRows).toHaveLength(1);
      const periodUid = Number(periodRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Period has both 1384 (begin) and 1281 (end)
      const beginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, BEGINS_AT_REL],
      );
      expect(beginRows).toHaveLength(1);
      const endRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [periodUid, TERMINATES_AT_REL],
      );
      expect(endRows).toHaveLength(1);
    }, 15000);
  });
});
