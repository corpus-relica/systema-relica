import Redis from "ioredis";
import { Pool } from "pg";
import { UPDATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: the native `renameEntity` reader (#1262), exercised through a
 * fixture method. It renames through EntityRetrievalService.renameEntity with
 * the invoker's scope (#1074), inside the run's transaction: a dry run rolls
 * it back, and so does a failure later in an enclosing committing run.
 *
 * Fixture: fx_named ⊂ physical object, carrying `fx_rename` (instance, native
 * "renameEntity"); individuals of fx_named in the test's collection.
 */
describe("native rename — platform E2E (#1262)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let otherCollectionUid: number;
  let kindUid: number;

  const PHYSICAL_OBJECT = 730044;
  const METHOD = "fx_rename";

  const individual = async (name: string) =>
    (await mintIndividual(s.factService, { name, kindUid, collectionUid })).uid;

  /** The names every fact about `uid` carries for it, on either side. */
  const namesOf = async (uid: number): Promise<string[]> =>
    (
      await pgPool.query(
        `SELECT DISTINCT name FROM (
           SELECT lh_object_name AS name FROM facts WHERE lh_object_uid = $1
           UNION ALL
           SELECT rh_object_name FROM facts WHERE rh_object_uid = $1) n`,
        [uid],
      )
    ).rows.map((r) => r.name);

  /** As the owner of the test's collection (it is their default). */
  const rename = (uid: number, name: unknown, owner = collectionUid) =>
    s.runtime.invoke(uid, METHOD, { name }, [collectionUid], owner, owner);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    const collections = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
          ORDER BY collection_uid LIMIT 2`,
      )
    ).rows.map((r) => Number(r.collection_uid));
    [collectionUid, otherCollectionUid] = collections;

    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_named",
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid,
      params: [{ name: "name", type: "string", required: true }],
      native: "renameEntity",
      returns: [{ key: "entity" }],
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("renames the thing on every fact and returns it", async () => {
    const uid = await individual("fx Fido");

    const resolved: any = await rename(uid, "  fx Rex ");

    expect(Number(resolved.raw.returnMap.entity)).toBe(uid);
    expect(await namesOf(uid)).toEqual(["fx Rex"]);
  }, 20000);

  it("a dry run renames nothing", async () => {
    const uid = await individual("fx Spot");

    const dry = await s.runtime.dryRunInvoke(
      uid,
      METHOD,
      { name: "fx Patch" },
      [collectionUid],
      collectionUid,
      collectionUid,
    );

    expect(dry.wouldCreate).toEqual([]);
    expect(dry.wouldDelete).toEqual([]);
    expect(await namesOf(uid)).toEqual(["fx Spot"]);
  }, 20000);

  it("is undone when the enclosing committing run fails later", async () => {
    const uid = await individual("fx Buddy");

    await expect(
      s.graphService.runCommitted(async () => {
        await rename(uid, "fx Max");
        throw new Error("a later step failed");
      }),
    ).rejects.toThrow("a later step failed");

    expect(await namesOf(uid)).toEqual(["fx Buddy"]);
  }, 20000);

  it("keeps #1074's rule: a caller who can't write the defining fact is refused", async () => {
    const uid = await individual("fx Lassie");

    await expect(rename(uid, "fx Lady", otherCollectionUid)).rejects.toThrow(
      UPDATE_DENIED_MESSAGE,
    );
    expect(await namesOf(uid)).toEqual(["fx Lassie"]);
  }, 20000);

  it("refuses an empty name", async () => {
    const uid = await individual("fx Toby");

    await expect(rename(uid, "   ")).rejects.toThrow(
      "rename: the new name is empty",
    );
    expect(await namesOf(uid)).toEqual(["fx Toby"]);
  }, 20000);
});
