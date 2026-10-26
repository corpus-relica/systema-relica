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
 * Platform: text values as invoke and binding-function arguments (#1270),
 * exercised through fixture methods (#1056).
 *
 * `invoke: m($t, phrase="…")` passes the decoded text to the called method,
 * whether the body is stored (and so goes through the method definition's
 * JSON) or sent as a dry run's `dsl` override, and a binding function takes
 * text the same way (`firstWords("…", 2)`). The inner method writes the text
 * into a 1981 fact's lh_object_name, so the stored row shows exactly what
 * arrived.
 */
describe("Text values as invoke arguments — platform E2E (#1270)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const SYNONYM = 1981;
  const INNER = "fx_addPhrase";
  const OUTER = "fx_callsWithText";
  // Commas, parentheses, an escaped quote, a $ and a non-ASCII escape.
  const TEXT = 'Trinity, "the one" (Neo\'s) $self Zoë';
  const WRITTEN = 'Trinity, \\"the one\\" (Neo\'s) $self Zo\\u00eb';

  const SELF = "let $self = $entityUid.$entityName";
  const INNER_DSL = [SELF, `$self > ${SYNONYM} > $self [lhName=$phrase]`].join(
    "\n",
  );
  const OUTER_DSL = [SELF, `invoke: ${INNER}($self, phrase="${WRITTEN}")`].join(
    "\n",
  );

  let kindUid: number;

  const phraseRows = async (phrase: string) =>
    (
      await pgPool.query(
        `SELECT fact_uid FROM facts
         WHERE lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid = $2
           AND lh_object_name = $3`,
        [kindUid, SYNONYM, phrase],
      )
    ).rows;

  const dryRun = (dsl: string) =>
    s.runtime.dryRunInvoke(
      kindUid,
      OUTER,
      {},
      [collectionUid],
      collectionUid,
      collectionUid,
      dsl,
    );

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
      name: "fx_texted",
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    // Static: the kind itself has both methods.
    await defineFixtureMethod(s.author, {
      name: INNER,
      kindUid,
      params: [{ name: "phrase", type: "string", required: true }],
      dsl: INNER_DSL,
      isStatic: true,
    });
    await defineFixtureMethod(s.author, {
      name: OUTER,
      kindUid,
      params: [],
      dsl: OUTER_DSL,
      isStatic: true,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("a stored body passes the decoded text to the called method", async () => {
    await s.runtime.invoke(
      kindUid,
      OUTER,
      {},
      [collectionUid],
      collectionUid,
      collectionUid,
    );

    expect(await phraseRows(TEXT)).toHaveLength(1);
  }, 20000);

  it("a dry run's dsl override passes text too, and writes nothing", async () => {
    const result = await dryRun(
      [SELF, `invoke: ${INNER}($self, phrase="dry, (run)")`].join("\n"),
    );

    expect(result.wouldCreate).toHaveLength(1);
    expect(result.wouldCreate[0].lh_object_name).toBe("dry, (run)");
    expect(await phraseRows("dry, (run)")).toHaveLength(0);
  }, 20000);

  it("a binding function takes text, and its value reaches the call", async () => {
    const result = await dryRun(
      [
        SELF,
        'let $opening = firstWords("Wake up, Neo. The Matrix has you", 3)',
        `invoke: ${INNER}($self, phrase=$opening)`,
      ].join("\n"),
    );

    expect(result.wouldCreate[0].lh_object_name).toBe("Wake up, Neo.…");
  }, 20000);
});
