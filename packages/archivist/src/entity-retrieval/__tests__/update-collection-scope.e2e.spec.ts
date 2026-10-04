import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { ConceptService } from "../../concept/concept.service";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { SubmissionService } from "../../submission/submission.service";
import { EntityRetrievalService } from "../entity-retrieval.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
} from "../../../test/e2e/harness";

/**
 * #1072: who may rename a collection, against the file's clone.
 *
 * Personal collections are created the way signup creates them
 * (`createPersonalCollection`: the classification lives in the collection
 * itself); the scopes are the ones Portal sends.
 */
describe("collection update authorization — E2E (#1072)", () => {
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
    `${prefix}_collupd_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** The name on the collection's 1225, wherever it is stored. */
  const classifiedName = async (collectionUid: number) =>
    (
      await pgPool.query(
        "SELECT lh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225",
        [collectionUid],
      )
    ).rows[0]?.lh_object_name;

  /** The distinct collection_name values carried by the collection's facts. */
  const factCollectionNames = async (collectionUid: number) =>
    (
      await pgPool.query(
        "SELECT DISTINCT collection_name FROM facts WHERE collection_uid = $1",
        [collectionUid],
      )
    ).rows.map((row) => row.collection_name);

  /** One fact inside `collectionUid`. */
  const addFact = (collectionUid: number) =>
    insertFacts(factService, [
      {
        lh_object_uid: 1,
        lh_object_name: uniqueName("Member"),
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
      uniqueName("Personal"),
    );
    expect(created.success).toBe(true);
    const uid = Number(created.collection.uid);
    await addFact(uid);
    return uid;
  };

  /** A collection whose classification is stored in `home`. */
  const collectionClassifiedIn = async (homeUid: number) => {
    const { uid } = await mintIndividual(factService, {
      name: uniqueName("Collection"),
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

  it("lets the owner rename their personal collection, and every fact follows", async () => {
    const uid = await personalCollection();
    const name = uniqueName("Renamed");

    const result = await entityRetrieval.updateCollection(
      uid,
      name,
      "described",
      user(uid, home),
    );

    expect(result.success).toBe(true);
    expect(result.collection?.updatedFactCount).toBeGreaterThanOrEqual(2);
    expect(await classifiedName(uid)).toBe(name);
    expect(await factCollectionNames(uid)).toEqual([name]);
  }, 20000);

  it("refuses a non-admin any other visible collection and changes nothing", async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();
    const before = await classifiedName(uid);

    const result = await entityRetrieval.updateCollection(
      uid,
      uniqueName("Hijacked"),
      undefined,
      user(own, uid, home),
    );

    expect(result).toEqual({ success: false, error: UPDATE_DENIED_MESSAGE });
    expect(await classifiedName(uid)).toBe(before);
  }, 20000);

  it("lets an admin rename a collection they can see", async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();
    const name = uniqueName("AdminRenamed");

    const result = await entityRetrieval.updateCollection(
      uid,
      name,
      undefined,
      admin(own, uid, home),
    );

    expect(result.success).toBe(true);
    expect(await classifiedName(uid)).toBe(name);
    expect(await factCollectionNames(uid)).toEqual([name]);
  }, 20000);

  it("refuses an admin when the classification sits in a collection they cannot see", async () => {
    const uid = await collectionClassifiedIn(home);
    const own = await personalCollection();
    const before = await classifiedName(uid);

    const result = await entityRetrieval.updateCollection(
      uid,
      uniqueName("Hidden"),
      undefined,
      admin(own, uid),
    );

    expect(result.error).toBe(UPDATE_DENIED_MESSAGE);
    expect(await classifiedName(uid)).toBe(before);
  }, 20000);
});
