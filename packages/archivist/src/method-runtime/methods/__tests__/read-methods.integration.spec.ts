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

// Direction pairs
import { getConnectedMethod } from '../get-connected.method';
import { getConnectionsMethod } from '../get-connections.method';
import { getWholesMethod } from '../get-wholes.method';
import { getPartsMethod } from '../get-parts.method';
import { getContainersMethod } from '../get-containers.method';
import { getContainedMethod } from '../get-contained.method';
import { getLocationMethod } from '../get-location.method';
import { getLocatedMethod } from '../get-located.method';

// Single direction
import { getAspectsMethod } from '../get-aspects.method';
import { getParticipantsMethod } from '../get-participants.method';

// Universal
import { getEntityMethod } from '../get-entity.method';
import { getKindMethod } from '../get-kind.method';
import { getSupertypesMethod } from '../get-supertypes.method';
import { getSubtypesMethod } from '../get-subtypes.method';

/**
 * Integration tests for read method definitions against a live PostgreSQL instance.
 *
 * Seeds a graph topology:
 *   - ENTITY_A connected to ENTITY_B (1487)
 *   - ENTITY_C is part of ENTITY_A (1190)
 *   - ENTITY_D is contained in ENTITY_A (4692)
 *   - ENTITY_A is located at ENTITY_E (5138)
 *   - ENTITY_A has aspect ENTITY_F (1727)
 *   - OCCURRENCE_O has participant ENTITY_A (5644)
 *   - KIND_CHILD is specialization of KIND_PARENT (1146)
 *   - ENTITY_A is classified as KIND_PARENT (1225)
 *
 * Requires PostgreSQL on localhost:5432 (postgres/password).
 */
