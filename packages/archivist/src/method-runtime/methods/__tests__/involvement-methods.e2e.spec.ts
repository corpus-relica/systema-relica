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
 * End-to-end tests for dual-perspective involvement methods (#691):
 *   - addInvolvement (Occurrence side + Physical Object side)
 *   - removeInvolvement (Occurrence side + Physical Object side)
 *   - addParticipant / removeParticipant (wrappers rewired at #691)
 *
 * Verifies:
 *   1. Dual-perspective symmetry — creating an involvement fact from either
 *      side produces the identical DB fact shape (occurrence → rel → PO).
 *   2. Cross-perspective removal — a fact created from one side is removable
 *      from the other side.
 *   3. Multiple involvement subtypes coexist on the same occurrence.
 *   4. Participant wrappers delegate correctly via invoke:.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Dual-perspective involvement methods — E2E (#691)', () => {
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
  const PHYSICAL_OBJECT_UID = 730044;
  const HAS_PARTICIPANT_REL = 5644;       // is performer in
  const HAS_INPUT_REL = 4722;             // has as input
  const HAS_SUBJECT_REL = 5478;           // subject of

  let collectionUid: number;
  let occurrenceKindUid: number;
  let poKindUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_inv_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  /**
   * Seed a synthetic individual entity classified under a given kind.
   * Returns the new entity UID; the 1225 classification fact is tracked for cleanup.
   */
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

      // Provision a synthetic occurrence kind specialization
      const occKindName = uniqueName('TestOccurrenceKind');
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

      // Populate lineage caches so dispatch walks reach the right registrations
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      if (occurrenceLineage.length === 0 || poLineage.length === 0) {
        console.warn('Skipping E2E: Occurrence or Physical Object lineage not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(occurrenceKindUid, [
        occurrenceKindUid,
        ...occurrenceLineage,
      ]);
      await cacheService.addToEntityLineageCache(poKindUid, [
        poKindUid,
        ...poLineage,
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

  describe('dual-perspective symmetry', () => {
    it('Occurrence-side addInvolvement creates a fact visible from PO side', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Meeting'));
      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Attendee'));

      const result: any = await runtime.invoke(
        occUid,
        'addInvolvement',
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      // Verify the fact is: occUid → 5644 → poUid (regardless of which side invoked)
      const rows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
        [occUid, HAS_PARTICIPANT_REL, poUid],
      );
      expect(rows).toHaveLength(1);

      // PO-side query — "what occurrences is this PO involved in?" — finds the same fact
      const poSideRows = await queryFacts(
        'rh_object_uid = $1 AND rel_type_uid = $2',
        [poUid, HAS_PARTICIPANT_REL],
      );
      expect(poSideRows).toHaveLength(1);
      expect(Number(poSideRows[0].fact_uid)).toBe(Number(rows[0].fact_uid));
    }, 15000);

    it('PO-side addInvolvement creates a fact with identical shape (occurrence on lh, PO on rh)', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Meeting'));
      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Attendee'));

      const result: any = await runtime.invoke(
        poUid,
        'addInvolvement',
        { occurrenceUid: occUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      const rows = await queryFacts(
        'fact_uid = $1',
        [raw.createdFacts[0]],
      );
      expect(rows).toHaveLength(1);
      // Same fact shape regardless of perspective
      expect(Number(rows[0].lh_object_uid)).toBe(occUid);
      expect(Number(rows[0].rel_type_uid)).toBe(HAS_PARTICIPANT_REL);
      expect(Number(rows[0].rh_object_uid)).toBe(poUid);
    }, 15000);
  });

  describe('multiple involvement subtypes on one occurrence', () => {
    it('coexist — performer (5644), subject (5478), input (4722) — each reachable by rel UID', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Procedure'));
      const performerUid = await createIndividual(poKindUid, 'physical object', uniqueName('Performer'));
      const subjectUid = await createIndividual(poKindUid, 'physical object', uniqueName('Subject'));
      const inputUid = await createIndividual(poKindUid, 'physical object', uniqueName('Input'));

      const rels = [
        { rel: HAS_PARTICIPANT_REL, obj: performerUid },
        { rel: HAS_SUBJECT_REL, obj: subjectUid },
        { rel: HAS_INPUT_REL, obj: inputUid },
      ];

      for (const { rel, obj } of rels) {
        const result: any = await runtime.invoke(
          occUid,
          'addInvolvement',
          { objectUid: obj, involvementRelUid: rel },
          [collectionUid],
          collectionUid,
        );
        const raw = unwrap(result);
        expect(raw.createdFacts).toHaveLength(1);
        createdFactUids.push(...raw.createdFacts);
      }

      // All three facts coexist on the same occurrence
      const allRows = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])',
        [occUid, [HAS_PARTICIPANT_REL, HAS_SUBJECT_REL, HAS_INPUT_REL]],
      );
      expect(allRows).toHaveLength(3);

      // Each reachable individually
      for (const { rel, obj } of rels) {
        const row = await queryFacts(
          'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
          [occUid, rel, obj],
        );
        expect(row).toHaveLength(1);
      }
    }, 30000);
  });

  describe('add-remove roundtrip', () => {
    it('addInvolvement then removeInvolvement — fact is deprecated (gone from queries)', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Roundtrip'));
      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Target'));

      // Add
      const addResult: any = await runtime.invoke(
        occUid,
        'addInvolvement',
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const addRaw = unwrap(addResult);
      expect(addRaw.createdFacts).toHaveLength(1);
      const addedFactUid = Number(addRaw.createdFacts[0]);
      createdFactUids.push(addedFactUid);

      // Fact exists before removal
      const before = await queryFacts('fact_uid = $1', [addedFactUid]);
      expect(before).toHaveLength(1);

      // Remove
      const rmResult: any = await runtime.invoke(
        occUid,
        'removeInvolvement',
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const rmRaw = unwrap(rmResult);
      expect(rmRaw.deletedFacts).toBeDefined();
      expect(rmRaw.deletedFacts.map(Number)).toContain(addedFactUid);

      // Fact is gone after removal
      const after = await queryFacts('fact_uid = $1', [addedFactUid]);
      expect(after).toHaveLength(0);
    }, 15000);

    it('cross-perspective removal — add via Occurrence side, remove via PO side', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('CrossRm'));
      const poUid = await createIndividual(poKindUid, 'physical object', uniqueName('Target'));

      // Add via Occurrence side
      const addResult: any = await runtime.invoke(
        occUid,
        'addInvolvement',
        { objectUid: poUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const addRaw = unwrap(addResult);
      const addedFactUid = Number(addRaw.createdFacts[0]);
      createdFactUids.push(addedFactUid);

      // Remove via PO side — different signature (occurrenceUid instead of objectUid)
      const rmResult: any = await runtime.invoke(
        poUid,
        'removeInvolvement',
        { occurrenceUid: occUid, involvementRelUid: HAS_PARTICIPANT_REL },
        [collectionUid],
        collectionUid,
      );
      const rmRaw = unwrap(rmResult);
      expect(rmRaw.deletedFacts.map(Number)).toContain(addedFactUid);

      // Fact gone
      const after = await queryFacts('fact_uid = $1', [addedFactUid]);
      expect(after).toHaveLength(0);
    }, 15000);
  });

  describe('rewired addParticipant / removeParticipant wrappers', () => {
    it('addParticipant(participantUid) dispatches via invoke: to addInvolvement with rel 5644', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Event'));
      const participantUid = await createIndividual(poKindUid, 'physical object', uniqueName('Actor'));

      const result: any = await runtime.invoke(
        occUid,
        'addParticipant',
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(result);

      // Nested invoke facts should be merged into outer createdFacts
      expect(raw.createdFacts).toHaveLength(1);
      createdFactUids.push(...raw.createdFacts);

      const rows = await queryFacts('fact_uid = $1', [raw.createdFacts[0]]);
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].lh_object_uid)).toBe(occUid);
      expect(Number(rows[0].rel_type_uid)).toBe(HAS_PARTICIPANT_REL);
      expect(Number(rows[0].rh_object_uid)).toBe(participantUid);
    }, 15000);

    it('removeParticipant(participantUid) — NEW signature, no factUid — dispatches via invoke: to removeInvolvement', async () => {
      if (!servicesReady) return;

      const occUid = await createIndividual(occurrenceKindUid, 'occurrence', uniqueName('Event'));
      const participantUid = await createIndividual(poKindUid, 'physical object', uniqueName('Actor'));

      // Seed the fact via addParticipant
      const addRes: any = await runtime.invoke(
        occUid,
        'addParticipant',
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const addedFactUid = Number(unwrap(addRes).createdFacts[0]);
      createdFactUids.push(addedFactUid);

      // Remove via the new participantUid-param signature
      const rmRes: any = await runtime.invoke(
        occUid,
        'removeParticipant',
        { participantUid },
        [collectionUid],
        collectionUid,
      );
      const rmRaw = unwrap(rmRes);
      expect(rmRaw.deletedFacts.map(Number)).toContain(addedFactUid);

      const after = await queryFacts('fact_uid = $1', [addedFactUid]);
      expect(after).toHaveLength(0);
    }, 15000);
  });
});
