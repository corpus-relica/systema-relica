import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from '@relica/websocket-contracts';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { ConceptService } from '../../concept/concept.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { SubmissionService } from '../../submission/submission.service';
import { EntityRetrievalService } from '../entity-retrieval.service';
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
} from '../../../test/e2e/harness';

/**
 * #1061: who may delete a collection, against the file's clone.
 *
 * Personal collections are created the way signup creates them
 * (`createPersonalCollection`: the classification lives in the collection
 * itself); the scopes are the ones Portal and Shutter send.
 */
describe('collection delete authorization — E2E (#1061)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let submission: SubmissionService;
  let entityRetrieval: EntityRetrievalService;
  let home: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const CONNECTION_REL = 1487;

  const uniqueName = (prefix: string) =>
    `${prefix}_collscope_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const factsIn = async (collectionUid: number) =>
    Number(
      (
        await pgPool.query(
          'SELECT COUNT(*) AS n FROM facts WHERE collection_uid = $1',
          [collectionUid],
        )
      ).rows[0].n,
    );

  const classificationExists = async (collectionUid: number) =>
    (
      await pgPool.query(
        'SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225',
        [collectionUid],
      )
    ).rows.length > 0;

  /** One fact inside `collectionUid`. */
  const addFact = (collectionUid: number) =>
    insertFacts(factService, [
      {
        lh_object_uid: 1,
        lh_object_name: uniqueName('Member'),
        rel_type_uid: 1225,
        rh_object_uid: PHYSICAL_OBJECT_UID,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: 1,
        rel_type_uid: CONNECTION_REL,
        rh_object_uid: PHYSICAL_OBJECT_UID,
        collection_uid: collectionUid,
      },
    ]);

  /** A personal collection, as signup creates it, holding two facts. */
  const personalCollection = async () => {
    const created: any = await submission.createPersonalCollection(
      uniqueName('Personal'),
    );
    expect(created.success).toBe(true);
    const uid = Number(created.collection.uid);
    await addFact(uid);
    return uid;
  };

  /** A collection whose classification is stored in `home`. */
  const collectionClassifiedIn = async (homeUid: number) => {
    const { uid } = await mintIndividual(factService, {
      name: uniqueName('Collection'),
      kindUid: 970178,
      collectionUid: homeUid,
    });
    await addFact(uid);
    return uid;
  };

  const user = (defaultUid: number, ...visible: number[]): DeleteScope => ({
    visibleCollections: [defaultUid, ...visible],
    writableCollections: [defaultUid],
    isAdmin: false,
  });
  const admin = (defaultUid: number, ...visible: number[]): DeleteScope => ({
    ...user(defaultUid, ...visible),
    isAdmin: true,
  });
  /** Shutter tearing down an account's collection. */
  const teardown = (uid: number): DeleteScope => ({
    visibleCollections: [uid],
    writableCollections: [],
    isAdmin: true,
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    home = Number(collRows.rows[0].collection_uid);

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

    const conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      conceptService,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );
    submission = new SubmissionService(cacheService, graphService, uidService);
    entityRetrieval = new EntityRetrievalService(
      cacheService,
      graphService,
      factService,
    );
  });

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it('refuses the owner of a personal collection and changes nothing', async () => {
    const uid = await personalCollection();
    const before = await factsIn(uid);

    const result = await entityRetrieval.deleteCollection(uid, user(uid, home));

    expect(result).toEqual({ success: false, error: DELETE_DENIED_MESSAGE });
    expect(await factsIn(uid)).toBe(before);
    expect(await classificationExists(uid)).toBe(true);
  }, 20000);

  it('refuses a non-admin any other visible collection', async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();

    const result = await entityRetrieval.deleteCollection(
      uid,
      user(own, uid, home),
    );

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(await classificationExists(uid)).toBe(true);
  }, 20000);

  it('refuses an admin their own default collection', async () => {
    const uid = await personalCollection();

    const result = await entityRetrieval.deleteCollection(uid, admin(uid));

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(await classificationExists(uid)).toBe(true);
  }, 20000);

  it('refuses an admin when the classification sits in a collection they cannot see', async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();
    const before = await factsIn(uid);

    const result = await entityRetrieval.deleteCollection(uid, admin(own, uid));

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(await factsIn(uid)).toBe(before);
    expect(await classificationExists(uid)).toBe(true);
  }, 20000);

  it('lets an admin delete a collection they can see, with its facts', async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();

    const result = await entityRetrieval.deleteCollection(
      uid,
      admin(own, uid, home),
    );

    expect(result).toMatchObject({
      success: true,
      affectedFacts: { count: 2, action: 'deleted' },
    });
    expect(await factsIn(uid)).toBe(0);
    expect(await classificationExists(uid)).toBe(false);
  }, 20000);

  it("lets account teardown remove a user's default collection, and reports it gone afterwards", async () => {
    const uid = await personalCollection();

    const result = await entityRetrieval.deleteCollection(uid, teardown(uid));

    expect(result.success).toBe(true);
    expect(await factsIn(uid)).toBe(0);
    expect(await classificationExists(uid)).toBe(false);

    // Shutter's admin user delete treats "not found" as already gone
    const again = await entityRetrieval.deleteCollection(uid, teardown(uid));
    expect(again).toEqual({
      success: false,
      error: `Collection not found for UID ${uid}`,
    });
  }, 20000);
});
