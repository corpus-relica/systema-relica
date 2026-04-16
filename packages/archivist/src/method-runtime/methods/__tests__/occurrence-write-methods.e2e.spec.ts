import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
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

/**
 * End-to-end tests for the three atomic occurrence write methods (#690):
 *   - createOccurrence
 *   - setOccurrencePeriod
 *   - setOccurrencePoint
 *
 * Exercises the full dispatch path through MethodRuntimeService.invoke,
 * including the nested `invoke: create(...)` dispatches to the universally-
 * registered `create` method. Verifies that the full set of facts
 * (direct + nested) matches the createEvent signature.
 *
 * Fact accounting: the interpreter merges nested `invoke:` createdFacts into
 * the outer method's `createdFacts` array, so `result.createdFacts.length`
 * reflects the full set of facts produced during the invocation (direct + nested).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Atomic occurrence write methods — E2E (#690)', () => {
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
  const PERIOD_IN_TIME_UID = 2064;
  const POINT_IN_TIME_UID = 550023;
  const TIME_IN_MS_UID = 1000000023;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let occurrenceKindClassFactUid: number;
  let occurrenceKindName: string;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_occ_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  /** Look up the classification fact (1225) for an entity to find its entity UID. */
  const findClassificationFactByEntity = async (entityUid: number): Promise<any | null> => {
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225',
      [entityUid],
    );
    return rows[0] ?? null;
  };

  /** Collect all facts in the period chain rooted at an occurrence UID. */
  const collectPeriodChainFacts = async (occurrenceUid: number): Promise<any[]> => {
    const allFacts: any[] = [];

    // Occurrence classification
    const classRow = await findClassificationFactByEntity(occurrenceUid);
    if (classRow) allFacts.push(classRow);

    // Occurrence → period (4872)
    const duringRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4872',
      [occurrenceUid],
    );
    allFacts.push(...duringRows);
    if (duringRows.length === 0) return allFacts;

    const periodUid = Number(duringRows[0].rh_object_uid);
    // Period classification + begin + end
    const periodFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid IN (1225, 1384, 1281)',
      [periodUid],
    );
    allFacts.push(...periodFacts);

    const pointUids: number[] = [];
    for (const pf of periodFacts) {
      if ([1384, 1281].includes(Number(pf.rel_type_uid))) {
        pointUids.push(Number(pf.rh_object_uid));
      }
    }
    const uniquePointUids = Array.from(new Set(pointUids));

    // For each unique point: classification + scale-value
    for (const pUid of uniquePointUids) {
      const pFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid IN (1225, 5025)',
        [pUid],
      );
      allFacts.push(...pFacts);

      // For each scale-value: the 1726 qualification
      for (const pf of pFacts) {
        if (Number(pf.rel_type_uid) === 5025) {
          const valueUid = Number(pf.rh_object_uid);
          const vFacts = await queryFacts(
            'lh_object_uid = $1 AND rel_type_uid = 1726',
            [valueUid],
          );
          allFacts.push(...vFacts);
        }
      }
    }

    return allFacts;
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
      interpreter = new MethodInterpreterService();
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

      // Provision a synthetic occurrence kind (specialization of Occurrence 193671)
      occurrenceKindName = uniqueName('TestMeetingKind');
      occurrenceKindUid = uidService.reserveEntityUID(1)[0];
      occurrenceKindClassFactUid = uidService.reserveFactUID(1)[0];

      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [
          occurrenceKindClassFactUid,
          occurrenceKindUid,
          occurrenceKindName,
          OCCURRENCE_UID,
          collectionUid,
        ],
      );
      await redis.sadd(
        `rlc:entity:${occurrenceKindUid}:facts`,
        String(occurrenceKindClassFactUid),
      );
      createdFactUids.push(occurrenceKindClassFactUid);
      createdEntityUids.push(occurrenceKindUid);

      // Populate the lineage cache for our synthetic kind so MethodRuntimeService
      // dispatch can walk [kindUid, 193671, ...ancestors] to find registered methods.
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: OCCURRENCE lineage not in Redis cache.');
        return;
      }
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

  describe('createOccurrence', () => {
    it('delegates to `create` via invoke: and produces a real 1225 classification fact in PG', async () => {
      if (!servicesReady) return;

      const name = uniqueName('TestMeeting');
      const result: any = await runtime.invoke(
        occurrenceKindUid,
        'createOccurrence',
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
      );
      const raw = unwrap(result);

      // createOccurrence's body is all-invoke but interpreter merges nested
      // facts into outer createdFacts, so we see the 1 classification here.
      expect(raw.createdFacts).toHaveLength(1);
      expect(raw.returnUids).toBeDefined();
      const occurrenceUid = Number(raw.returnUids[0]);
      createdEntityUids.push(occurrenceUid);
      createdFactUids.push(...raw.createdFacts);

      // Verify the 1225 classification fact landed in PG
      const classRow = await queryFacts('fact_uid = $1', [raw.createdFacts[0]]);
      expect(classRow).toHaveLength(1);
      expect(Number(classRow[0].rel_type_uid)).toBe(1225);
      expect(Number(classRow[0].rh_object_uid)).toBe(occurrenceKindUid);
      expect(classRow[0].lh_object_name).toBe(name);
      expect(Number(classRow[0].collection_uid)).toBe(collectionUid);
    }, 15000);
  });

  describe('setOccurrencePeriod', () => {
    it('wires a 10-fact period chain onto an existing occurrence (3 via nested invoke: create, 7 direct)', async () => {
      if (!servicesReady) return;

      // Step 1: create an occurrence (1 fact via nested invoke)
      const name = uniqueName('PeriodMeeting');
      const createRes: any = await runtime.invoke(
        occurrenceKindUid,
        'createOccurrence',
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
      );
      const createRaw = unwrap(createRes);
      const occurrenceUid = Number(createRaw.returnUids[0]);
      createdEntityUids.push(occurrenceUid);

      // Seed Redis facts cache for the new occurrence so downstream reads work
      const classRow = await findClassificationFactByEntity(occurrenceUid);
      expect(classRow).not.toBeNull();
      createdFactUids.push(Number(classRow.fact_uid));
      await redis.sadd(
        `rlc:entity:${occurrenceUid}:facts`,
        String(classRow.fact_uid),
      );

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      // Step 2: wire the period chain
      const periodRes: any = await runtime.invoke(
        occurrenceUid,
        'setOccurrencePeriod',
        { beginMs, endMs },
        [collectionUid],
      );
      const periodRaw = unwrap(periodRes);

      // createdFacts = 10: 7 direct fact steps (2× 1726, 2× 5025, 1384, 1281, 4872)
      // + 3 nested invoke: create classifications (period, startPoint, endPoint)
      expect(periodRaw.createdFacts).toHaveLength(10);
      createdFactUids.push(...periodRaw.createdFacts);

      // Verify occurred-during fact (4872) → period entity
      const duringRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4872',
        [occurrenceUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Period classification (1225 → 2064) — created via nested invoke
      const periodClass = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [periodUid],
      );
      expect(periodClass).toHaveLength(1);
      expect(Number(periodClass[0].rh_object_uid)).toBe(PERIOD_IN_TIME_UID);

      // Period begin (1384) and end (1281) point to DIFFERENT entities
      const beginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1384',
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);
      const startPointUid = Number(beginRows[0].rh_object_uid);
      createdEntityUids.push(startPointUid);

      const endRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1281',
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
      const endPointUid = Number(endRows[0].rh_object_uid);
      expect(endPointUid).not.toBe(startPointUid);
      createdEntityUids.push(endPointUid);

      // Start point classification (via nested invoke)
      const startClass = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [startPointUid],
      );
      expect(startClass).toHaveLength(1);
      expect(Number(startClass[0].rh_object_uid)).toBe(POINT_IN_TIME_UID);

      // Start point scale-value (5025)
      const startVal = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [startPointUid],
      );
      expect(startVal).toHaveLength(1);
      const startValueUid = Number(startVal[0].rh_object_uid);
      expect(startVal[0].rh_object_name).toBe(String(beginMs));
      createdEntityUids.push(startValueUid);

      // Start value qualification (1726 → ms)
      const startQual = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1726',
        [startValueUid],
      );
      expect(startQual).toHaveLength(1);
      expect(Number(startQual[0].rh_object_uid)).toBe(TIME_IN_MS_UID);

      // End point classification
      const endClass = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [endPointUid],
      );
      expect(endClass).toHaveLength(1);
      expect(Number(endClass[0].rh_object_uid)).toBe(POINT_IN_TIME_UID);

      // End point scale-value
      const endVal = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [endPointUid],
      );
      expect(endVal).toHaveLength(1);
      const endValueUid = Number(endVal[0].rh_object_uid);
      expect(endVal[0].rh_object_name).toBe(String(endMs));
      createdEntityUids.push(endValueUid);

      // End value qualification
      const endQual = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1726',
        [endValueUid],
      );
      expect(endQual).toHaveLength(1);
      expect(Number(endQual[0].rh_object_uid)).toBe(TIME_IN_MS_UID);

      // Sanity check: walking the period chain from the occurrence finds
      // all 11 facts (1 occurrence classification + 10 period chain).
      const chainFacts = await collectPeriodChainFacts(occurrenceUid);
      expect(chainFacts).toHaveLength(11);
    }, 30000);
  });

  describe('setOccurrencePoint', () => {
    it('wires a 7-fact degenerate-period anchor (begin and end coincide)', async () => {
      if (!servicesReady) return;

      const name = uniqueName('InstantMeeting');
      const createRes: any = await runtime.invoke(
        occurrenceKindUid,
        'createOccurrence',
        { name, kindUid: occurrenceKindUid },
        [collectionUid],
      );
      const createRaw = unwrap(createRes);
      const occurrenceUid = Number(createRaw.returnUids[0]);
      createdEntityUids.push(occurrenceUid);
      const classRow = await findClassificationFactByEntity(occurrenceUid);
      createdFactUids.push(Number(classRow.fact_uid));
      await redis.sadd(
        `rlc:entity:${occurrenceUid}:facts`,
        String(classRow.fact_uid),
      );

      const atMs = Date.now();
      const pointRes: any = await runtime.invoke(
        occurrenceUid,
        'setOccurrencePoint',
        { atMs },
        [collectionUid],
      );
      const pointRaw = unwrap(pointRes);

      // createdFacts = 7: 5 direct fact steps (1726, 5025, 1384, 1281, 4872)
      // + 2 nested invoke: create classifications (period, point)
      expect(pointRaw.createdFacts).toHaveLength(7);
      createdFactUids.push(...pointRaw.createdFacts);

      // Find the period via the occurred-during fact
      const duringRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4872',
        [occurrenceUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Degenerate invariant: 1384 (begin) and 1281 (end) rh_object_uid must be IDENTICAL
      const beginRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1384',
        [periodUid],
      );
      const endRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1281',
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);
      expect(endRows).toHaveLength(1);
      const beginPoint = Number(beginRows[0].rh_object_uid);
      const endPoint = Number(endRows[0].rh_object_uid);
      expect(beginPoint).toBe(endPoint);
      createdEntityUids.push(beginPoint);

      // The shared point has a scale-value matching atMs
      const scaleVal = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [beginPoint],
      );
      expect(scaleVal).toHaveLength(1);
      expect(scaleVal[0].rh_object_name).toBe(String(atMs));
      createdEntityUids.push(Number(scaleVal[0].rh_object_uid));

      // Total degenerate-period facts in DB: 7
      // (occurrence classification + 4872 + period classification + 1384 + 1281 +
      //  point classification + 5025 + 1726 = 8; but one point's classification is
      //  shared — so 7 in the chain walker result if it dedupes on fact_uid)
      const chainFacts = await collectPeriodChainFacts(occurrenceUid);
      const uniqueFactUids = new Set(chainFacts.map((f) => Number(f.fact_uid)));
      // Expect exactly 8 unique facts:
      //   1 occurrence classification
      //   1 occurrence → period (4872)
      //   1 period classification (nested)
      //   1 period → point (1384)
      //   1 period → point (1281) — different fact_uid, same rh
      //   1 point classification (nested)
      //   1 point → value (5025)
      //   1 value → timeUnit (1726)
      expect(uniqueFactUids.size).toBe(8);
    }, 30000);
  });

  describe('semantic equivalence with createEvent', () => {
    it('createOccurrence + setOccurrencePeriod produces the same rel-type signature as createEvent', async () => {
      if (!servicesReady) return;

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;

      // Path A: createEvent (all facts via direct steps — outer createdFacts = 11)
      const nameA = uniqueName('EventA');
      const resA: any = await runtime.invoke(
        occurrenceKindUid,
        'createEvent',
        {
          name: nameA,
          kindUid: occurrenceKindUid,
          participants: undefined,
          startTime: String(beginMs),
          endTime: String(endMs),
        },
        [collectionUid],
      );
      const rawA = unwrap(resA);
      createdFactUids.push(...rawA.createdFacts);
      const classA = await queryFacts('fact_uid = $1', [rawA.createdFacts[0]]);
      const eventA = Number(classA[0].lh_object_uid);
      createdEntityUids.push(eventA);

      // Path B: createOccurrence + setOccurrencePeriod
      const nameB = uniqueName('EventB');
      const createB: any = await runtime.invoke(
        occurrenceKindUid,
        'createOccurrence',
        { name: nameB, kindUid: occurrenceKindUid },
        [collectionUid],
      );
      const createBraw = unwrap(createB);
      const eventB = Number(createBraw.returnUids[0]);
      createdEntityUids.push(eventB);
      const classB = await findClassificationFactByEntity(eventB);
      createdFactUids.push(Number(classB.fact_uid));
      await redis.sadd(`rlc:entity:${eventB}:facts`, String(classB.fact_uid));

      const periodB: any = await runtime.invoke(
        eventB,
        'setOccurrencePeriod',
        { beginMs, endMs },
        [collectionUid],
      );
      const periodBraw = unwrap(periodB);
      createdFactUids.push(...periodBraw.createdFacts);

      // Both paths produce 11 total facts. Path A in one invocation, path B
      // split across createOccurrence (1) + setOccurrencePeriod (10).
      expect(rawA.createdFacts).toHaveLength(11);
      expect(createBraw.createdFacts.length + periodBraw.createdFacts.length).toBe(11);

      // Compare rel-type signatures across the full fact sets
      const pathBUids = [...createBraw.createdFacts, ...periodBraw.createdFacts];
      const relsA = (
        await pgPool.query(
          `SELECT rel_type_uid FROM facts WHERE fact_uid = ANY($1::bigint[]) ORDER BY rel_type_uid`,
          [rawA.createdFacts],
        )
      ).rows.map((r: any) => Number(r.rel_type_uid));
      const relsB = (
        await pgPool.query(
          `SELECT rel_type_uid FROM facts WHERE fact_uid = ANY($1::bigint[]) ORDER BY rel_type_uid`,
          [pathBUids],
        )
      ).rows.map((r: any) => Number(r.rel_type_uid));
      expect(relsB).toEqual(relsA);

      // Track sub-entities for cleanup (period, points, values)
      for (const evUid of [eventA, eventB]) {
        const during = await queryFacts(
          'lh_object_uid = $1 AND rel_type_uid = 4872',
          [evUid],
        );
        if (during.length > 0) {
          const periodUid = Number(during[0].rh_object_uid);
          createdEntityUids.push(periodUid);
          for (const relUid of [1384, 1281]) {
            const pointRows = await queryFacts(
              'lh_object_uid = $1 AND rel_type_uid = $2',
              [periodUid, relUid],
            );
            if (pointRows.length > 0) {
              const pUid = Number(pointRows[0].rh_object_uid);
              createdEntityUids.push(pUid);
              const sv = await queryFacts(
                'lh_object_uid = $1 AND rel_type_uid = 5025',
                [pUid],
              );
              if (sv.length > 0) createdEntityUids.push(Number(sv[0].rh_object_uid));
            }
          }
        }
      }
    }, 45000);
  });
});
