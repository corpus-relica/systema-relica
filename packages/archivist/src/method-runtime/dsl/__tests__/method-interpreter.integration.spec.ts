import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { MethodInterpreterService } from '../method-interpreter.service';
import { MethodContext, MethodDefinition } from '../../method-runtime.types';
import { MethodRegistry } from '../../method-registry';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { CacheService } from '../../../cache/cache.service';

/**
 * Integration tests for the method interpreter against a live PostgreSQL instance.
 *
 * Requires running services (via scripts/start-all-services.sh):
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *
 * Uses GraphServicePg for raw SQL (seeding, querying, cleanup).
 * Builds a MethodContext that uses the real graphService for query execution
 * and real deleteFact via direct SQL, while using lightweight stubs for
 * services not exercised by the tested constructs.
 *
 * Tests seed temporary data with high UIDs (19xx range) and clean up after.
 */
describe('MethodInterpreterService — live integration', () => {
  let testingModule: TestingModule;
  let graphService: GraphServicePg;
  let registry: MethodRegistry;
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

  const POINT_IN_TIME_KIND_UID = 550023;
  const PERIOD_IN_TIME_KIND_UID = 2064;

  let findOrCreatePointDsl: string;
  let openPeriodDsl: string;
  let closePeriodDsl: string;

  // Use high UIDs to avoid collisions with real data
  const testSuffix = Date.now() % 1000000;
  const TEST_ENTITY_A = 1900000001 + testSuffix;
  const TEST_ENTITY_B = 1900000002 + testSuffix;
  const TEST_ENTITY_C = 1900000003 + testSuffix;
  const TEST_KIND = 1900000010 + testSuffix;
  const TEST_COLLECTION = 1900000020 + testSuffix;
  const TEST_COLLECTION_2 = 1900000021 + testSuffix;

  // Track all seeded facts and entities for cleanup
  const seededFactUids: number[] = [];
  const seededEntityUids: number[] = [
    TEST_ENTITY_A, TEST_ENTITY_B, TEST_ENTITY_C, TEST_KIND,
  ];

  let factUidCounter = 1990000000 + testSuffix;
  const nextFactUid = () => ++factUidCounter;

  /** Insert a minimal fact row for testing. */
  const seedFact = async (opts: {
    factUid: number;
    lhUid: number;
    lhName: string;
    relTypeUid: number;
    relTypeName: string;
    rhUid: number;
    rhName: string;
    collectionUid: number;
  }) => {
    await graphService.execQuery(
      `INSERT INTO facts (
        fact_uid, lh_object_uid, lh_object_name,
        rel_type_uid, rel_type_name,
        rh_object_uid, rh_object_name,
        collection_uid, collection_name,
        language_uid, language,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW()
      )
      ON CONFLICT (fact_uid) DO NOTHING`,
      [
        opts.factUid,
        opts.lhUid, opts.lhName,
        opts.relTypeUid, opts.relTypeName,
        opts.rhUid, opts.rhName,
        opts.collectionUid, 'Test Collection',
        910066, 'English',
      ],
    );
    seededFactUids.push(opts.factUid);
  };

  /** Check if a fact exists by UID. */
  const factExists = async (factUid: number): Promise<boolean> => {
    const rows = await graphService.execQuery(
      'SELECT 1 FROM facts WHERE fact_uid = $1',
      [factUid],
    );
    return rows.length > 0;
  };

  /**
   * Build a MethodContext with a real graphService (for query execution)
   * and a real deleteFact (via SQL). Other services are stubbed.
   */
  const buildContext = (
    params: Record<string, unknown>,
    visibleCollections: number[] = [TEST_COLLECTION],
  ): MethodContext => {
    // Real deleteFact: executes actual SQL DELETE
    const realDeleteFact = async (uid: number) => {
      const exists = await factExists(uid);
      if (!exists) return false;

      await graphService.execQuery(
        'DELETE FROM facts WHERE fact_uid = $1',
        [uid],
      );
      return { result: 'success', uid, deletedFact: { fact_uid: uid } };
    };

    return {
      factService: {
        deleteFact: realDeleteFact,
        submitBinaryFacts: jest.fn().mockResolvedValue({ facts: [] }),
      } as any,
      gellishBaseService: {
        getNames: jest.fn().mockResolvedValue(['test']),
        findEntityByClassificationAndName: jest.fn().mockResolvedValue(undefined),
      } as any,
      conceptService: {
        deleteEntity: jest.fn().mockResolvedValue({ result: 'success', deletedFacts: [] }),
      } as any,
      cacheService: {} as any,
      graphService: graphService as any,
      entityUid: TEST_ENTITY_A,
      kindUid: TEST_KIND,
      visibleCollections,
      defaultCollectionId: undefined,
      collectionUid: undefined,
      params,
    };
  };

  beforeAll(async () => {
    testingModule = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true })],
      providers: [
        GraphServicePg,
        { provide: CacheService, useValue: {} },
        GellishBaseService,
        GellishToSQLConverter,
        QueryResultProcessor,
        QueryService,
        MethodInterpreterService,
      ],
    }).compile();

    graphService = testingModule.get(GraphServicePg);
    interpreter = testingModule.get(MethodInterpreterService);
    registry = new MethodRegistry(graphService);

    try {
      await graphService.execQuery('SELECT 1 AS health_check');

      const [focpDef, opDef, cpDef] = await Promise.all([
        registry.lookup(POINT_IN_TIME_KIND_UID, 'findOrCreatePoint'),
        registry.lookup(PERIOD_IN_TIME_KIND_UID, 'openPeriod'),
        registry.lookup(PERIOD_IN_TIME_KIND_UID, 'closePeriod'),
      ]);
      if (focpDef) findOrCreatePointDsl = focpDef.definition;
      if (opDef) openPeriodDsl = opDef.definition;
      if (cpDef) closePeriodDsl = cpDef.definition;
    } catch (error) {
      environmentReady = false;
      console.warn(
        'Skipping integration tests: PostgreSQL unavailable.',
        error.message,
      );
    }
  }, 15000);

  afterAll(async () => {
    if (environmentReady) {
      // Clean up all seeded facts
      for (const uid of seededFactUids) {
        try {
          await graphService.execQuery('DELETE FROM facts WHERE fact_uid = $1', [uid]);
        } catch { /* ignore */ }
      }
      // Clean up any facts involving test entities
      for (const uid of seededEntityUids) {
        try {
          await graphService.execQuery(
            'DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1',
            [uid],
          );
        } catch { /* ignore */ }
      }
    }
    if (testingModule) {
      await testingModule.close();
    }
  }, 15000);

  // =====================================================================
  // Deprecate integration
  // =====================================================================

  describe('deprecate integration', () => {
    it('should deprecate (delete) a seeded fact via the DSL', async () => {
      if (!environmentReady) return;

      const testFactUid = nextFactUid();
      await seedFact({
        factUid: testFactUid,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 1225, relTypeName: 'is classified as a',
        rhUid: TEST_KIND, rhName: 'Test Kind',
        collectionUid: TEST_COLLECTION,
      });
      expect(await factExists(testFactUid)).toBe(true);

      const definition = 'deprecate: $factUid';
      const ctx = buildContext({ factUid: testFactUid });

      const result = await interpreter.execute(definition, ctx);

      expect(result.deletedFacts).toEqual([testFactUid]);
      expect(result.createdFacts).toEqual([]);
      expect(await factExists(testFactUid)).toBe(false);
    });

    it('should throw when deprecating a non-existent fact UID', async () => {
      if (!environmentReady) return;

      const nonExistentUid = 1999999999;
      expect(await factExists(nonExistentUid)).toBe(false);

      const definition = 'deprecate: $factUid';
      const ctx = buildContext({ factUid: nonExistentUid });

      await expect(
        interpreter.execute(definition, ctx),
      ).rejects.toThrow(/not found for deprecation/);
    });
  });

  // =====================================================================
  // Query integration — live PostgreSQL
  // =====================================================================

  describe('query integration', () => {
    let queryFactA: number;
    let queryFactB: number;
    let queryFactC: number;

    beforeAll(async () => {
      if (!environmentReady) return;

      // Seed:
      //   Entity A --1260 (has as part)--> Entity B   (in TEST_COLLECTION)
      //   Entity A --1260 (has as part)--> Entity C   (in TEST_COLLECTION)
      //   Entity A --1225 (classified as)--> Test Kind (in TEST_COLLECTION_2)
      queryFactA = nextFactUid();
      queryFactB = nextFactUid();
      queryFactC = nextFactUid();

      await seedFact({
        factUid: queryFactA,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 1260, relTypeName: 'has as part',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: queryFactB,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 1260, relTypeName: 'has as part',
        rhUid: TEST_ENTITY_C, rhName: 'Test Entity C',
        collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: queryFactC,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 1225, relTypeName: 'is classified as a',
        rhUid: TEST_KIND, rhName: 'Test Kind',
        collectionUid: TEST_COLLECTION_2,
      });
    });

    it('should query facts with rh wildcard and bind matching entity UIDs', async () => {
      if (!environmentReady) return;

      // "Find all parts of Entity A": Entity A > 1260 > *
      const definition = [
        'let $entityRef = $entityUid.$entityName',
        'let $parts = query: $entityRef > 1260 > *',
        'deprecate: $dummyFact',
      ].join('\n');

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5000, relTypeName: 'test relation',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        entityName: 'Test Entity A',
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      // Verify query results contain Entity B and Entity C
      expect(result.queryResults).toBeDefined();
      const parts = (result.queryResults as any)['$parts'];
      expect(parts).toHaveLength(2);

      const partUids = parts.map((p: any) => p.uid).sort();
      expect(partUids).toEqual([TEST_ENTITY_B, TEST_ENTITY_C].sort());

      // Each item should have a factUid
      const factUids = parts.map((p: any) => p.factUid).sort();
      expect(factUids).toEqual([queryFactA, queryFactB].sort());

      // Each item should have a name
      for (const part of parts) {
        expect(part.name).toBeTruthy();
      }
    });

    it('should query facts with lh wildcard and bind matching entity UIDs', async () => {
      if (!environmentReady) return;

      // "Find all entities that have Entity B as a part": * > 1260 > Entity B
      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5001, relTypeName: 'test relation 2',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $parents = query: * > 1260 > $targetUid',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        targetUid: TEST_ENTITY_B,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      const parents = (result.queryResults as any)['$parents'];
      expect(parents.length).toBeGreaterThanOrEqual(1);

      // Entity A should appear (it has Entity B as part)
      const parentUids = parents.map((p: any) => p.uid);
      expect(parentUids).toContain(TEST_ENTITY_A);
    });

    it('should return empty array when query matches no facts', async () => {
      if (!environmentReady) return;

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5002, relTypeName: 'test relation 3',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      // Query with a relation type that has no matching facts
      const definition = [
        'let $results = query: $entityUid > 99999 > *',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      const results = (result.queryResults as any)['$results'];
      expect(results).toEqual([]);
    });

    it('should respect collection scoping — exclude facts in non-visible collections', async () => {
      if (!environmentReady) return;

      // queryFactC: Entity A --1225--> Test Kind is in TEST_COLLECTION_2
      // With only TEST_COLLECTION visible, the 1225 fact should be excluded
      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5003, relTypeName: 'test relation 4',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $kinds = query: $entityUid > 1225 > *',
        'deprecate: $dummyFact',
      ].join('\n');

      // Only TEST_COLLECTION visible — 1225 fact in TEST_COLLECTION_2 excluded
      const ctx = buildContext(
        { entityUid: TEST_ENTITY_A, dummyFact: sacrificialFact },
        [TEST_COLLECTION],
      );

      const result = await interpreter.execute(definition, ctx);
      const kinds = (result.queryResults as any)['$kinds'];

      const kindUids = kinds.map((k: any) => k.uid);
      expect(kindUids).not.toContain(TEST_KIND);
    });

    it('should include facts when their collection is in visibleCollections', async () => {
      if (!environmentReady) return;

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5004, relTypeName: 'test relation 5',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $kinds = query: $entityUid > 1225 > *',
        'deprecate: $dummyFact',
      ].join('\n');

      // Both collections visible — 1225 fact should appear
      const ctx = buildContext(
        { entityUid: TEST_ENTITY_A, dummyFact: sacrificialFact },
        [TEST_COLLECTION, TEST_COLLECTION_2],
      );

      const result = await interpreter.execute(definition, ctx);
      const kinds = (result.queryResults as any)['$kinds'];

      const kindUids = kinds.map((k: any) => k.uid);
      expect(kindUids).toContain(TEST_KIND);
    });
  });

  // =====================================================================
  // Guard integration — live PostgreSQL
  // =====================================================================

  describe('guard integration', () => {
    let guardFact: number;

    beforeAll(async () => {
      if (!environmentReady) return;

      // Seed: Entity A --1487 (is located at)--> Entity B (in TEST_COLLECTION)
      guardFact = nextFactUid();
      await seedFact({
        factUid: guardFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 1487, relTypeName: 'is located at',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });
    });

    it('should execute steps when guard passes (query has results)', async () => {
      if (!environmentReady) return;

      // Query finds the 1487 fact → guard passes → deprecate runs
      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5010, relTypeName: 'guard test rel',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $locations = query: $entityUid > 1487 > *',
        'guard: $locations exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual([sacrificialFact]);
      expect(await factExists(sacrificialFact)).toBe(false);
    });

    it('should skip steps when guard fails (query has no results)', async () => {
      if (!environmentReady) return;

      // Query for rel 99999 finds nothing → guard fails → deprecate skipped
      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5011, relTypeName: 'guard test rel 2',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $missing = query: $entityUid > 99999 > *',
        'guard: $missing exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      // The sacrificial fact should still exist (deprecate was skipped)
      expect(await factExists(sacrificialFact)).toBe(true);
    });

    it('should deprecate old fact only when guard passes (guard + deprecate combo)', async () => {
      if (!environmentReady) return;

      // Seed a "state" fact that we want to conditionally deprecate
      const stateFact = nextFactUid();
      await seedFact({
        factUid: stateFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 6100, relTypeName: 'has as state',
        rhUid: TEST_ENTITY_C, rhName: 'Old State',
        collectionUid: TEST_COLLECTION,
      });
      expect(await factExists(stateFact)).toBe(true);

      // Pattern: query for state → guard → deprecate the state fact
      const definition = [
        'let $oldStates = query: $entityUid > 6100 > *',
        'guard: $oldStates exists',
        'deprecate: $stateFactUid',
      ].join('\n');

      // Case 1: Guard passes — state exists, deprecate runs
      const ctx1 = buildContext({
        entityUid: TEST_ENTITY_A,
        stateFactUid: stateFact,
      });

      const result1 = await interpreter.execute(definition, ctx1);
      expect(result1.guardSkipped).toBeUndefined();
      expect(result1.deletedFacts).toEqual([stateFact]);
      expect(await factExists(stateFact)).toBe(false);

      // Case 2: Guard fails — state was already deleted, query returns empty
      const anotherFact = nextFactUid();
      await seedFact({
        factUid: anotherFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5012, relTypeName: 'guard test rel 3',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const ctx2 = buildContext({
        entityUid: TEST_ENTITY_A,
        stateFactUid: anotherFact, // This fact exists but guard checks rel 6100
      });

      const result2 = await interpreter.execute(definition, ctx2);
      expect(result2.guardSkipped).toBe(true);
      expect(result2.deletedFacts).toEqual([]);
      // anotherFact should still exist (deprecate was skipped)
      expect(await factExists(anotherFact)).toBe(true);
    });
  });

  // =====================================================================
  // not_exists guard integration — live PostgreSQL
  // =====================================================================

  describe('not_exists guard integration', () => {
    it('should execute steps when not_exists guard passes (query has no results)', async () => {
      if (!environmentReady) return;

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5013, relTypeName: 'not_exists test rel',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      // Query for rel 99999 finds nothing → not_exists passes → deprecate runs
      const definition = [
        'let $missing = query: $entityUid > 99999 > *',
        'guard: $missing not_exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual([sacrificialFact]);
      expect(await factExists(sacrificialFact)).toBe(false);
    });

    it('should skip steps when not_exists guard fails (query has results)', async () => {
      if (!environmentReady) return;

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5014, relTypeName: 'not_exists test rel 2',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      // Query for rel 1487 finds the seeded fact → not_exists fails → skip
      const definition = [
        'let $locations = query: $entityUid > 1487 > *',
        'guard: $locations not_exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });

      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(await factExists(sacrificialFact)).toBe(true);
    });
  });

  // =====================================================================
  // for_each integration — live PostgreSQL
  // =====================================================================

  describe('for_each integration', () => {
    it('should deprecate all queried facts via for_each + deprecate', async () => {
      if (!environmentReady) return;

      // Seed 3 facts: Entity A --7700--> Entity B, C, and Kind
      const factUids: number[] = [];
      const targets = [
        { uid: TEST_ENTITY_B, name: 'Test Entity B' },
        { uid: TEST_ENTITY_C, name: 'Test Entity C' },
        { uid: TEST_KIND, name: 'Test Kind' },
      ];
      for (const target of targets) {
        const fuid = nextFactUid();
        factUids.push(fuid);
        await seedFact({
          factUid: fuid,
          lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
          relTypeUid: 7700, relTypeName: 'for_each test rel',
          rhUid: target.uid, rhName: target.name,
          collectionUid: TEST_COLLECTION,
        });
      }

      // Verify all 3 facts exist
      for (const fuid of factUids) {
        expect(await factExists(fuid)).toBe(true);
      }

      // DSL: query the 3 facts, then for_each deprecate
      const definition = [
        'let [$fuid, $entity] = query: $entityUid > 7700 > *',
        'for_each $f, $e in $fuid, $entity:',
        '  deprecate: $f',
      ].join('\n');

      const ctx = buildContext({ entityUid: TEST_ENTITY_A });
      const result = await interpreter.execute(definition, ctx);

      // Verify all 3 facts were deprecated
      expect(result.deletedFacts).toHaveLength(3);
      for (const fuid of factUids) {
        expect(result.deletedFacts).toContain(fuid);
        expect(await factExists(fuid)).toBe(false);
      }
    });

    it('should create a fact per item via for_each + fact step', async () => {
      if (!environmentReady) return;

      // Seed 3 "participant" facts: Entity A --7701--> B, C, Kind
      const participantFacts: number[] = [];
      const participants = [
        { uid: TEST_ENTITY_B, name: 'Test Entity B' },
        { uid: TEST_ENTITY_C, name: 'Test Entity C' },
        { uid: TEST_KIND, name: 'Test Kind' },
      ];
      for (const p of participants) {
        const fuid = nextFactUid();
        participantFacts.push(fuid);
        await seedFact({
          factUid: fuid,
          lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
          relTypeUid: 7701, relTypeName: 'for_each participant rel',
          rhUid: p.uid, rhName: p.name,
          collectionUid: TEST_COLLECTION,
        });
      }

      // DSL: query participants, for_each create a rel-7702 fact from participant to Entity A
      const definition = [
        'let $eventRef = $entityUid.$entityName',
        'let [$fuid, $participant] = query: $entityUid > 7701 > *',
        'for_each $f, $p in $fuid, $participant:',
        '  $p > 7702 > $eventRef',
      ].join('\n');

      const ctx = buildContext({ entityUid: TEST_ENTITY_A });

      // Mock submitBinaryFacts for fact creation (integration test for query + iteration,
      // not for submitBinaryFacts itself)
      let createdFactCount = 0;
      let factCounter = 1999900000 + testSuffix;
      (ctx.factService.submitBinaryFacts as jest.Mock).mockImplementation(async (facts: any[]) => {
        createdFactCount += facts.length;
        return {
          facts: facts.map((f: any) => ({
            ...f,
            fact_uid: ++factCounter,
          })),
        };
      });

      const result = await interpreter.execute(definition, ctx);

      // Verify exactly 3 facts were created (one per participant)
      expect(result.createdFacts).toHaveLength(3);
      expect(createdFactCount).toBe(3);

      // Verify each submitBinaryFacts call used a participant's uid
      const calls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      const lhUids = calls.map((c: any) => c[0][0].lh_object_uid).sort();
      expect(lhUids).toEqual([TEST_ENTITY_B, TEST_ENTITY_C, TEST_KIND].sort());

      // Clean up the participant seed facts
      for (const fuid of participantFacts) {
        await graphService.execQuery('DELETE FROM facts WHERE fact_uid = $1', [fuid]);
      }
    });

    it('should do nothing on empty query result (no error)', async () => {
      if (!environmentReady) return;

      // Query for a relation type that has no matching facts
      const definition = [
        'let [$fuid, $entity] = query: $entityUid > 99998 > *',
        'for_each $f, $e in $fuid, $entity:',
        '  deprecate: $f',
      ].join('\n');

      const ctx = buildContext({ entityUid: TEST_ENTITY_A });
      const result = await interpreter.execute(definition, ctx);

      expect(result.deletedFacts).toEqual([]);
      expect(result.createdFacts).toEqual([]);
      // No errors thrown
    });
  });

  // =====================================================================
  // first() binding integration — live PostgreSQL
  // =====================================================================

  describe('first() binding integration', () => {
    it('should extract first query result and use it in a subsequent deprecate', async () => {
      if (!environmentReady) return;

      // Seed two facts: Entity A --8800--> Entity B and Entity C
      const fact1 = nextFactUid();
      const fact2 = nextFactUid();
      await seedFact({
        factUid: fact1,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8800, relTypeName: 'first() test rel',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: fact2,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8800, relTypeName: 'first() test rel',
        rhUid: TEST_ENTITY_C, rhName: 'Test Entity C',
        collectionUid: TEST_COLLECTION,
      });

      // Seed a sacrificial fact whose UID equals the first query result's factUid
      // Instead, use a destructured query to get fact UIDs, then deprecate the first
      const definition = [
        'let [$factUids, $entities] = query: $entityUid > 8800 > *',
        'let $firstFact = first($factUids)',
        'guard: $firstFact exists',
        'deprecate: $firstFact',
      ].join('\n');

      const ctx = buildContext({ entityUid: TEST_ENTITY_A });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toHaveLength(1);
      // One of the two facts should be deleted
      const deletedUid = result.deletedFacts![0];
      expect([fact1, fact2]).toContain(deletedUid);
      expect(await factExists(deletedUid)).toBe(false);
    });

    it('should skip guard when first() source is empty (no matching facts)', async () => {
      if (!environmentReady) return;

      // Seed a sacrificial fact to verify it's NOT deleted
      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5015, relTypeName: 'first() guard test',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      // Query for rel 99998 finds nothing → first() leaves ref absent → guard skips
      const definition = [
        'let $q = query: $entityUid > 99998 > *',
        'let $head = first($q)',
        'guard: $head exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(await factExists(sacrificialFact)).toBe(true);
    });

    it('should extract first entity from destructured query and expose via queryResults', async () => {
      if (!environmentReady) return;

      // Seed: Entity A --8801--> Entity B
      const seedFactUid = nextFactUid();
      await seedFact({
        factUid: seedFactUid,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8801, relTypeName: 'first() entity test',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      // Use first() on the entity array from a destructured query
      // Dummy deprecate just to have an executable step
      const dummyFact = nextFactUid();
      await seedFact({
        factUid: dummyFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5016, relTypeName: 'dummy',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let [$facts, $entities] = query: $entityUid > 8801 > *',
        'let $head = first($entities)',
        'guard: $head exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: dummyFact,
      });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual([dummyFact]);
    });
  });

  // =====================================================================
  // last() binding integration (#759)
  // =====================================================================

  describe('last() binding integration', () => {
    it('should extract last query result and use it in a subsequent deprecate', async () => {
      if (!environmentReady) return;

      const fact1 = nextFactUid();
      const fact2 = nextFactUid();
      await seedFact({
        factUid: fact1,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8810, relTypeName: 'last() test rel',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: fact2,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8810, relTypeName: 'last() test rel',
        rhUid: TEST_ENTITY_C, rhName: 'Test Entity C',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let [$factUids, $entities] = query: $entityUid > 8810 > *',
        'let $lastFact = last($factUids)',
        'guard: $lastFact exists',
        'deprecate: $lastFact',
      ].join('\n');

      const ctx = buildContext({ entityUid: TEST_ENTITY_A });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toHaveLength(1);
      const deletedUid = result.deletedFacts![0];
      expect([fact1, fact2]).toContain(deletedUid);
      expect(await factExists(deletedUid)).toBe(false);
    });

    it('should skip guard when last() source is empty (no matching facts)', async () => {
      if (!environmentReady) return;

      const sacrificialFact = nextFactUid();
      await seedFact({
        factUid: sacrificialFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5017, relTypeName: 'last() guard test',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let $q = query: $entityUid > 99997 > *',
        'let $tail = last($q)',
        'guard: $tail exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: sacrificialFact,
      });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(await factExists(sacrificialFact)).toBe(true);
    });

    it('should extract last entity from destructured query', async () => {
      if (!environmentReady) return;

      const seedFact1 = nextFactUid();
      const seedFact2 = nextFactUid();
      await seedFact({
        factUid: seedFact1,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8811, relTypeName: 'last() entity test',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: seedFact2,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 8811, relTypeName: 'last() entity test',
        rhUid: TEST_ENTITY_C, rhName: 'Test Entity C',
        collectionUid: TEST_COLLECTION,
      });

      const dummyFact = nextFactUid();
      await seedFact({
        factUid: dummyFact,
        lhUid: TEST_ENTITY_A, lhName: 'Test Entity A',
        relTypeUid: 5018, relTypeName: 'dummy',
        rhUid: TEST_ENTITY_B, rhName: 'Test Entity B',
        collectionUid: TEST_COLLECTION,
      });

      const definition = [
        'let [$facts, $entities] = query: $entityUid > 8811 > *',
        'let $tail = last($entities)',
        'guard: $tail exists',
        'deprecate: $dummyFact',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        dummyFact: dummyFact,
      });
      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual([dummyFact]);
    });
  });

  // =====================================================================
  // findOrCreatePoint interning integration (#725)
  // =====================================================================

  describe('findOrCreatePoint interning integration', () => {
    const POINT_IN_TIME_UID = 550023;
    const TIME_MS_UID = 1000000023;
    const TEST_EXISTING_POINT = 1900000050 + testSuffix;

    it('new point — if guard passes, 3 facts submitted (1225 + 1726 + 5025)', async () => {
      if (!environmentReady) return;

      // findEntityByClassificationAndName returns undefined → new entity
      const ctx = buildContext({
        valueMs: 1686581422000,
        unitUid: TIME_MS_UID,
        unitName: 'time in milliseconds',
      });
      (ctx.gellishBaseService.findEntityByClassificationAndName as jest.Mock)
        .mockResolvedValueOnce(undefined);

      const definition = findOrCreatePointDsl;
      const result = await interpreter.execute(definition, ctx);

      const submitCalls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      expect(submitCalls.length).toBe(1);
      const submittedFacts = submitCalls[0][0];
      expect(submittedFacts).toHaveLength(3);

      const relUids = submittedFacts.map((f: any) => f.rel_type_uid);
      expect(relUids).toContain(1225);
      expect(relUids).toContain(1726);
      expect(relUids).toContain(5025);

      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.point).toBeDefined();
    });

    it('reused point — existing 5025 fact found, if guard blocks, 0 facts submitted', async () => {
      if (!environmentReady) return;

      // Seed a 5025 fact for the existing point so the query finds it
      const existingValueFact = nextFactUid();
      const existingValueEntity = 1900000051 + testSuffix;
      seededEntityUids.push(TEST_EXISTING_POINT, existingValueEntity);
      await seedFact({
        factUid: existingValueFact,
        lhUid: TEST_EXISTING_POINT, lhName: '1686581422000·1000000023',
        relTypeUid: 5025, relTypeName: 'has as scale value',
        rhUid: existingValueEntity, rhName: '1686581422000',
        collectionUid: TEST_COLLECTION,
      });

      // findEntityByClassificationAndName returns existing UID → reuse
      const ctx = buildContext({
        valueMs: 1686581422000,
        unitUid: TIME_MS_UID,
        unitName: 'time in milliseconds',
      });
      (ctx.gellishBaseService.findEntityByClassificationAndName as jest.Mock)
        .mockResolvedValueOnce(TEST_EXISTING_POINT);

      const definition = findOrCreatePointDsl;
      const result = await interpreter.execute(definition, ctx);

      const submitCalls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      if (submitCalls.length > 0) {
        expect(submitCalls[0][0]).toHaveLength(0);
      }

      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.point).toBe(TEST_EXISTING_POINT);
    });

    it('different valueMs → different canonical names → findEntityByClassificationAndName called with different names', async () => {
      if (!environmentReady) return;

      const ctx1 = buildContext({
        valueMs: 1000,
        unitUid: TIME_MS_UID,
        unitName: 'ms',
      });
      (ctx1.gellishBaseService.findEntityByClassificationAndName as jest.Mock)
        .mockResolvedValueOnce(undefined);

      const definition = findOrCreatePointDsl;
      await interpreter.execute(definition, ctx1);

      const ctx2 = buildContext({
        valueMs: 2000,
        unitUid: TIME_MS_UID,
        unitName: 'ms',
      });
      (ctx2.gellishBaseService.findEntityByClassificationAndName as jest.Mock)
        .mockResolvedValueOnce(undefined);

      await interpreter.execute(definition, ctx2);

      const call1 = (ctx1.gellishBaseService.findEntityByClassificationAndName as jest.Mock).mock.calls[0];
      const call2 = (ctx2.gellishBaseService.findEntityByClassificationAndName as jest.Mock).mock.calls[0];

      // Both use classifyRelUid=1225, classifyUid=550023
      expect(call1[0]).toBe(1225);
      expect(call1[1]).toBe(POINT_IN_TIME_UID);
      expect(call2[0]).toBe(1225);
      expect(call2[1]).toBe(POINT_IN_TIME_UID);

      // Names differ by valueMs
      expect(call1[2]).toContain('1000');
      expect(call2[2]).toContain('2000');
      expect(call1[2]).not.toBe(call2[2]);
    });
  });

  // =====================================================================
  // openPeriod / closePeriod canonical period methods (#726)
  // =====================================================================

  describe('openPeriod / closePeriod integration', () => {
    const PERIOD_IN_TIME_UID = 2064;

    const TEST_PERIOD_UID = 1900000060 + testSuffix;
    const TEST_POINT_UID = 1900000061 + testSuffix;

    it('openPeriod — invoke: create + findOrCreatePoint, then wire 1384', async () => {
      if (!environmentReady) return;

      const ctx = buildContext({ beginMs: 1686581422000 });

      let invokeCallCount = 0;
      ctx.invokeMethod = jest.fn().mockImplementation(
        async (_entityUid: number, methodName: string) => {
          invokeCallCount++;
          if (methodName === 'create') {
            return {
              type: 'passthrough' as const,
              raw: { returnMap: { newEntity: TEST_PERIOD_UID }, createdFacts: [nextFactUid()] },
            };
          }
          if (methodName === 'findOrCreatePoint') {
            return {
              type: 'passthrough' as const,
              raw: { returnMap: { point: TEST_POINT_UID }, createdFacts: [nextFactUid(), nextFactUid(), nextFactUid()] },
            };
          }
          throw new Error(`Unexpected invoke: ${methodName}`);
        },
      );

      const definition = openPeriodDsl;
      const result = await interpreter.execute(definition, ctx);

      // Two invoke calls: create + findOrCreatePoint
      expect(invokeCallCount).toBe(2);
      const invokeMock = ctx.invokeMethod as jest.Mock;
      expect(invokeMock.mock.calls[0][1]).toBe('create');
      expect(invokeMock.mock.calls[1][1]).toBe('findOrCreatePoint');

      // findOrCreatePoint args: valueMs, unitUid, unitName
      const focpArgs = invokeMock.mock.calls[1][2];
      expect(focpArgs.valueMs).toBe(1686581422000);
      expect(focpArgs.unitUid).toBe(1000000023);
      expect(focpArgs.unitName).toBe('time in milliseconds');

      // Direct fact: period > 1384 > point
      const submitCalls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      expect(submitCalls.length).toBe(1);
      const submittedFacts = submitCalls[0][0];
      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].rel_type_uid).toBe(1384);
      expect(submittedFacts[0].lh_object_uid).toBe(TEST_PERIOD_UID);
      expect(submittedFacts[0].rh_object_uid).toBe(TEST_POINT_UID);

      // Returns the period UID
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.period).toBe(TEST_PERIOD_UID);

      // createdFacts includes nested invoke facts + the direct 1384 fact
      expect(result.createdFacts!.length).toBeGreaterThanOrEqual(4);
    });

    it('closePeriod — guard passes (no existing 1281), wires 1281', async () => {
      if (!environmentReady) return;

      // Period entity with NO existing 1281 fact → guard passes
      const periodUid = 1900000070 + testSuffix;
      seededEntityUids.push(periodUid);

      const ctx = buildContext({ endMs: 1686581500000 });
      ctx.entityUid = periodUid;
      ctx.kindUid = PERIOD_IN_TIME_UID;

      ctx.invokeMethod = jest.fn().mockImplementation(
        async (_entityUid: number, methodName: string) => {
          if (methodName === 'findOrCreatePoint') {
            return {
              type: 'passthrough' as const,
              raw: { returnMap: { point: TEST_POINT_UID }, createdFacts: [nextFactUid(), nextFactUid(), nextFactUid()] },
            };
          }
          throw new Error(`Unexpected invoke: ${methodName}`);
        },
      );

      const definition = closePeriodDsl;
      const result = await interpreter.execute(definition, ctx);

      // One invoke call: findOrCreatePoint
      expect((ctx.invokeMethod as jest.Mock).mock.calls.length).toBe(1);
      expect((ctx.invokeMethod as jest.Mock).mock.calls[0][1]).toBe('findOrCreatePoint');

      // Direct fact: periodRef > 1281 > endPoint
      const submitCalls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      expect(submitCalls.length).toBe(1);
      const submittedFacts = submitCalls[0][0];
      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].rel_type_uid).toBe(1281);
      expect(submittedFacts[0].lh_object_uid).toBe(periodUid);
      expect(submittedFacts[0].rh_object_uid).toBe(TEST_POINT_UID);

      // Returns the period UID (self)
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.periodRef).toBe(periodUid);
      expect(result.guardSkipped).toBeFalsy();
    });

    it('closePeriod — guard triggers on double-close (existing 1281 fact)', async () => {
      if (!environmentReady) return;

      // Seed a 1281 fact so the guard query finds it
      const periodUid = 1900000075 + testSuffix;
      const existingEndPoint = 1900000076 + testSuffix;
      seededEntityUids.push(periodUid, existingEndPoint);
      await seedFact({
        factUid: nextFactUid(),
        lhUid: periodUid, lhName: 'test period',
        relTypeUid: 1281, relTypeName: 'terminates at',
        rhUid: existingEndPoint, rhName: 'existing end point',
        collectionUid: TEST_COLLECTION,
      });

      const ctx = buildContext({ endMs: 1686581600000 });
      ctx.entityUid = periodUid;
      ctx.kindUid = PERIOD_IN_TIME_UID;

      // invokeMethod is called for findOrCreatePoint even when guard will skip
      // (Phase B resolves before step execution), but no facts should be written
      ctx.invokeMethod = jest.fn().mockImplementation(
        async (_entityUid: number, methodName: string) => {
          if (methodName === 'findOrCreatePoint') {
            return {
              type: 'passthrough' as const,
              raw: { returnMap: { point: existingEndPoint }, createdFacts: [] },
            };
          }
          throw new Error(`Unexpected invoke: ${methodName}`);
        },
      );

      const definition = closePeriodDsl;
      const result = await interpreter.execute(definition, ctx);

      // Guard skipped — no direct facts submitted
      expect(result.guardSkipped).toBe(true);
      const submitCalls = (ctx.factService.submitBinaryFacts as jest.Mock).mock.calls;
      if (submitCalls.length > 0) {
        expect(submitCalls[0][0]).toHaveLength(0);
      }
    });
  });

  // =====================================================================
  // GEL-routed query integration (#762)
  // =====================================================================

  describe('gelQuery integration (#762)', () => {
    const GEL_REL_A = 5448; // "has as state"
    const GEL_REL_B = 1199; // "has as next state"
    const GEL_STATE_1 = 1900000050 + testSuffix;
    const GEL_STATE_2 = 1900000051 + testSuffix;
    const GEL_STATE_3 = 1900000052 + testSuffix;

    beforeAll(async () => {
      if (!environmentReady) return;
      seededEntityUids.push(GEL_STATE_1, GEL_STATE_2, GEL_STATE_3);

      // Entity A has three states
      await seedFact({
        factUid: nextFactUid(), lhUid: TEST_ENTITY_A, lhName: 'Entity A',
        relTypeUid: GEL_REL_A, relTypeName: 'has as state',
        rhUid: GEL_STATE_1, rhName: 'State 1', collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: nextFactUid(), lhUid: TEST_ENTITY_A, lhName: 'Entity A',
        relTypeUid: GEL_REL_A, relTypeName: 'has as state',
        rhUid: GEL_STATE_2, rhName: 'State 2', collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: nextFactUid(), lhUid: TEST_ENTITY_A, lhName: 'Entity A',
        relTypeUid: GEL_REL_A, relTypeName: 'has as state',
        rhUid: GEL_STATE_3, rhName: 'State 3', collectionUid: TEST_COLLECTION,
      });

      // State 1 and State 2 have transitions; State 3 does not (terminal)
      await seedFact({
        factUid: nextFactUid(), lhUid: GEL_STATE_1, lhName: 'State 1',
        relTypeUid: GEL_REL_B, relTypeName: 'has as next state',
        rhUid: GEL_STATE_2, rhName: 'State 2', collectionUid: TEST_COLLECTION,
      });
      await seedFact({
        factUid: nextFactUid(), lhUid: GEL_STATE_2, lhName: 'State 2',
        relTypeUid: GEL_REL_B, relTypeName: 'has as next state',
        rhUid: GEL_STATE_3, rhName: 'State 3', collectionUid: TEST_COLLECTION,
      });
    });

    it('should find terminal states via multi-line negated GEL query', async () => {
      if (!environmentReady) return;

      // Verify the GEL pipeline directly
      const qs = testingModule.get(QueryService);
      const gelString = `${TEST_ENTITY_A} > ${GEL_REL_A} > ?1\n!?1 > ${GEL_REL_B} > ?`;
      const gelResult = await qs.execute(gelString, { collections: [TEST_COLLECTION] });
      console.log('Negated GEL result count:', gelResult.facts.length);

      // State 3 is the only terminal state (no outgoing 1199)
      expect(gelResult.facts.length).toBe(1);
      expect(Number(gelResult.facts[0].rh_object_uid)).toBe(GEL_STATE_3);

      const definition = [
        'let $entityRef = $entityUid.$entityName',
        'let $terminalStates = query:',
        `  $entityRef > ${GEL_REL_A} > ?1`,
        `  !?1 > ${GEL_REL_B} > ?`,
        'guard: $terminalStates exists',
        '$entityRef > 1225 > $entityRef',
      ].join('\n');

      const ctx = buildContext({
        entityUid: TEST_ENTITY_A,
        entityName: 'Entity A',
      });

      const result = await interpreter.execute(definition, ctx);

      // Guard passed (terminal states found) — method body executed
      expect(result.guardSkipped).toBeFalsy();
    });

    it('should guard-skip when all states have transitions (no terminal)', async () => {
      if (!environmentReady) return;

      // Add a transition from State 3 so none are terminal
      const tempFact = nextFactUid();
      await seedFact({
        factUid: tempFact, lhUid: GEL_STATE_3, lhName: 'State 3',
        relTypeUid: GEL_REL_B, relTypeName: 'has as next state',
        rhUid: GEL_STATE_1, rhName: 'State 1', collectionUid: TEST_COLLECTION,
      });

      try {
        const definition = [
          'let $entityRef = $entityUid.$entityName',
          'let $terminalStates = query:',
          `  $entityRef > ${GEL_REL_A} > ?1`,
          `  !?1 > ${GEL_REL_B} > ?`,
          'guard: $terminalStates exists',
          '$entityRef > 1225 > $entityRef',
        ].join('\n');

        const ctx = buildContext({
          entityUid: TEST_ENTITY_A,
          entityName: 'Entity A',
        });

        const result = await interpreter.execute(definition, ctx);

        expect(result.guardSkipped).toBe(true);
        expect(result.createdFacts).toHaveLength(0);
      } finally {
        // Remove temp fact to restore state for other tests
        await graphService.execQuery('DELETE FROM facts WHERE fact_uid = $1', [tempFact]);
      }
    });

    it('should respect visibleCollections scoping', async () => {
      if (!environmentReady) return;

      const definition = [
        'let $entityRef = $entityUid.$entityName',
        'let $states = query:',
        `  $entityRef > ${GEL_REL_A} > ?1`,
        'guard: $states exists',
        '$entityRef > 1225 > $entityRef',
      ].join('\n');

      // Use a collection that has no data
      const ctx = buildContext(
        { entityUid: TEST_ENTITY_A, entityName: 'Entity A' },
        [TEST_COLLECTION_2],
      );

      const result = await interpreter.execute(definition, ctx);

      expect(result.guardSkipped).toBe(true);
    });
  });
});