describe('Read methods — live integration', () => {
  let testingModule: TestingModule;
  let graphService: GraphServicePg;
  let interpreter: MethodInterpreterService;
  let environmentReady = true;

  const testSuffix = Date.now() % 1000000;
  const ENTITY_A = 1900000001 + testSuffix;
  const ENTITY_B = 1900000002 + testSuffix;
  const ENTITY_C = 1900000003 + testSuffix; // part
  const ENTITY_D = 1900000004 + testSuffix; // contained
  const ENTITY_E = 1900000005 + testSuffix; // location
  const ENTITY_F = 1900000006 + testSuffix; // aspect
  const OCCURRENCE_O = 1900000007 + testSuffix;
  const KIND_PARENT = 1900000010 + testSuffix;
  const KIND_CHILD = 1900000011 + testSuffix;
  const TEST_COLLECTION = 1900000020 + testSuffix;
  const TEST_COLLECTION_2 = 1900000021 + testSuffix;

  let factCounter = 1999900000 + testSuffix;
  const seededFactUids: number[] = [];

  /** Build a MethodContext with real graphService for queries. */
  const buildContext = (
    entityUid: number,
    kindUid: number,
    opts: { visibleCollections?: number[] } = {},
  ): MethodContext => ({
    factService: {
      deleteFact: jest.fn().mockResolvedValue(false),
      submitBinaryFacts: jest.fn().mockResolvedValue({ facts: [] }),
    } as any,
    gellishBaseService: {
      getNames: jest.fn().mockResolvedValue(['TestEntity']),
      findEntityByClassificationAndName: jest.fn().mockResolvedValue(undefined),
    } as any,
    conceptService: {} as any,
    cacheService: {} as any,
    graphService: graphService as any,
    entityUid,
    kindUid,
    visibleCollections: opts.visibleCollections ?? [TEST_COLLECTION],
    defaultCollectionId: undefined,
    collectionUid: undefined,
    params: {
      entityUid,
      entityName: 'TestEntity',
    },
  });

  /** Seed a fact row directly in PostgreSQL. */
  const seedFact = async (
    lhUid: number,
    lhName: string,
    relUid: number,
    relName: string,
    rhUid: number,
    rhName: string,
    collectionUid: number = TEST_COLLECTION,
  ): Promise<number> => {
    const factUid = ++factCounter;
    await graphService.execQuery(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [factUid, lhUid, lhName, relUid, relName, rhUid, rhName, collectionUid],
    );
    seededFactUids.push(factUid);
    return factUid;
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

    // Test DB connectivity
    try {
      await graphService.execQuery('SELECT 1', []);
    } catch {
      environmentReady = false;
      return;
    }

    // Seed graph topology
    await seedFact(ENTITY_A, 'Entity A', 1487, 'is connected to', ENTITY_B, 'Entity B');
    await seedFact(ENTITY_C, 'Entity C', 1190, 'is part of', ENTITY_A, 'Entity A');
    await seedFact(ENTITY_D, 'Entity D', 4692, 'is contained in', ENTITY_A, 'Entity A');
    await seedFact(ENTITY_A, 'Entity A', 5138, 'is located at', ENTITY_E, 'Entity E');
    await seedFact(ENTITY_A, 'Entity A', 1727, 'has as aspect', ENTITY_F, 'Entity F');
    await seedFact(OCCURRENCE_O, 'Occurrence O', 5644, 'has as participant', ENTITY_A, 'Entity A');
    await seedFact(KIND_CHILD, 'Kind Child', 1146, 'is a specialization of', KIND_PARENT, 'Kind Parent');
    await seedFact(ENTITY_A, 'Entity A', 1225, 'is classified as', KIND_PARENT, 'Kind Parent');
  });

  afterAll(async () => {
    if (environmentReady && seededFactUids.length > 0) {
      await graphService.execQuery(
        `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
        [seededFactUids],
      );
    }
    await testingModule?.close();
  });

  // =====================================================================
  // Direction pairs
  // =====================================================================

  describe('connection (1487)', () => {
    it('getConnected: should find ENTITY_B from ENTITY_A (forward)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getConnectedMethod.definition, ctx);
      expect(result.returnMap?.results).toBeDefined();
      expect(result.returnMap?.results).toContain(ENTITY_B);
    });

    it('getConnections: should find ENTITY_A from ENTITY_B (reverse)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_B, KIND_PARENT);
      const result = await interpreter.execute(getConnectionsMethod.definition, ctx);
      expect(result.returnMap?.results).toBeDefined();
      expect(result.returnMap?.results).toContain(ENTITY_A);
    });
  });

  describe('composition (1190)', () => {
    it('getWholes: should find ENTITY_A from ENTITY_C (forward — C is part of A)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_C, KIND_PARENT);
      const result = await interpreter.execute(getWholesMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_A);
    });

    it('getParts: should find ENTITY_C from ENTITY_A (reverse — who is part of A)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getPartsMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_C);
    });
  });

  describe('containment (4692)', () => {
    it('getContainers: should find ENTITY_A from ENTITY_D (forward — D is in A)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_D, KIND_PARENT);
      const result = await interpreter.execute(getContainersMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_A);
    });

    it('getContained: should find ENTITY_D from ENTITY_A (reverse — who is in A)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getContainedMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_D);
    });
  });

  describe('location (5138)', () => {
    it('getLocation: should find ENTITY_E from ENTITY_A (forward)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getLocationMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_E);
    });

    it('getLocated: should find ENTITY_A from ENTITY_E (reverse)', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_E, KIND_PARENT);
      const result = await interpreter.execute(getLocatedMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_A);
    });
  });

  // =====================================================================
  // Single direction
  // =====================================================================

  describe('aspects (1727)', () => {
    it('getAspects: should find ENTITY_F from ENTITY_A', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getAspectsMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_F);
    });
  });

  describe('participants (5644)', () => {
    it('getParticipants: should find ENTITY_A from OCCURRENCE_O', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(OCCURRENCE_O, KIND_PARENT);
      const result = await interpreter.execute(getParticipantsMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(ENTITY_A);
    });
  });

  // =====================================================================
  // Universal
  // =====================================================================

  describe('universal root methods', () => {
    it('getEntity: should return ENTITY_A directly', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getEntityMethod.definition, ctx);
      expect(result.returnMap?.entityUid).toEqual(ENTITY_A);
    });

    it('getKind: should find KIND_PARENT from ENTITY_A', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(ENTITY_A, KIND_PARENT);
      const result = await interpreter.execute(getKindMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(KIND_PARENT);
    });

    it('getSupertypes: should find KIND_PARENT from KIND_CHILD', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(KIND_CHILD, KIND_PARENT);
      const result = await interpreter.execute(getSupertypesMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(KIND_PARENT);
    });

    it('getSubtypes: should find KIND_CHILD from KIND_PARENT', async () => {
      if (!environmentReady) return;
      const ctx = buildContext(KIND_PARENT, KIND_PARENT);
      const result = await interpreter.execute(getSubtypesMethod.definition, ctx);
      expect(result.returnMap?.results).toContain(KIND_CHILD);
    });
  });

  // =====================================================================
  // Empty results
  // =====================================================================

  describe('empty results', () => {
    it('getConnected on entity with no connections returns no returnMap', async () => {
      if (!environmentReady) return;
      // ENTITY_E has no outgoing 1487 facts
      const ctx = buildContext(ENTITY_E, KIND_PARENT);
      const result = await interpreter.execute(getConnectedMethod.definition, ctx);
      // Empty query → query-result key present but with empty array
      expect(result.returnMap?.results).toEqual([]);
    });
  });

  // =====================================================================
  // Collection scoping
  // =====================================================================

  describe('collection scoping', () => {
    it('should only return facts in visible collections', async () => {
      if (!environmentReady) return;

      // Seed a connection in a DIFFERENT collection
      const ENTITY_G = 1900000030 + testSuffix;
      await seedFact(ENTITY_A, 'Entity A', 1487, 'is connected to', ENTITY_G, 'Entity G', TEST_COLLECTION_2);

      // Query with only TEST_COLLECTION visible — should NOT find ENTITY_G
      const ctx = buildContext(ENTITY_A, KIND_PARENT, { visibleCollections: [TEST_COLLECTION] });
      const result = await interpreter.execute(getConnectedMethod.definition, ctx);

      expect(result.returnMap?.results).toBeDefined();
      expect(result.returnMap?.results).toContain(ENTITY_B); // in TEST_COLLECTION
      expect(result.returnMap?.results).not.toContain(ENTITY_G); // in TEST_COLLECTION_2

      // Query with both collections visible — should find both
      const ctx2 = buildContext(ENTITY_A, KIND_PARENT, { visibleCollections: [TEST_COLLECTION, TEST_COLLECTION_2] });
      const result2 = await interpreter.execute(getConnectedMethod.definition, ctx2);
      expect(result2.returnMap?.results).toContain(ENTITY_B);
      expect(result2.returnMap?.results).toContain(ENTITY_G);
    });
  });
});
