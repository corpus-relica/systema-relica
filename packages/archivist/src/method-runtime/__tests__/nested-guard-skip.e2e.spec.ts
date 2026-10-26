import Redis from "ioredis";
import { Pool } from "pg";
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
 * Platform: a nested `invoke:` whose callee guard-skips is swallowed (#727),
 * exercised through fixture methods (#1056). The caller carries on with no
 * facts from that call and no error, so a method may call another that may
 * have nothing to do. (setOccurrenceEnd was the example until #1349: it now
 * always records the end, or refuses.)
 */
describe("nested invoke with a guard-skipping callee — platform E2E (#1056)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const CALLEE_REL = 1981;
  const CALLER_REL = 1986;

  // Writes one fact, but only when given a marker.
  const CALLEE_DSL = [
    "let $self = $entityUid.$entityName",
    "guard: $marker exists",
    `$self > ${CALLEE_REL} > $self`,
  ].join("\n");

  // Calls the callee without a marker, then writes its own fact.
  const CALLER_DSL = [
    "let $self = $entityUid.$entityName",
    "invoke: fx_callee($self)",
    `$self > ${CALLER_REL} > $self`,
  ].join("\n");

  let kindUid: number;
  let individual: number;

  const invoke = async (
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      individual,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const relsOf = async (): Promise<number[]> =>
    (
      await pgPool.query(
        `SELECT rel_type_uid FROM facts
         WHERE lh_object_uid = $1 AND rh_object_uid = $1 ORDER BY fact_uid`,
        [individual],
      )
    ).rows.map((row) => Number(row.rel_type_uid));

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
      name: "fx_nestingKind",
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_callee",
      kindUid,
      params: [{ name: "marker", type: "string", required: false }],
      dsl: CALLEE_DSL,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_caller",
      kindUid,
      dsl: CALLER_DSL,
    });
  }, 60000);

  beforeEach(async () => {
    ({ uid: individual } = await mintIndividual(s.factService, {
      name: "fx_nested",
      kindUid,
      kindName: "fx_nestingKind",
      collectionUid,
    }));
  });

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("the callee writes when its guard passes (control)", async () => {
    const result = await invoke("fx_callee", { marker: "yes" });

    expect(result.guardSkipped).not.toBe(true);
    expect(await relsOf()).toEqual([CALLEE_REL]);
  }, 20000);

  it("the callee guard-skips on its own when the guard fails", async () => {
    const result = await invoke("fx_callee");

    expect(result.guardSkipped).toBe(true);
    expect(await relsOf()).toEqual([]);
  }, 20000);

  it("a caller carries on after its callee guard-skips: no error, only its own fact", async () => {
    const result = await invoke("fx_caller");

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts).toHaveLength(1);
    expect(await relsOf()).toEqual([CALLER_REL]);
  }, 20000);
});
