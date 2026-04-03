import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { MethodInterpreterService } from '../method-interpreter.service';
import { MethodContext } from '../../method-runtime.types';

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
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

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
      providers: [GraphServicePg, MethodInterpreterService],
    }).compile();

    graphService = testingModule.get(GraphServicePg);
    interpreter = testingModule.get(MethodInterpreterService);

    try {
      await graphService.execQuery('SELECT 1 AS health_check');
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
});
