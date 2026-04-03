import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { MethodInterpreterService } from '../method-interpreter.service';
import { MethodContext } from '../../method-runtime.types';

/**
 * Integration test for the deprecate: DSL construct.
 *
 * Requires a running PostgreSQL instance with the `facts` table.
 * Skips gracefully if the database is unavailable.
 *
 * Tests:
 *  1. Seed a fact → invoke deprecate: $factUid → verify fact is gone via SQL
 *  2. Invoke deprecate: with non-existent fact UID → verify error thrown
 */
describe('MethodInterpreterService — deprecate integration', () => {
  let testingModule: TestingModule;
  let graphService: GraphServicePg;
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

  const testSuffix = Date.now() % 1000000;
  const testFactUid = 1980000000 + testSuffix;
  const testEntityUid = 960000000 + testSuffix;
  const testKindUid = 960000001 + testSuffix;
  const testCollectionUid = 870000000 + testSuffix;

  /** Insert a minimal fact row for testing. */
  const seedFact = async (factUid: number) => {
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
        factUid,
        testEntityUid, 'Integration Test Entity',
        1225, 'is classified as a',
        testKindUid, 'Integration Test Kind',
        testCollectionUid, 'Integration Test Collection',
        910066, 'English',
      ],
    );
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
   * Build a MethodContext with a real deleteFact that hits PostgreSQL,
   * but mock everything else the interpreter needs.
   */
  const buildContext = (params: Record<string, unknown>): MethodContext => {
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
      entityUid: testEntityUid,
      kindUid: testKindUid,
      visibleCollections: [testCollectionUid],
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
        'Skipping deprecate integration test: PostgreSQL unavailable.',
        error.message,
      );
    }
  });

  afterAll(async () => {
    // Clean up any leftover test facts
    if (environmentReady) {
      try {
        await graphService.execQuery(
          'DELETE FROM facts WHERE fact_uid = $1',
          [testFactUid],
        );
      } catch {
        // Ignore cleanup errors
      }
    }
    if (testingModule) {
      await testingModule.close();
    }
  });

  it('should deprecate (delete) a seeded fact via the DSL', async () => {
    if (!environmentReady) return;

    // Seed a fact
    await seedFact(testFactUid);
    expect(await factExists(testFactUid)).toBe(true);

    // Execute a deprecate-only method
    const definition = 'deprecate: $factUid';
    const ctx = buildContext({ factUid: testFactUid });

    const result = await interpreter.execute(definition, ctx);

    // Verify: deletedFacts populated
    expect(result.deletedFacts).toEqual([testFactUid]);
    expect(result.createdFacts).toEqual([]);

    // Verify: fact is actually gone from PostgreSQL
    expect(await factExists(testFactUid)).toBe(false);
  });

  it('should throw when deprecating a non-existent fact UID', async () => {
    if (!environmentReady) return;

    const nonExistentUid = testFactUid + 999;

    // Ensure fact does NOT exist
    expect(await factExists(nonExistentUid)).toBe(false);

    const definition = 'deprecate: $factUid';
    const ctx = buildContext({ factUid: nonExistentUid });

    await expect(
      interpreter.execute(definition, ctx),
    ).rejects.toThrow(`Fact ${nonExistentUid} not found for deprecation`);
  });
});
