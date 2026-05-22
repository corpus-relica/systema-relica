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
import { createKindMethods } from '../create-kind.method';
import { createMethod } from '../create.method';

/**
 * Integration tests for createKind and create methods.
 *
 * Uses mocked factService.submitBinaryFacts to capture submitted facts
 * and verify correct relation UIDs, entity bindings, and metadata.
 */
describe('Entity creation methods — integration', () => {
  let testingModule: TestingModule;
  let graphService: GraphServicePg;
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

  const testSuffix = Date.now() % 1000000;
  const ENTITY_UID = 1900000001 + testSuffix;
  const SUPERTYPE_UID = 1900000002 + testSuffix;
  const KIND_UID = 1900000003 + testSuffix;
  const TEST_COLLECTION = 1900000020 + testSuffix;

  /** Build a MethodContext with mocked services. */
  const buildContext = (
    definition: string,
    params: Record<string, unknown>,
    opts: { collectionUid?: number } = {},
  ): MethodContext => {
    let factCounter = 1999900000 + testSuffix;
    let entityCounter = 1999800000 + testSuffix;

    return {
      factService: {
        deleteFact: jest.fn().mockResolvedValue(false),
        submitBinaryFacts: jest.fn().mockImplementation(async (facts: any[]) => {
          // Simulate temp UID resolution for new() bindings
          const tempUidMap: Record<number, number> = {};
          for (const fact of facts) {
            if (fact.lh_object_uid >= 1 && fact.lh_object_uid <= 99) {
              if (!(fact.lh_object_uid in tempUidMap)) {
                tempUidMap[fact.lh_object_uid] = ++entityCounter;
              }
            }
            if (fact.rh_object_uid >= 1 && fact.rh_object_uid <= 99) {
              if (!(fact.rh_object_uid in tempUidMap)) {
                tempUidMap[fact.rh_object_uid] = ++entityCounter;
              }
            }
          }

          return {
            facts: facts.map((f: any) => ({
              ...f,
              fact_uid: ++factCounter,
              lh_object_uid: tempUidMap[f.lh_object_uid] ?? f.lh_object_uid,
              rh_object_uid: tempUidMap[f.rh_object_uid] ?? f.rh_object_uid,
            })),
          };
        }),
      } as any,
      gellishBaseService: {
        getNames: jest.fn().mockImplementation(async (uid: number) => {
          const nameMap: Record<number, string[]> = {
            [ENTITY_UID]: ['Test Entity'],
            [SUPERTYPE_UID]: ['Supertype Kind'],
            [KIND_UID]: ['Test Kind'],
            1146: ['is a specialization of'],
            1225: ['is classified as a'],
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
      entityUid: ENTITY_UID,
      kindUid: KIND_UID,
      visibleCollections: [TEST_COLLECTION],
      defaultCollectionId: undefined,
      collectionUid: TEST_COLLECTION,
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
    if (testingModule) {
      await testingModule.close();
    }
  }, 15000);

  // =====================================================================
  // createKind — specialization fact (1146)
  // =====================================================================

  describe('createKind', () => {
    // Use Physical Object variant for primary test
    const createKindPO = createKindMethods.find((m) => m.kindUid === 730044)!;

    it('should create a specialization fact (1146) with correct UIDs', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createKindPO.definition, {
        name: 'My New Kind',
        supertypeUid: SUPERTYPE_UID,
      });

      const result = await interpreter.execute(createKindPO.definition, ctx);
      expect(result.createdFacts).toHaveLength(1);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      expect(submitMock).toHaveBeenCalledTimes(1);

      const facts = submitMock.mock.calls[0][0];
      expect(facts).toHaveLength(1);
      expect(facts[0].rel_type_uid).toBe(1146);
      expect(facts[0].lh_object_name).toBe('My New Kind');
      expect(facts[0].rh_object_uid).toBe(SUPERTYPE_UID);
      expect(facts[0].rh_object_name).toBe('Supertype Kind');
      // LH should be a temp UID (new() binding assigns 1)
      expect(facts[0].lh_object_uid).toBe(1);
    });

    it('should set partial_definition and full_definition when description is provided', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createKindPO.definition, {
        name: 'Described Kind',
        supertypeUid: SUPERTYPE_UID,
        description: 'A kind created for testing purposes',
      });

      await interpreter.execute(createKindPO.definition, ctx);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      const facts = submitMock.mock.calls[0][0];
      expect(facts[0].partial_definition).toBe('A kind created for testing purposes');
      expect(facts[0].full_definition).toBe('A kind created for testing purposes');
    });

    it('should omit definition fields when description is not provided', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createKindPO.definition, {
        name: 'No Description Kind',
        supertypeUid: SUPERTYPE_UID,
      });

      await interpreter.execute(createKindPO.definition, ctx);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      const facts = submitMock.mock.calls[0][0];
      expect(facts[0].partial_definition).toBeUndefined();
      expect(facts[0].full_definition).toBeUndefined();
    });

    it('should return the new entity UID from resolved temp UID', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createKindPO.definition, {
        name: 'UID Test Kind',
        supertypeUid: SUPERTYPE_UID,
      });

      const result = await interpreter.execute(createKindPO.definition, ctx);
      // entityUid should be the resolved temp UID (from mock: entityCounter)
      expect(result.entityUid).toBeDefined();
      expect(typeof result.entityUid).toBe('number');
      expect(result.entityUid).toBeGreaterThan(0);
    });
  });

  // =====================================================================
  // createKind — all quintessential types use same DSL
  // =====================================================================

  describe('createKind per quintessential type', () => {
    const types = [
      { name: 'Physical Object', uid: 730044 },
      { name: 'Aspect', uid: 790229 },
      { name: 'Occurrence', uid: 193671 },
      { name: 'Role', uid: 160170 },
      { name: 'Relation', uid: 2850 },
    ];

    it.each(types)(
      'should create a specialization fact for $name ($uid)',
      async ({ uid }) => {
        if (!environmentReady) return;

        const method = createKindMethods.find((m) => m.kindUid === uid)!;
        const ctx = buildContext(method.definition, {
          name: `Test Kind for ${uid}`,
          supertypeUid: SUPERTYPE_UID,
        });

        const result = await interpreter.execute(method.definition, ctx);
        expect(result.createdFacts).toHaveLength(1);

        const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
        const facts = submitMock.mock.calls[0][0];
        expect(facts[0].rel_type_uid).toBe(1146);
      },
    );
  });

  // =====================================================================
  // create — classification fact (1225)
  // =====================================================================

  describe('create', () => {
    it('should create a classification fact (1225) with correct UIDs', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createMethod.definition, {
        name: 'My New Individual',
        kindUid: KIND_UID,
      });

      const result = await interpreter.execute(createMethod.definition, ctx);
      expect(result.createdFacts).toHaveLength(1);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      expect(submitMock).toHaveBeenCalledTimes(1);

      const facts = submitMock.mock.calls[0][0];
      expect(facts).toHaveLength(1);
      expect(facts[0].rel_type_uid).toBe(1225);
      expect(facts[0].lh_object_name).toBe('My New Individual');
      expect(facts[0].rh_object_uid).toBe(KIND_UID);
      expect(facts[0].rh_object_name).toBe('Test Kind');
      // LH should be a temp UID (new() binding)
      expect(facts[0].lh_object_uid).toBe(1);
    });

    it('should return the new entity UID', async () => {
      if (!environmentReady) return;

      const ctx = buildContext(createMethod.definition, {
        name: 'UID Test Individual',
        kindUid: KIND_UID,
      });

      const result = await interpreter.execute(createMethod.definition, ctx);
      expect(result.entityUid).toBeDefined();
      expect(typeof result.entityUid).toBe('number');
      expect(result.entityUid).toBeGreaterThan(0);
    });
  });

  // =====================================================================
  // Cache pipeline — submitBinaryFacts calls appendFact
  // =====================================================================

  describe('cache pipeline', () => {
    it('should call submitBinaryFacts which triggers appendFact for specialization facts', async () => {
      if (!environmentReady) return;

      // This test verifies the DSL path goes through submitBinaryFacts.
      // The actual cache update (appendFact → Redis) is handled by
      // fact.service.ts:977 — we verify the DSL correctly submits via
      // the same pipeline.
      const createKindPO = createKindMethods.find((m) => m.kindUid === 730044)!;
      const ctx = buildContext(createKindPO.definition, {
        name: 'Cache Test Kind',
        supertypeUid: SUPERTYPE_UID,
      });

      await interpreter.execute(createKindPO.definition, ctx);

      const submitMock = ctx.factService.submitBinaryFacts as jest.Mock;
      expect(submitMock).toHaveBeenCalledTimes(1);

      // The fact has rel_type_uid 1146, which triggers appendFact's
      // descendants cache update in the real FactService
      const facts = submitMock.mock.calls[0][0];
      expect(facts[0].rel_type_uid).toBe(1146);
    });
  });
});
