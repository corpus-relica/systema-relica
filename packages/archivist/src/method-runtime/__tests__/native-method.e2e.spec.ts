import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: native (TS-backed) method dispatch (#871), exercised through a
 * fixture method (#1056).
 *
 * `fx_requiredRoles` is a static method whose definition names the existing
 * NATIVE_READERS key `getRequiredRoles`. The reader is platform code: it
 * walks the 1146 hierarchy closest-first for the 4731 / 4733 required-role
 * facts. Dispatch must call it instead of the interpreter, and its returnMap
 * must be graph currency: fact UIDs that the real resolver hydrates into
 * ResolvedFacts, like a DSL method's.
 *
 * Fixture: fx_relBase ⊂ relation (the mount, declares no roles);
 * fx_relR ⊂ fx_relBase requires fx_role1 / fx_role2; fx_relRsub ⊂ fx_relR
 * declares nothing; fx_relEmpty ⊂ fx_relBase declares nothing, so it climbs
 * to the roles 2850 itself requires.
 */
describe("native method dispatch — platform E2E (#1056)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const REQ_ROLE1 = 4731;
  const REQ_ROLE2 = 4733;
  const RELATOR = 4729; // 2850's own required role-1
  const RELATED = 4824; // 2850's own required role-2

  const METHOD = "fx_requiredRoles";

  let relR: number;
  let relRsub: number;
  let relEmpty: number;
  let role1: number;
  let role2: number;
  let role1FactUid: number;
  let role2FactUid: number;

  const kind = (name: string, parentUid: number) =>
    mintFixtureKind(s.factService, { name, parentUid, collectionUid });

  const invoke = async (kindUid: number): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      kindUid,
      METHOD,
      {},
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const resolve = (raw: any): Promise<any> =>
    s.resolution.resolve(raw, [collectionUid]);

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

    const relBase = await kind("fx_relBase", RELATION_ROOT_UID);
    relR = await kind("fx_relR", relBase);
    relRsub = await kind("fx_relRsub", relR);
    relEmpty = await kind("fx_relEmpty", relBase);
    role1 = await kind("fx_role1", ROLE_ROOT_UID);
    role2 = await kind("fx_role2", ROLE_ROOT_UID);
    const [r1, r2] = await insertFacts(s.factService, [
      {
        lh_object_uid: relR,
        rel_type_uid: REQ_ROLE1,
        rh_object_uid: role1,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: relR,
        rel_type_uid: REQ_ROLE2,
        rh_object_uid: role2,
        collection_uid: collectionUid,
      },
    ]);
    role1FactUid = Number(r1.fact_uid);
    role2FactUid = Number(r2.fact_uid);

    // Static (1727): the relation kind itself has the method.
    await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid: relBase,
      native: "getRequiredRoles",
      returns: [{ key: "role1" }, { key: "role2" }],
      isStatic: true,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("dispatches to the native reader, which returns fact UIDs as currency", async () => {
    const raw = await invoke(relR);

    expect(Number(raw.returnMap?.role1)).toBe(role1FactUid);
    expect(Number(raw.returnMap?.role2)).toBe(role2FactUid);
  }, 20000);

  it("hydrates through the real resolver into genuine ResolvedFacts", async () => {
    const resolved = await resolve(await invoke(relR));

    expect(resolved.type).toBe("resolved");
    expect(resolved.facts).toHaveLength(2);
    expect(resolved.returnMap.role1).toMatchObject({
      _factUid: role1FactUid,
      lh: { _uid: relR },
      rel: { _uid: REQ_ROLE1 },
      rh: { _uid: role1 },
    });
    expect(resolved.returnMap.role2).toMatchObject({
      _factUid: role2FactUid,
      lh: { _uid: relR },
      rel: { _uid: REQ_ROLE2 },
      rh: { _uid: role2 },
    });
  }, 20000);

  it("walks closest-first: a subtype that declares nothing gets its ancestor’s facts", async () => {
    const raw = await invoke(relRsub);
    expect(Number(raw.returnMap?.role1)).toBe(role1FactUid);
    expect(Number(raw.returnMap?.role2)).toBe(role2FactUid);

    const resolved = await resolve(raw);
    expect(resolved.returnMap.role1.lh._uid).toBe(relR);
    expect(resolved.returnMap.role2.lh._uid).toBe(relR);
  }, 20000);

  it("climbs to the roles 2850 itself requires when no ancestor declares any", async () => {
    const resolved = await resolve(await invoke(relEmpty));

    expect(resolved.returnMap.role1).toMatchObject({
      lh: { _uid: RELATION_ROOT_UID },
      rh: { _uid: RELATOR },
    });
    expect(resolved.returnMap.role2).toMatchObject({
      lh: { _uid: RELATION_ROOT_UID },
      rh: { _uid: RELATED },
    });
  }, 20000);
});
