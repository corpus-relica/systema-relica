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
import {
  EntityRetrievalService,
  RENAME_COLLECTION_REFUSAL,
  RENAME_METHOD_REFUSAL,
} from "../entity-retrieval.service";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";

/**
 * #1074: who may rename an entity, against the file's clone. Every fact
 * defining the entity must be in a collection the caller may write; then
 * collection entities and method definitions are refused for everyone.
 */
describe("entity rename authorization — E2E (#1074)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let submission: SubmissionService;
  let entityRetrieval: EntityRetrievalService;
  let home: number;

  const PHYSICAL_OBJECT_UID = 730044;

  const uniqueName = (prefix: string) =>
    `${prefix}_rename_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** Every name the facts carry for `uid`, on either side. */
  const namesOf = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT lh_object_name AS name FROM facts WHERE lh_object_uid = $1
         UNION
         SELECT rh_object_name FROM facts WHERE rh_object_uid = $1`,
        [uid],
      )
    ).rows.map((row) => row.name);

  /** A personal collection, as signup creates it. */
  const personalCollection = async () => {
    const created: any = await submission.createPersonalCollection(
      uniqueName("Personal"),
    );
    expect(created.success).toBe(true);
    return Number(created.collection.uid);
  };

  /** A kind defined in `collectionUid`, with one individual referencing it. */
  const kindIn = async (collectionUid: number) => {
    const name = uniqueName("Kind");
    const { uid } = await mintKind(factService, {
      name,
      parentUid: PHYSICAL_OBJECT_UID,
      collectionUid,
    });
    await mintIndividual(factService, {
      name: uniqueName("Instance"),
      kindUid: uid,
      kindName: name,
      collectionUid,
    });
    return { uid, name };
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
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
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

  it("lets the owner rename a kind defined in their own default, everywhere it is named", async () => {
    const own = await personalCollection();
    const { uid } = await kindIn(own);
    const name = uniqueName("Renamed");

    const result = await entityRetrieval.renameEntity(
      uid,
      name,
      user(own, home),
    );

    expect(result.success).toBe(true);
    expect(await namesOf(uid)).toEqual([name]);
  }, 20000);

  it("refuses a non-admin a kind defined in another visible collection, and changes nothing", async () => {
    const own = await personalCollection();
    const { uid, name } = await kindIn(home);

    const result = await entityRetrieval.renameEntity(
      uid,
      uniqueName("Hijacked"),
      user(own, home),
    );

    // The collection is visible, so the denial names it (#1340).
    expect(result.success).toBe(false);
    expect(result.error).toMatch(
      new RegExp(
        `^${UPDATE_DENIED_MESSAGE}: "${name}" is defined in ".+", which you can't change\\.$`,
      ),
    );
    expect(await namesOf(uid)).toEqual([name]);
  }, 20000);

  it("lets an admin rename a kind defined in a collection they can see", async () => {
    const own = await personalCollection();
    const { uid } = await kindIn(home);
    const name = uniqueName("AdminRenamed");

    const result = await entityRetrieval.renameEntity(
      uid,
      name,
      admin(own, home),
    );

    expect(result.success).toBe(true);
    expect(await namesOf(uid)).toEqual([name]);
  }, 20000);

  it("refuses a collection entity, even to its owner", async () => {
    const own = await personalCollection();
    const before = await namesOf(own);

    const result = await entityRetrieval.renameEntity(
      own,
      uniqueName("Renamed"),
      user(own, home),
    );

    expect(result.error).toBe(RENAME_COLLECTION_REFUSAL);
    expect(await namesOf(own)).toEqual(before);
  }, 20000);

  it("refuses a method definition, even to its owner (#1077)", async () => {
    const own = await personalCollection();
    // The method-definition kind, found the way MethodRegistry finds it
    const methodDefKind = Number(
      (
        await pgPool.query(
          `SELECT lh_object_uid FROM facts
           WHERE rel_type_uid = 1146 AND rh_object_uid = 911621
             AND lh_object_name = 'Relica method definition' LIMIT 1`,
        )
      ).rows[0].lh_object_uid,
    );
    const name = uniqueName("method");
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid: methodDefKind,
      kindName: "Relica method definition",
      collectionUid: own,
    });

    const result = await entityRetrieval.renameEntity(
      uid,
      uniqueName("Renamed"),
      user(own, home),
    );

    expect(result.error).toBe(RENAME_METHOD_REFUSAL);
    expect(await namesOf(uid)).toEqual([name]);
  }, 20000);
});
