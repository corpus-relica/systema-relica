import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: the `[lhName=$param]` bracket on a fact step (#872) and on a
 * `query:` binding (#894), exercised through a fixture method (#1056).
 *
 * On a write, it stores a parameter in lh_object_name instead of the LH
 * entity's own name, which is how a self-referential 1981/1986 fact carries a
 * phrase. On a read, it filters the query's rows by lh_object_name, so a guard
 * can tell "this phrase already exists" from "some phrase exists".
 */
describe("[lhName=] on fact steps and queries — platform E2E (#1056)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const SYNONYM = 1981;
  const METHOD = "fx_addPhrase";
  const KIND_NAME = "fx_phrased";

  // Written only when no fact with this phrase exists yet.
  const DSL = [
    "let $self = $entityUid.$entityName",
    `let $existing = query: $self > ${SYNONYM} > $self [lhName=$phrase]`,
    "if: $existing not_exists",
    `  $self > ${SYNONYM} > $self [lhName=$phrase]`,
  ].join("\n");

  let kindUid: number;

  const addPhrase = async (phrase: string): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      kindUid,
      METHOD,
      { phrase },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const phraseRows = async (phrase?: string) =>
    (
      await pgPool.query(
        `SELECT fact_uid, lh_object_name, rh_object_name FROM facts
         WHERE lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid = $2
           AND ($3::text IS NULL OR lh_object_name = $3)`,
        [kindUid, SYNONYM, phrase ?? null],
      )
    ).rows;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    kindUid = await mintFixtureKind(s.factService, {
      name: KIND_NAME,
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    // Static: the kind itself has the method.
    await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid,
      params: [{ name: "phrase", type: "string", required: true }],
      dsl: DSL,
      isStatic: true,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("a write stores the parameter in lh_object_name, not the entity’s own name", async () => {
    const result = await addPhrase("fx first phrase");

    expect(result.createdFacts).toHaveLength(1);
    const [row] = await phraseRows("fx first phrase");
    expect(Number(row.fact_uid)).toBe(Number(result.createdFacts[0]));
    expect(row.rh_object_name).toBe(KIND_NAME);
  }, 20000);

  it("a read filters by lh_object_name: the same phrase is found, so nothing is written", async () => {
    await addPhrase("fx repeated phrase");

    const again = await addPhrase("fx repeated phrase");

    expect(again.createdFacts ?? []).toHaveLength(0);
    expect(await phraseRows("fx repeated phrase")).toHaveLength(1);
  }, 20000);

  it("a read filters by lh_object_name: a different phrase is not found, so it is written", async () => {
    const before = (await phraseRows()).length;

    const other = await addPhrase("fx another phrase");

    expect(other.createdFacts).toHaveLength(1);
    expect(await phraseRows()).toHaveLength(before + 1);
  }, 20000);
});
