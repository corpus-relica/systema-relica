import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import type {
  EntitiesDeletedEvent,
  FactsDeletedEvent,
} from '@relica/websocket-contracts';
import { DeletionEventBus } from '../deletion-event-bus.service';
import { TestMethodRegistry } from '../../method-runtime/__tests__/test-method-registry';
import { MethodRuntimeService } from '../../method-runtime/method-runtime.service';
import { MethodDefinition } from '../../method-runtime/method-runtime.types';
import { MethodInterpreterService } from '../../method-runtime/dsl/method-interpreter.service';
import { ResolvedResult } from '../../method-runtime/resolution/resolution.types';
import { TypeDetectorService } from '../../method-runtime/resolution/type-detector';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { ConceptService } from '../../concept/concept.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { EntityRetrievalService } from '../../entity-retrieval/entity-retrieval.service';
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
} from '../../../test/e2e/harness';

/**
 * #1050: every committed deletion is announced exactly once, whoever deletes
 * (a method's deprecate: / delete:, unrelate, a batch, a collection
 * teardown), and a dry run announces nothing.
 *
 * Real services against the file's clone; the bus is the one the services
 * were built with, with a listener recording what it hears.
 */
describe('deletion events — E2E (#1050)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let entityRetrieval: EntityRetrievalService;
  let runtime: MethodRuntimeService;
  let registry: TestMethodRegistry;
  let factEvents: FactsDeletedEvent[];
  let entityEvents: EntitiesDeletedEvent[];

  const PHYSICAL_OBJECT_UID = 730044;
  const CONNECTION_REL = 1487;
  let collectionUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_delevents_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const invoke = (name: string, params: Record<string, unknown>) =>
    runtime.invoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const dryRun = (name: string, params: Record<string, unknown>) =>
    runtime.dryRunInvoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  /** Two classified individuals, linked a > 1487 > b, created for real. */
  const seedPair = async () => {
    const result: any = await invoke('e2e_del_seed', {
      aName: uniqueName('A'),
      bName: uniqueName('B'),
    });
    const map = result.raw.returnMap;
    return {
      a: Number(map.a),
      b: Number(map.b),
      classA: Number(map.classA),
      classB: Number(map.classB),
      link: Number(map.link),
    };
  };

  const factExists = async (factUid: number) =>
    (await pgPool.query('SELECT 1 FROM facts WHERE fact_uid = $1', [factUid]))
      .rows.length === 1;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    collectionUid = Number(collRows.rows[0].collection_uid);

    graphService = new GraphServicePg(new ConfigService());
    const linearization = new LinearizationService(graphService, null as any);
    const cacheService = new CacheService(redis, linearization);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearization as any).gellishBaseService = gellishBaseService;
    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    const bus = new DeletionEventBus();
    bus.onFactsDeleted((event) => factEvents.push(event));
    bus.onEntitiesDeleted((event) => entityEvents.push(event));

    const conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
      bus,
    );
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      conceptService,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
      bus,
    );
    entityRetrieval = new EntityRetrievalService(
      cacheService,
      graphService,
      factService,
      bus,
    );

    registry = new TestMethodRegistry();
    const passthroughResolution = {
      resolve: async (raw: any): Promise<ResolvedResult> => ({
        type: 'passthrough',
        raw,
      }),
    };
    runtime = new MethodRuntimeService(
      registry as any,
      new MethodInterpreterService({ execute: jest.fn() } as any),
      factService,
      gellishBaseService,
      cacheService,
      conceptService,
      graphService,
      passthroughResolution as any,
      new TypeDetectorService(graphService, cacheService),
    );

    define(
      'e2e_del_seed',
      `let $kindRef = $entityUid.$entityName
let $a = new($aName)
let $b = new($bName)
let $classA = $a > 1225 > $kindRef
let $classB = $b > 1225 > $kindRef
let $link = $a > ${CONNECTION_REL} > $b
return:
  a: $a
  b: $b
  classA: $classA
  classB: $classB
  link: $link`,
    );
    define('e2e_del_deprecate', 'deprecate: $factUid');
    define('e2e_del_delete', 'delete: $target');
  }, 30000);

  beforeEach(() => {
    factEvents = [];
    entityEvents = [];
  });

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it('DSL deprecate: announces the deleted fact once', async () => {
    const { a, b, link } = await seedPair();

    await invoke('e2e_del_deprecate', { factUid: link });

    expect(await factExists(link)).toBe(false);
    expect(entityEvents).toEqual([]);
    expect(factEvents).toEqual([
      {
        fact_uids: [link],
        deletedFacts: [
          expect.objectContaining({
            fact_uid: link,
            lh_object_uid: a,
            rel_type_uid: CONNECTION_REL,
            rh_object_uid: b,
          }),
        ],
      },
    ]);
  }, 20000);

  it('DSL delete: announces the entity once, with every fact it took part in', async () => {
    const { b, classB, link } = await seedPair();

    await invoke('e2e_del_delete', { target: b });

    expect(factEvents).toEqual([]);
    expect(entityEvents).toHaveLength(1);
    expect(entityEvents[0].uids).toEqual([b]);
    expect(entityEvents[0].deletedFacts.map((f) => f.fact_uid).sort()).toEqual(
      [classB, link].sort(),
    );
  }, 20000);

  it('unrelate announces the deleted fact once', async () => {
    const { a, b, link } = await seedPair();

    await factService.unrelateByTriple(a, CONNECTION_REL, b, null);

    expect(factEvents.map((e) => e.fact_uids)).toEqual([[link]]);
  }, 20000);

  it('a batch delete announces each fact as it commits', async () => {
    const { classA, link } = await seedPair();

    await factService.deleteFacts([classA, link], null);

    expect(factEvents.map((e) => e.fact_uids).sort()).toEqual(
      [[classA], [link]].sort(),
    );
  }, 20000);

  describe('collection teardown', () => {
    /** A fresh collection holding two facts. */
    const seedCollection = async () => {
      const collection = await mintIndividual(factService, {
        name: uniqueName('Collection'),
        kindUid: PHYSICAL_OBJECT_UID,
        collectionUid,
      });
      const facts = await insertFacts(factService, [
        {
          lh_object_uid: 1,
          lh_object_name: uniqueName('Member'),
          rel_type_uid: 1225,
          rh_object_uid: PHYSICAL_OBJECT_UID,
          collection_uid: collection.uid,
        },
        {
          lh_object_uid: 1,
          rel_type_uid: CONNECTION_REL,
          rh_object_uid: PHYSICAL_OBJECT_UID,
          collection_uid: collection.uid,
        },
      ]);
      return {
        collection,
        memberFacts: facts.map((f) => Number(f.fact_uid)),
      };
    };

    it('delete_facts announces its facts and the collection classification in one event', async () => {
      const { collection, memberFacts } = await seedCollection();
      factEvents = [];

      const result = await entityRetrieval.deleteCollection(
        collection.uid,
        'delete_facts',
      );

      expect(result.success).toBe(true);
      expect(factEvents).toHaveLength(1);
      expect([...factEvents[0].fact_uids].sort()).toEqual(
        [...memberFacts, collection.factUid].sort(),
      );
    }, 20000);

    it('clear announces the collection classification it deletes', async () => {
      const { collection, memberFacts } = await seedCollection();
      factEvents = [];

      await entityRetrieval.deleteCollection(collection.uid, 'clear');

      expect(factEvents.map((e) => e.fact_uids)).toEqual([
        [collection.factUid],
      ]);
      for (const fact of memberFacts) expect(await factExists(fact)).toBe(true);
    }, 20000);
  });

  describe('a dry run', () => {
    it('announces nothing for deprecate:', async () => {
      const { link } = await seedPair();

      const result = await dryRun('e2e_del_deprecate', { factUid: link });

      expect(result.wouldDelete).toHaveLength(1);
      expect(factEvents).toEqual([]);
      expect(entityEvents).toEqual([]);
    }, 20000);

    it('announces nothing for delete:', async () => {
      const { b } = await seedPair();

      const result = await dryRun('e2e_del_delete', { target: b });

      expect(result.wouldDelete.length).toBeGreaterThan(0);
      expect(factEvents).toEqual([]);
      expect(entityEvents).toEqual([]);
    }, 20000);
  });
});
