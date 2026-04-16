import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodContext } from '../../method-runtime.types';
import { addQuantitativeAspectMethod } from '../../methods/add-quantitative-aspect.method';
import { createKindMethods } from '../../methods/create-kind.method';
import { createEventMethod } from '../../methods/create-event.method';
import { connectMethod } from '../../methods/connect.method';
import { addInvolvementOccurrenceMethod } from '../../methods/add-involvement-occurrence.method';
import { removeAspectMethod } from '../../methods/remove-aspect.method';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { PullService } from '../../../pull/pull.service';
import { MethodResolutionService } from '../method-resolution.service';
import { TypeDetectorService } from '../type-detector';
import { EntityNature, QuintessentialType } from '../resolution.types';

/**
 * End-to-end tests for the method resolution layer.
 *
 * Tests the full pipeline: method execution → type detection → canonical spec
 * selection → Pull hydration → verify against PostgreSQL rows + Redis cache.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Method resolution — E2E', () => {
  let interpreter: MethodInterpreterService;
  let pgPool: Pool;
  let redis: Redis;
  let factService: FactService;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let graphService: GraphServicePg;
  let conceptService: ConceptService;
  let pullService: PullService;
  let resolutionService: MethodResolutionService;
  let typeDetector: TypeDetectorService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  let collectionUid: number;
  let instanceUid: number; // existing Physical Object individual

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const result = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return result.rows;
  };

  const buildContext = (
    entityUid: number,
    kindUid: number,
    params: Record<string, unknown>,
  ): MethodContext => ({
    factService: factService as any,
    gellishBaseService: gellishBaseService as any,
    cacheService: cacheService as any,
    conceptService: conceptService as any,
    graphService: graphService as any,
    entityUid,
    kindUid,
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

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    const instanceRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
      [PHYSICAL_OBJECT_UID],
    );
    if (instanceRows.rows.length === 0) {
      console.warn('Skipping E2E: no Physical Object instance found.');
      return;
    }
    instanceUid = Number(instanceRows.rows[0].lh_object_uid);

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

      conceptService = new ConceptService(graphService, cacheService, gellishBaseService);

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptService,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      pullService = new PullService(graphService, cacheService);
      typeDetector = new TypeDetectorService(graphService, cacheService);
      resolutionService = new MethodResolutionService(pullService, typeDetector);
      interpreter = new MethodInterpreterService();

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', err.message);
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

  // Helper: execute method + resolve
  const executeAndResolve = async (definition: string, ctx: MethodContext) => {
    const result = await interpreter.execute(definition, ctx);
    return resolutionService.resolve(result, [collectionUid]);
  };

  // =====================================================================
  // addQuantitativeAspect round-trip
  // =====================================================================

  describe('addQuantitativeAspect → hydrated aspect model', () => {
    it('should return resolved entity with value, kind, and name fields matching PG data', async () => {
      if (!servicesReady) return;

      // Find an aspect kind
      const aspectKindRows = await pgPool.query(
        `SELECT lh_object_uid, lh_object_name FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = 790229 LIMIT 1`,
      );
      if (aspectKindRows.rows.length === 0) return;
      const aspectKindUid = Number(aspectKindRows.rows[0].lh_object_uid);
      const aspectKindName = aspectKindRows.rows[0].lh_object_name;

      // Get entity name
      const entityNames = await gellishBaseService.getNames(instanceUid);
      const entityName = entityNames[0] || 'TestEntity';

      const ctx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, {
        entityUid: instanceUid,
        entityName,
        aspectKindUid,
        aspectKindName,
        valueStr: '42.5',
        scalarKind: 928234,
        scalarKindName: 'rational number 2 dec',
      });

      const resolved = await executeAndResolve(addQuantitativeAspectMethod.definition, ctx);

      expect(resolved.type).toBe('resolved');
      if (resolved.type !== 'resolved') return;

      expect(resolved.entities).toHaveLength(1);
      const entity = resolved.entities[0];
      expect(entity.quintType).toBe(QuintessentialType.ASPECT);
      expect(entity.nature).toBe(EntityNature.INDIVIDUAL);
      expect(entity.model._uid).toBeDefined();

      // Track for cleanup
      createdEntityUids.push(entity.uid);
      createdFactUids.push(...(resolved.raw.createdFacts || []));

      // Verify PG: classification fact exists
      const classFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [entity.uid],
      );
      expect(classFacts).toHaveLength(1);
      expect(Number(classFacts[0].rh_object_uid)).toBe(aspectKindUid);

      // Verify PG: value fact exists (5025)
      const valueFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 5025',
        [entity.uid],
      );
      expect(valueFacts).toHaveLength(1);

      // Verify Redis: entity facts cache populated
      const redisFacts = await redis.smembers(`rlc:entity:${entity.uid}:facts`);
      expect(redisFacts.length).toBeGreaterThanOrEqual(1);

      // Track value entity for cleanup
      const valueUid = Number(valueFacts[0].rh_object_uid);
      createdEntityUids.push(valueUid);
    });
  });

  // =====================================================================
  // createEvent round-trip
  // =====================================================================

  describe('createEvent → hydrated occurrence model', () => {
    it('should return resolved entity with participants and period matching PG data', async () => {
      if (!servicesReady) return;

      // Find occurrence kind
      const OCCURRENCE_UID = 193671;
      const kindRows = await pgPool.query(
        `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = $1 LIMIT 1`,
        [OCCURRENCE_UID],
      );
      const occurrenceKindUid = kindRows.rows.length > 0 ? Number(kindRows.rows[0].lh_object_uid) : OCCURRENCE_UID;

      // Find a participant
      const participantRows = await pgPool.query(
        `SELECT DISTINCT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = 730044 LIMIT 1`,
      );
      const participantUid = participantRows.rows.length > 0 ? Number(participantRows.rows[0].lh_object_uid) : undefined;

      const eventName = uniqueName('TestEvent');
      const startTime = String(Date.now());
      const endTime = String(Date.now() + 3600000);

      const ctx = buildContext(0, OCCURRENCE_UID, {
        name: eventName,
        kindUid: occurrenceKindUid,
        participants: participantUid ? [participantUid] : undefined,
        startTime,
        endTime,
      });

      const resolved = await executeAndResolve(createEventMethod.definition, ctx);

      expect(resolved.type).toBe('resolved');
      if (resolved.type !== 'resolved') return;

      expect(resolved.entities).toHaveLength(1);
      const entity = resolved.entities[0];
      expect(entity.quintType).toBe(QuintessentialType.OCCURRENCE);
      expect(entity.nature).toBe(EntityNature.INDIVIDUAL);

      createdEntityUids.push(entity.uid);
      createdFactUids.push(...(resolved.raw.createdFacts || []));

      // Verify PG: classification fact
      const classFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [entity.uid],
      );
      expect(classFacts).toHaveLength(1);

      // Verify PG: period fact (4872)
      const periodFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4872',
        [entity.uid],
      );
      expect(periodFacts).toHaveLength(1);
      const periodUid = Number(periodFacts[0].rh_object_uid);
      createdEntityUids.push(periodUid);

      // Verify PG: start/end points
      const startFacts = await queryFacts('lh_object_uid = $1 AND rel_type_uid = 1384', [periodUid]);
      expect(startFacts).toHaveLength(1);
      createdEntityUids.push(Number(startFacts[0].rh_object_uid));
      const endFacts = await queryFacts('lh_object_uid = $1 AND rel_type_uid = 1281', [periodUid]);
      expect(endFacts).toHaveLength(1);
      createdEntityUids.push(Number(endFacts[0].rh_object_uid));

      // Verify PG: participant fact (5644) if we had a participant
      if (participantUid) {
        const participantFacts = await queryFacts(
          'lh_object_uid = $1 AND rel_type_uid = 5644',
          [entity.uid],
        );
        expect(participantFacts).toHaveLength(1);
      }

      // Verify hydrated model has period
      expect(entity.model.period).toBeDefined();

      // Verify Redis: event entity facts cache
      const redisFacts = await redis.smembers(`rlc:entity:${entity.uid}:facts`);
      expect(redisFacts.length).toBeGreaterThanOrEqual(1);

      // Verify Redis: period entity facts cache
      const periodRedisFacts = await redis.smembers(`rlc:entity:${periodUid}:facts`);
      expect(periodRedisFacts.length).toBeGreaterThanOrEqual(1);
    });
  });

  // =====================================================================
  // createKind round-trip
  // =====================================================================

  describe('createKind → hydrated kind model', () => {
    it('should return resolved kind with name matching PG data', async () => {
      if (!servicesReady) return;

      const kindName = uniqueName('TestKind');
      const createKindMethod = createKindMethods[0]; // Physical Object

      const ctx = buildContext(0, PHYSICAL_OBJECT_UID, {
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
        supertypeName: 'physical object',
        description: 'A test kind for E2E',
      });

      const resolved = await executeAndResolve(createKindMethod.definition, ctx);

      expect(resolved.type).toBe('resolved');
      if (resolved.type !== 'resolved') return;

      expect(resolved.entities).toHaveLength(1);
      const entity = resolved.entities[0];
      expect(entity.nature).toBe(EntityNature.KIND);
      expect(entity.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);

      createdEntityUids.push(entity.uid);
      createdFactUids.push(...(resolved.raw.createdFacts || []));

      // Verify PG: specialization fact (1146)
      const specFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1146',
        [entity.uid],
      );
      expect(specFacts).toHaveLength(1);
      expect(Number(specFacts[0].rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);
      expect(specFacts[0].lh_object_name).toBe(kindName);

      // Verify hydrated model has name
      expect(entity.model.name).toBeDefined();

      // Verify Redis: lineage should be buildable (entity has specialization fact)
      const redisFacts = await redis.smembers(`rlc:entity:${entity.uid}:facts`);
      expect(redisFacts.length).toBeGreaterThanOrEqual(1);
    });
  });

  // =====================================================================
  // Type detection across quintessential types
  // =====================================================================

  describe('type detection across quintessential types', () => {
    it('should correctly detect Physical Object individual', async () => {
      if (!servicesReady) return;

      // instanceUid is a known Physical Object individual
      const detection = await typeDetector.detect(instanceUid);
      expect(detection.kind).toBe('entity');
      if (detection.kind !== 'entity') return;
      expect(detection.nature).toBe(EntityNature.INDIVIDUAL);
      expect(detection.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);

      // Cross-reference: PG has classification (1225) for this entity
      const classFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1225',
        [instanceUid],
      );
      expect(classFacts.length).toBeGreaterThanOrEqual(1);

      // Cross-reference: Redis lineage of its kind should include 730044
      const kindUid = Number(classFacts[0].rh_object_uid);
      const lineage = await cacheService.lineageOf(kindUid);
      expect([kindUid, ...lineage]).toContain(PHYSICAL_OBJECT_UID);
    });

    it('should correctly detect Physical Object kind', async () => {
      if (!servicesReady) return;

      // Find a kind that specializes Physical Object
      const kindRows = await pgPool.query(
        `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = $1 LIMIT 1`,
        [PHYSICAL_OBJECT_UID],
      );
      if (kindRows.rows.length === 0) return;
      const kindUid = Number(kindRows.rows[0].lh_object_uid);

      const detection = await typeDetector.detect(kindUid);
      expect(detection.kind).toBe('entity');
      if (detection.kind !== 'entity') return;
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);
    });

    it('should correctly detect Aspect kind if one exists', async () => {
      if (!servicesReady) return;

      const aspectKindRows = await pgPool.query(
        `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = 790229 LIMIT 1`,
      );
      if (aspectKindRows.rows.length === 0) return;
      const aspectKindUid = Number(aspectKindRows.rows[0].lh_object_uid);

      const detection = await typeDetector.detect(aspectKindUid);
      expect(detection.kind).toBe('entity');
      if (detection.kind !== 'entity') return;
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.ASPECT);
    });
  });

  // =====================================================================
  // Deletion method passthrough
  // =====================================================================

  describe('deletion method passthrough', () => {
    it('should return passthrough for removeAspect (no return statement)', async () => {
      if (!servicesReady) return;

      // First create an aspect to remove
      const aspectKindRows = await pgPool.query(
        `SELECT lh_object_uid, lh_object_name FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = 790229 LIMIT 1`,
      );
      if (aspectKindRows.rows.length === 0) return;
      const aspectKindUid = Number(aspectKindRows.rows[0].lh_object_uid);
      const aspectKindName = aspectKindRows.rows[0].lh_object_name;

      // Get entity name
      const entityNames = await gellishBaseService.getNames(instanceUid);
      const entityName = entityNames[0] || 'TestEntity';

      // Create aspect
      const createCtx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, {
        entityUid: instanceUid,
        entityName,
        aspectKindUid,
        aspectKindName,
        valueStr: '99',
        scalarKind: 928234,
        scalarKindName: 'rational number 2 dec',
      });
      const createResult = await interpreter.execute(addQuantitativeAspectMethod.definition, createCtx);
      const aspectUid = createResult.entityUid!;
      createdEntityUids.push(aspectUid);
      createdFactUids.push(...(createResult.createdFacts || []));

      // Find the 1727 fact linking entity → aspect
      const aspectFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1727 AND rh_object_uid = $2',
        [instanceUid, aspectUid],
      );
      expect(aspectFacts).toHaveLength(1);
      const factUid = Number(aspectFacts[0].fact_uid);

      // Remove aspect via resolution
      const removeCtx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, {
        factUid,
        aspectUid,
      });
      const resolved = await executeAndResolve(removeAspectMethod.definition, removeCtx);

      // Should be passthrough (removeAspect has no return statement)
      expect(resolved.type).toBe('passthrough');
      if (resolved.type !== 'passthrough') return;

      expect(resolved.raw.deletedFacts).toBeDefined();
      expect(resolved.raw.deletedFacts!.length).toBeGreaterThanOrEqual(1);

      // Verify PG: 1727 fact deleted
      const afterFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1727 AND rh_object_uid = $2',
        [instanceUid, aspectUid],
      );
      expect(afterFacts).toHaveLength(0);

      // Verify Redis: entity facts cache should no longer contain the deleted fact
      const redisFacts = await redis.smembers(`rlc:entity:${instanceUid}:facts`);
      expect(redisFacts).not.toContain(String(factUid));
    });
  });

  // =====================================================================
  // Relation method → fact envelope
  // =====================================================================

  describe('relation method fact envelope', () => {
    it('should return resolved fact envelope for connect with LH/rel/RH matching PG', async () => {
      if (!servicesReady) return;

      // Find a second Physical Object individual to connect to
      const targetRows = await pgPool.query(
        `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 AND lh_object_uid != $2 LIMIT 1`,
        [PHYSICAL_OBJECT_UID, instanceUid],
      );
      if (targetRows.rows.length === 0) return;
      const targetUid = Number(targetRows.rows[0].lh_object_uid);

      // Get names for both entities
      const instanceNames = await gellishBaseService.getNames(instanceUid);
      const targetNames = await gellishBaseService.getNames(targetUid);

      const ctx = buildContext(instanceUid, PHYSICAL_OBJECT_UID, {
        entityUid: instanceUid,
        entityName: instanceNames[0] || 'Entity',
        targetUid,
        targetName: targetNames[0] || 'Target',
      });

      const resolved = await executeAndResolve(connectMethod.definition, ctx);

      expect(resolved.type).toBe('resolved');
      if (resolved.type !== 'resolved') return;

      // Should have a fact envelope, not entity
      expect(resolved.facts).toHaveLength(1);
      expect(resolved.entities).toHaveLength(0);

      const factEnvelope = resolved.facts[0];
      expect(factEnvelope._factUid).toBeDefined();
      expect(factEnvelope.lh._uid).toBe(instanceUid);
      expect(factEnvelope.rel._uid).toBe(1487);
      expect(factEnvelope.rh._uid).toBe(targetUid);

      createdFactUids.push(factEnvelope._factUid);

      // Verify PG: connection fact exists with correct relation
      const connectionFact = await queryFacts('fact_uid = $1', [factEnvelope._factUid]);
      expect(connectionFact).toHaveLength(1);
      expect(Number(connectionFact[0].rel_type_uid)).toBe(1487);
      expect(Number(connectionFact[0].lh_object_uid)).toBe(instanceUid);
      expect(Number(connectionFact[0].rh_object_uid)).toBe(targetUid);

      // Verify fact envelope names match PG row
      expect(factEnvelope.lh.name).toBe(connectionFact[0].lh_object_name);
      expect(factEnvelope.rh.name).toBe(connectionFact[0].rh_object_name);

      // Verify Redis: entity facts cache includes new fact
      const redisFacts = await redis.smembers(`rlc:entity:${instanceUid}:facts`);
      expect(redisFacts).toContain(String(factEnvelope._factUid));
    });

    it('should return resolved fact envelope for addInvolvement with occurrence/object/rel context', async () => {
      if (!servicesReady) return;

      // Find an occurrence individual
      const OCCURRENCE_UID = 193671;
      const occurrenceRows = await pgPool.query(
        `SELECT lh_object_uid, lh_object_name FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid IN (SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND rh_object_uid = $1) LIMIT 1`,
        [OCCURRENCE_UID],
      );
      if (occurrenceRows.rows.length === 0) {
        // Try direct classification
        const directRows = await pgPool.query(
          `SELECT lh_object_uid, lh_object_name FROM facts WHERE rel_type_uid = 1225 AND rh_object_uid = $1 LIMIT 1`,
          [OCCURRENCE_UID],
        );
        if (directRows.rows.length === 0) return;
        occurrenceRows.rows = directRows.rows;
      }
      const occurrenceUid = Number(occurrenceRows.rows[0].lh_object_uid);
      const occurrenceName = occurrenceRows.rows[0].lh_object_name;

      const ctx = buildContext(occurrenceUid, OCCURRENCE_UID, {
        entityUid: occurrenceUid,
        entityName: occurrenceName,
        objectUid: instanceUid,
        objectName: 'Test Participant',
        involvementRelUid: 5644,
      });

      const resolved = await executeAndResolve(addInvolvementOccurrenceMethod.definition, ctx);

      expect(resolved.type).toBe('resolved');
      if (resolved.type !== 'resolved') return;

      expect(resolved.facts).toHaveLength(1);
      const factEnvelope = resolved.facts[0];
      expect(factEnvelope.rel._uid).toBe(5644); // involvement relation
      expect(factEnvelope.lh._uid).toBe(occurrenceUid);
      expect(factEnvelope.rh._uid).toBe(instanceUid);

      createdFactUids.push(factEnvelope._factUid);

      // Verify PG
      const pgFact = await queryFacts('fact_uid = $1', [factEnvelope._factUid]);
      expect(pgFact).toHaveLength(1);
      expect(Number(pgFact[0].rel_type_uid)).toBe(5644);
    });
  });
});
