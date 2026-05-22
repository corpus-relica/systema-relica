import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { CacheService } from '../../../cache/cache.service';
import { MethodContext } from '../../method-runtime.types';
import { connectMethod } from '../connect.method';
import { makePartOfMethod } from '../make-part-of.method';
import { putInMethod } from '../put-in.method';
import { locateMethod } from '../locate.method';
// Note: addParticipant removed from this integration spec at #691 — it's now a
// wrapper over addInvolvement and is exercised via the involvement-methods E2E.

/**
 * Integration tests for simple relation methods against a live PostgreSQL instance.
 *
 * Requires PostgreSQL on localhost:5432 (postgres/password).
 * Seeds temporary entities with high UIDs and cleans up after.
 */
describe('Simple relation methods — live integration', () => {
  let testingModule: TestingModule;
  let graphService: GraphServicePg;
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

  const testSuffix = Date.now() % 1000000;
  const ENTITY_A = 1800000001 + testSuffix;
  const ENTITY_B = 1800000002 + testSuffix;
  const TEST_KIND = 1800000010 + testSuffix;
  const TEST_COLLECTION = 1800000020 + testSuffix;
  const TEST_COLLECTION_2 = 1800000021 + testSuffix;

  const seededEntityUids = [ENTITY_A, ENTITY_B, TEST_KIND];

  /** Build a MethodContext with real graphService and mocked fact submission. */
  const buildContext = (
    definition: string,
    params: Record<string, unknown>,
    opts: { collectionUid?: number; visibleCollections?: number[] } = {},
  ): MethodContext => {
    let factCounter = 1899900000 + testSuffix;

    return {
      factService: {
        deleteFact: jest.fn().mockResolvedValue(false),
        submitBinaryFacts: jest.fn().mockImplementation(async (facts: any[]) => {
          return {
            facts: facts.map((f: any) => ({
              ...f,
              fact_uid: ++factCounter,
            })),
          };
        }),
      } as any,
      gellishBaseService: {
        getNames: jest.fn().mockImplementation(async (uid: number) => {
          const nameMap: Record<number, string[]> = {
            [ENTITY_A]: ['Entity A'],
            [ENTITY_B]: ['Entity B'],
            [TEST_KIND]: ['Test Kind'],
          };
          return nameMap[uid] ?? [String(uid)];
        }),
        findEntityByClassificationAndName: jest.fn().mockResolvedValue(undefined),
      } as any,
      conceptService: {
        deleteEntity: jest.fn().mockResolvedValue({ result: 'success', deletedFacts: [] }),
      } as any,
      cacheService: {} as any,
      graphService: graphService as any,
      entityUid: ENTITY_A,
      kindUid: TEST_KIND,
      visibleCollections: opts.visibleCollections ?? [TEST_COLLECTION],
      defaultCollectionId: undefined,
      collectionUid: opts.collectionUid ?? undefined,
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
  // Per-method invocation tests
  // =====================================================================

  const methodCases = [
    {
      label: 'connect',
      method: connectMethod,
      relUid: 1487,
      params: { targetUid: 0, targetName: 'Entity B' }, // targetUid filled below
      paramKey: 'targetUid',
    },
    {
      label: 'makePartOf',
      method: makePartOfMethod,
      relUid: 1190,
      params: { wholeUid: 0, wholeName: 'Entity B' },
      paramKey: 'wholeUid',
    },
    {
      label: 'putIn',
      method: putInMethod,
      relUid: 4692,
      params: { containerUid: 0, containerName: 'Entity B' },
      paramKey: 'containerUid',
    },
    {
      label: 'locate',
      method: locateMethod,
      relUid: 5138,
      params: { locationUid: 0, locationName: 'Entity B' },
      paramKey: 'locationUid',
    },
  ];

  describe.each(methodCases)('$label', ({ method, relUid, params, paramKey }) => {
    it('should invoke and create a fact with the correct relation UID', async () => {
      if (!environmentReady) return;

      const invokeParams = {
        ...params,
        [paramKey]: ENTITY_B,
        entityUid: ENTITY_A,
        entityName: 'Entity A',
      };

      const ctx = buildContext(method.definition, invokeParams);
      const result = await interpreter.execute(method.definition, ctx);

      expect(result.createdFacts).toHaveLength(1);

      // Verify submitBinaryFacts was called with correct relation
      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      expect(submitMock).toHaveBeenCalledTimes(1);

      const submittedFacts = submitMock.mock.calls[0][0];
      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe(ENTITY_A);
      expect(submittedFacts[0].rel_type_uid).toBe(relUid);
      expect(submittedFacts[0].rh_object_uid).toBe(ENTITY_B);
    });
  });

  // =====================================================================
  // Idempotency test
  // =====================================================================

  describe('idempotency', () => {
    it('should create a second fact when connect is invoked twice with the same entities', async () => {
      if (!environmentReady) return;

      const invokeParams = {
        targetUid: ENTITY_B,
        targetName: 'Entity B',
        entityUid: ENTITY_A,
        entityName: 'Entity A',
      };

      // First invocation
      const ctx1 = buildContext(connectMethod.definition, invokeParams);
      const result1 = await interpreter.execute(connectMethod.definition, ctx1);
      expect(result1.createdFacts).toHaveLength(1);

      // Second invocation
      const ctx2 = buildContext(connectMethod.definition, invokeParams);
      const result2 = await interpreter.execute(connectMethod.definition, ctx2);
      expect(result2.createdFacts).toHaveLength(1);

      // Both invocations produce a fact (DSL does not deduplicate)
      const submit1 = (ctx1.factService.submitBinaryFacts as jest.Mock).mock.calls[0][0];
      const submit2 = (ctx2.factService.submitBinaryFacts as jest.Mock).mock.calls[0][0];
      expect(submit1[0].rel_type_uid).toBe(1487);
      expect(submit2[0].rel_type_uid).toBe(1487);
    });
  });

  // =====================================================================
  // Collection scoping test
  // =====================================================================

  describe('collection scoping', () => {
    it('should pass collectionUid through context to fact submission', async () => {
      if (!environmentReady) return;

      const invokeParams = {
        targetUid: ENTITY_B,
        targetName: 'Entity B',
        entityUid: ENTITY_A,
        entityName: 'Entity A',
      };

      const ctx = buildContext(connectMethod.definition, invokeParams, {
        collectionUid: TEST_COLLECTION_2,
        visibleCollections: [TEST_COLLECTION, TEST_COLLECTION_2],
      });
      const result = await interpreter.execute(connectMethod.definition, ctx);

      expect(result.createdFacts).toHaveLength(1);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      const submittedFacts = submitMock.mock.calls[0][0];
      expect(submittedFacts[0].collection_uid).toBe(TEST_COLLECTION_2);
    });
  });
});
