import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodContext } from '../../method-runtime.types';
import { createEventMethod } from '../create-event.method';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';

/**
 * End-to-end tests for createEvent method.
 *
 * Tests the full DSL pipeline: classification, participants (for_each over params),
 * and optional time period chain (guard + complex fact creation).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('createEvent — E2E', () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let servicesReady = false;

  const OCCURRENCE_UID = 193671;
  let occurrenceKindUid: number; // a specific occurrence kind (e.g., "meeting")
  let collectionUid: number;
  let participantUids: number[] = []; // existing Physical Object individuals

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return result.rows;
  };

  const queryFactsByEntity = async (entityUid: number): Promise<any[]> => {
    return queryFacts(
      'lh_object_uid = $1 OR rh_object_uid = $1',
      [entityUid],
    );
  };

  const buildContext = (params: Record<string, unknown>): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: { deleteEntity: jest.fn() } as any,
    graphService: graphService as any,
    entityUid: 0, // createEvent creates a new entity, not operating on existing
    kindUid: OCCURRENCE_UID,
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

    // Find a collection
    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    // Find an occurrence kind (a specialization of Occurrence 193671)
    const kindRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = $1 LIMIT 1`,
      [OCCURRENCE_UID],
    );
    if (kindRows.rows.length === 0) {
      // Use OCCURRENCE_UID directly as the kind
      occurrenceKindUid = OCCURRENCE_UID;
    } else {
      occurrenceKindUid = Number(kindRows.rows[0].lh_object_uid);
    }

    // Find 3 existing Physical Object individuals to use as participants
    const poRows = await pgPool.query(
      `SELECT DISTINCT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = 730044 LIMIT 3`,
    );
    participantUids = poRows.rows.map((r: any) => Number(r.lh_object_uid));

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      const uidService = new UIDService(graphService);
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

      interpreter = new MethodInterpreterService();
      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
    }
  }, 15000);

  afterAll(async () => {
    if (pgPool) {
      // Clean up created facts
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      // Clean up created entities (delete all facts involving them)
      if (createdEntityUids.length > 0) {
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

  // =====================================================================
  // Basic event — classification only, no participants or period
  // =====================================================================

  describe('basic event creation', () => {
    it('should create a classification fact (1225) in PostgreSQL', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('TestEvent');
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: undefined, // no participants
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);

      expect(result.createdFacts).toBeDefined();
      expect(result.createdFacts!.length).toBeGreaterThanOrEqual(1);

      // First fact should be classification
      const factUid = result.createdFacts![0];
      createdFactUids.push(...result.createdFacts!);

      const facts = await queryFacts('fact_uid = $1', [factUid]);
      expect(facts).toHaveLength(1);

      const fact = facts[0];
      expect(Number(fact.rel_type_uid)).toBe(1225);
      expect(fact.lh_object_name).toBe(eventName);
      expect(Number(fact.rh_object_uid)).toBe(occurrenceKindUid);
      expect(Number(fact.collection_uid)).toBe(collectionUid);

      createdEntityUids.push(Number(fact.lh_object_uid));
    });

    it('should skip period when startTime is not provided (guard skips)', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('NoPeriodEvent');
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: undefined,
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);

      // Should only have 1 fact (classification) — no period chain
      expect(result.createdFacts).toHaveLength(1);
      expect(result.guardSkipped).toBe(true);

      createdFactUids.push(...result.createdFacts!);
      const fact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      createdEntityUids.push(Number(fact[0].lh_object_uid));
    });
  });

  // =====================================================================
  // Participants via for_each
  // =====================================================================

  describe('with participants', () => {
    it('should create involvement facts (5644) for each participant', async () => {
      if (!servicesReady || participantUids.length < 3) return;

      const eventName = uniqueName('ParticipantEvent');
      const threeParticipants = participantUids.slice(0, 3);
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: threeParticipants,
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);

      // 1 classification + 3 involvement = 4 facts (guard skipped, no period)
      expect(result.createdFacts).toHaveLength(4);
      createdFactUids.push(...result.createdFacts!);

      // Get the event entity UID from the classification fact
      const classificationFact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      const eventUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(eventUid);

      // Verify 3 involvement facts (5644)
      const involvementFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [eventUid, 5644],
      );
      expect(involvementFacts).toHaveLength(3);

      const involvedUids = involvementFacts.map((f: any) => Number(f.rh_object_uid)).sort();
      expect(involvedUids).toEqual([...threeParticipants].sort());
    });

    it('should handle zero participants — no involvement facts', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('NoParticipantEvent');
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: [],
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);

      // 1 classification only (empty for_each, guard skipped)
      expect(result.createdFacts).toHaveLength(1);
      createdFactUids.push(...result.createdFacts!);

      const classificationFact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      const eventUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(eventUid);

      const involvementFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [eventUid, 5644],
      );
      expect(involvementFacts).toHaveLength(0);
    });
  });

  // =====================================================================
  // With period (full temporal chain)
  // =====================================================================

  describe('with period', () => {
    it('should create full period chain when startTime and endTime provided', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('PeriodEvent');
      const startTime = String(Date.now());
      const endTime = String(Date.now() + 3600000); // +1 hour

      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: undefined,
        startTime,
        endTime,
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);

      // Classification (1) + period chain (10) = 11 facts
      expect(result.createdFacts!.length).toBe(11);
      expect(result.guardSkipped).toBeUndefined();
      createdFactUids.push(...result.createdFacts!);

      // Get the event UID
      const classificationFact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      const eventUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(eventUid);

      // Verify occurrence-during-period (4872)
      const periodFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [eventUid, 4872],
      );
      expect(periodFacts).toHaveLength(1);
      const periodUid = Number(periodFacts[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Verify period classification (1225 → 2064)
      const periodClassFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [periodUid],
      );
      expect(periodClassFacts).toHaveLength(1);
      expect(Number(periodClassFacts[0].rh_object_uid)).toBe(2064);

      // Verify start point (1384)
      const startPointFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1384',
        [periodUid],
      );
      expect(startPointFacts).toHaveLength(1);
      const startPointUid = Number(startPointFacts[0].rh_object_uid);
      createdEntityUids.push(startPointUid);

      // Verify start point classification (550023)
      const startPointClass = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [startPointUid],
      );
      expect(startPointClass).toHaveLength(1);
      expect(Number(startPointClass[0].rh_object_uid)).toBe(550023);

      // Verify start point scale-value (5025)
      const startPointValue = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [startPointUid],
      );
      expect(startPointValue).toHaveLength(1);
      const startValueUid = Number(startPointValue[0].rh_object_uid);
      createdEntityUids.push(startValueUid);

      // Verify start value is named with the timestamp
      expect(startPointValue[0].rh_object_name).toBe(startTime);

      // Verify end point (1281)
      const endPointFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1281',
        [periodUid],
      );
      expect(endPointFacts).toHaveLength(1);
      const endPointUid = Number(endPointFacts[0].rh_object_uid);
      createdEntityUids.push(endPointUid);

      // Verify end point scale-value
      const endPointValue = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [endPointUid],
      );
      expect(endPointValue).toHaveLength(1);
      const endValueUid = Number(endPointValue[0].rh_object_uid);
      createdEntityUids.push(endValueUid);

      expect(endPointValue[0].rh_object_name).toBe(endTime);

      // Verify timestamp qualifications (1726 → time in ms)
      const startValueQual = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1726',
        [startValueUid],
      );
      expect(startValueQual).toHaveLength(1);
      expect(Number(startValueQual[0].rh_object_uid)).toBe(1000000023);

      const endValueQual = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1726',
        [endValueUid],
      );
      expect(endValueQual).toHaveLength(1);
      expect(Number(endValueQual[0].rh_object_uid)).toBe(1000000023);
    });

    it('should verify collection_uid on all created facts', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('CollectionScopeEvent');
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: participantUids.slice(0, 1),
        startTime: String(Date.now()),
        endTime: String(Date.now() + 1000),
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);
      createdFactUids.push(...result.createdFacts!);

      // Verify all facts have correct collection_uid
      for (const factUid of result.createdFacts!) {
        const facts = await queryFacts('fact_uid = $1', [factUid]);
        expect(facts).toHaveLength(1);
        expect(Number(facts[0].collection_uid)).toBe(collectionUid);
      }

      // Track entities for cleanup
      const classificationFact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      createdEntityUids.push(Number(classificationFact[0].lh_object_uid));

      // Also track period entities
      const eventUid = Number(classificationFact[0].lh_object_uid);
      const periodFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4872',
        [eventUid],
      );
      if (periodFacts.length > 0) {
        const periodUid = Number(periodFacts[0].rh_object_uid);
        createdEntityUids.push(periodUid);
        const startFact = await queryFacts('lh_object_uid = $1 AND rel_type_uid = 1384', [periodUid]);
        if (startFact.length > 0) createdEntityUids.push(Number(startFact[0].rh_object_uid));
        const endFact = await queryFacts('lh_object_uid = $1 AND rel_type_uid = 1281', [periodUid]);
        if (endFact.length > 0) createdEntityUids.push(Number(endFact[0].rh_object_uid));
      }
    });
  });

  // =====================================================================
  // Redis cache verification
  // =====================================================================

  describe('Redis cache', () => {
    it('should populate Redis facts cache for the new event entity', async () => {
      if (!servicesReady) return;

      const eventName = uniqueName('RedisCacheEvent');
      const ctx = buildContext({
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: participantUids.slice(0, 1),
      });

      const result = await interpreter.execute(createEventMethod.definition, ctx);
      createdFactUids.push(...result.createdFacts!);

      const classificationFact = await queryFacts('fact_uid = $1', [result.createdFacts![0]]);
      const eventUid = Number(classificationFact[0].lh_object_uid);
      createdEntityUids.push(eventUid);

      // Verify Redis has fact entries for the event entity
      const redisFacts = await redis.smembers(`rlc:entity:${eventUid}:facts`);
      expect(redisFacts.length).toBeGreaterThanOrEqual(1); // at least classification

      // Also verify the classification fact UID is in cache
      const classFactUid = String(result.createdFacts![0]);
      expect(redisFacts).toContain(classFactUid);
    });
  });
});
