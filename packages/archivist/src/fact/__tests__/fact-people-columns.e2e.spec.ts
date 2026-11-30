import Redis from "ioredis";
import { Pool } from "pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #1453, against the file's clone (migrations 036 to 039 applied): the
 * three create paths store a stated creator_uid (Gellish column 13) and
 * author_uid (column 6), never a default, and read them back as numbers.
 */
describe("creator and author UID columns — E2E (#1453)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let kindUid: number;

  const LINK_REL = 5754;
  const CREATOR = 1000000081;
  const AUTHOR = 1000006983;

  const unique = (prefix: string) =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const people = async (factUid: number) =>
    (
      await pgPool.query(
        `SELECT creator_uid, author_uid FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows[0];
  const pair = async () => ({
    a: await mintIndividual(s.factService, {
      name: unique("fx people a"),
      kindUid,
      collectionUid,
    }),
    b: await mintIndividual(s.factService, {
      name: unique("fx people b"),
      kindUid,
      collectionUid,
    }),
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_people_columns",
      parentUid: 730044,
      parentName: "physical object",
      collectionUid,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("the three create paths store a stated creator_uid and author_uid, and none when unstated", async () => {
    const stated = { creator_uid: CREATOR, author_uid: AUTHOR };
    const results: Array<{ path: string; fact: any; stated: boolean }> = [];
    for (const withPeople of [true, false]) {
      const extra = withPeople ? stated : {};
      const one = await pair();
      const [batch] = await insertFacts(s.factService, [
        {
          lh_object_uid: one.a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: one.b.uid,
          collection_uid: collectionUid,
          ...extra,
        } as any,
      ]);
      results.push({
        path: "submitBinaryFacts",
        fact: batch,
        stated: withPeople,
      });

      const two = await pair();
      const single = await s.factService.submitBinaryFact(
        {
          lh_object_uid: two.a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: two.b.uid,
          collection_uid: collectionUid,
          ...extra,
        } as any,
        null,
      );
      results.push({
        path: "submitBinaryFact",
        fact: single,
        stated: withPeople,
      });

      const three = await pair();
      const related = await s.factService.relateByTriple(
        three.a.uid,
        LINK_REL,
        three.b.uid,
        { collection_uid: collectionUid, ...extra } as any,
        null,
      );
      results.push({
        path: "relateByTriple",
        fact: related,
        stated: withPeople,
      });
    }

    for (const { path, fact, stated: withPeople } of results) {
      const row = await people(Number(fact.fact_uid));
      const want = withPeople
        ? { creator_uid: String(CREATOR), author_uid: String(AUTHOR) }
        : { creator_uid: null, author_uid: null };
      expect([path, row]).toEqual([path, want]);
    }
    // the service answers them as numbers
    const answered = results.filter((r) => r.stated);
    for (const { path, fact } of answered) {
      expect([path, Number(fact.creator_uid)]).toEqual([path, CREATOR]);
    }
  }, 60000);
});
