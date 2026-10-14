import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import {
  COLLECTION_REFERENCED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  DeleteScope,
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
import { e2ePool, e2eRedis, insertFacts } from "../../../test/e2e/harness";

/**
 * #1288: collections a user owns, against the file's clone. Created the way
 * Portal creates them (`createCollection`), described the way Portal
 * describes an owner: default + owned writable, the default named.
 */
describe("owned collections — E2E (#1288)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let submission: SubmissionService;
  let entityRetrieval: EntityRetrievalService;
  const factsDeleted = jest.fn();

  const PHYSICAL_OBJECT_UID = 730044;
  const CONNECTION_REL = 1487;

  const uniqueName = (prefix: string) =>
    `${prefix}_owned_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const rowsIn = async (collectionUid: number) =>
    (
      await pgPool.query(
        "SELECT * FROM facts WHERE collection_uid = $1 ORDER BY fact_uid",
        [collectionUid],
      )
    ).rows;

  const classification = async (collectionUid: number) =>
    (
      await pgPool.query(
        "SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225",
        [collectionUid],
      )
    ).rows;

  /** A new thing defined in `collectionUid`, plus a fact about it there. */
  const thingIn = async (collectionUid: number) => {
    const [defining] = await insertFacts(factService, [
      {
        lh_object_uid: 1,
        lh_object_name: uniqueName("Thing"),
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
    return Number(defining.lh_object_uid);
  };

  const create = async (author?: string) => {
    const created: any = await submission.createCollection(
      uniqueName("Import"),
      undefined,
      author,
    );
    expect(created.success).toBe(true);
    return Number(created.collection.uid);
  };

  /** An owner as Portal describes them: default + owned, default named. */
  const owner = (defaultUid: number, ...owned: number[]): DeleteScope => ({
    visibleCollections: [defaultUid, ...owned],
    writableCollections: [defaultUid, ...owned],
    defaultCollectionId: defaultUid,
    isAdmin: false,
  });
  const stranger = (defaultUid: number, ...visible: number[]): DeleteScope => ({
    visibleCollections: [defaultUid, ...visible],
    writableCollections: [defaultUid],
    defaultCollectionId: defaultUid,
    isAdmin: false,
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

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
      { factsDeleted } as any,
    );
  });

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  beforeEach(() => factsDeleted.mockClear());

  it("creates a private collection whose classification lives in itself", async () => {
    const uid = await create("benson");

    const [row, ...more] = await classification(uid);
    expect(more).toHaveLength(0);
    expect(Number(row.collection_uid)).toBe(uid);
    expect(row.rh_object_name).toBe("personal collection of facts");
    expect(row.author).toBe("benson");
    expect(
      (
        await pgPool.query(
          "SELECT 1 FROM facts WHERE lh_object_uid = $1 AND collection_uid IS NULL",
          [uid],
        )
      ).rows,
    ).toHaveLength(0);
  }, 20000);

  it("lets the owner drop it, with every fact in it, announced", async () => {
    const home = await create();
    const uid = await create();
    await thingIn(uid);
    const before = await rowsIn(uid);

    const result = await entityRetrieval.deleteCollection(
      uid,
      owner(home, uid),
    );

    expect(result.success).toBe(true);
    expect(await rowsIn(uid)).toHaveLength(0);
    expect(await classification(uid)).toHaveLength(0);
    const announced = factsDeleted.mock.calls.flatMap(([rows]) => rows);
    expect(announced.map((r: any) => Number(r.fact_uid)).sort()).toEqual(
      before.map((r: any) => Number(r.fact_uid)).sort(),
    );
  }, 20000);

  it("refuses the owner their default, and anyone a collection they don't own", async () => {
    const home = await create();
    const other = await create();
    await thingIn(other);

    expect(
      (await entityRetrieval.deleteCollection(home, owner(home, other))).error,
    ).toBe(DELETE_DENIED_MESSAGE);
    // Seen (e.g. public) but not owned
    expect(
      (await entityRetrieval.deleteCollection(other, stranger(home, other)))
        .error,
    ).toBe(DELETE_DENIED_MESSAGE);
    // Not even seen
    expect(
      (await entityRetrieval.deleteCollection(other, stranger(home))).error,
    ).toBe(DELETE_DENIED_MESSAGE);
    expect(await classification(other)).toHaveLength(1);
    expect(await classification(home)).toHaveLength(1);
  }, 20000);

  it("refuses the owner a collection while it is public", async () => {
    const home = await create();
    const uid = await create();
    const publicEntity = await pgPool.query(
      `SELECT lh_object_uid FROM facts
        WHERE lh_object_name = 'public fact collections' AND rel_type_uid = 1225
        LIMIT 1`,
    );
    await insertFacts(factService, [
      {
        lh_object_uid: uid,
        rel_type_uid: 1227,
        rh_object_uid: Number(publicEntity.rows[0].lh_object_uid),
        collection_uid: uid,
      },
    ]);

    const result = await entityRetrieval.deleteCollection(
      uid,
      owner(home, uid),
    );

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(await classification(uid)).toHaveLength(1);
  }, 20000);

  it("reports facts elsewhere that use things defined only in it, and needs a confirm", async () => {
    const home = await create();
    const uid = await create();
    const ford = await thingIn(uid);
    // In the owner's default: a fact pointing at a thing made in the import
    const [pointer] = await insertFacts(factService, [
      {
        lh_object_uid: 1,
        lh_object_name: uniqueName("Zephyr's car"),
        rel_type_uid: 1225,
        rh_object_uid: PHYSICAL_OBJECT_UID,
        collection_uid: home,
      },
    ]);
    const [reference] = await insertFacts(factService, [
      {
        lh_object_uid: Number(pointer.lh_object_uid),
        rel_type_uid: CONNECTION_REL,
        rh_object_uid: ford,
        collection_uid: home,
      },
    ]);

    const report = await entityRetrieval.getCollectionReferences(
      uid,
      owner(home, uid),
    );
    expect(report.count).toBe(1);
    expect(report.examples.map((e) => e.fact_uid)).toEqual([
      Number(reference.fact_uid),
    ]);
    // A caller who can't see the default doesn't learn about it
    expect(
      (
        await entityRetrieval.getCollectionReferences(uid, {
          visibleCollections: [uid],
          writableCollections: [uid],
          defaultCollectionId: null,
          isAdmin: false,
        })
      ).count,
    ).toBe(0);

    expect(
      (await entityRetrieval.deleteCollection(uid, owner(home, uid))).error,
    ).toBe(COLLECTION_REFERENCED_MESSAGE);
    expect(await classification(uid)).toHaveLength(1);

    const confirmed = await entityRetrieval.deleteCollection(
      uid,
      owner(home, uid),
      true,
    );
    expect(confirmed.success).toBe(true);
    // The pointing fact stays, an orphan reference (D3)
    expect(
      (
        await pgPool.query("SELECT 1 FROM facts WHERE fact_uid = $1", [
          reference.fact_uid,
        ])
      ).rows,
    ).toHaveLength(1);
  }, 30000);

  it("empties an owned collection but keeps it", async () => {
    const home = await create();
    const uid = await create();
    await thingIn(uid);
    await thingIn(uid);

    const result = await entityRetrieval.emptyCollection(uid, owner(home, uid));

    expect(result.deletedFactCount).toBe(4);
    const left = await rowsIn(uid);
    expect(left).toHaveLength(1);
    expect(Number(left[0].lh_object_uid)).toBe(uid);
    expect(Number(left[0].rel_type_uid)).toBe(1225);
    expect(factsDeleted).toHaveBeenCalledTimes(1);
  }, 20000);

  it("refuses emptying a collection facts elsewhere depend on, unless confirmed (#1314)", async () => {
    const home = await create();
    const uid = await create();
    const ford = await thingIn(uid);
    const [pointer] = await insertFacts(factService, [
      {
        lh_object_uid: 1,
        lh_object_name: uniqueName("Zephyr's car"),
        rel_type_uid: 1225,
        rh_object_uid: PHYSICAL_OBJECT_UID,
        collection_uid: home,
      },
    ]);
    const [reference] = await insertFacts(factService, [
      {
        lh_object_uid: Number(pointer.lh_object_uid),
        rel_type_uid: CONNECTION_REL,
        rh_object_uid: ford,
        collection_uid: home,
      },
    ]);
    factsDeleted.mockClear();

    await expect(
      entityRetrieval.emptyCollection(uid, owner(home, uid)),
    ).rejects.toThrow(COLLECTION_REFERENCED_MESSAGE);
    expect(await rowsIn(uid)).toHaveLength(3);
    expect(factsDeleted).not.toHaveBeenCalled();

    const result = await entityRetrieval.emptyCollection(
      uid,
      owner(home, uid),
      true,
    );
    expect(result.deletedFactCount).toBe(2);
    expect(await rowsIn(uid)).toHaveLength(1);
    // The pointing fact stays, an orphan reference, as for a confirmed drop
    expect(
      (
        await pgPool.query("SELECT 1 FROM facts WHERE fact_uid = $1", [
          reference.fact_uid,
        ])
      ).rows,
    ).toHaveLength(1);
  }, 30000);

  it("never empties the caller's default or someone else's collection", async () => {
    const home = await create();
    const other = await create();
    await thingIn(home);
    await thingIn(other);

    await expect(
      entityRetrieval.emptyCollection(home, owner(home)),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
    await expect(
      entityRetrieval.emptyCollection(other, stranger(home, other)),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
    expect(await rowsIn(home)).toHaveLength(3);
    expect(await rowsIn(other)).toHaveLength(3);
  }, 20000);
});
