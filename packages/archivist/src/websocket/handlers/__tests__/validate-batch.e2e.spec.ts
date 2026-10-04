import { Pool } from "pg";
import Redis from "ioredis";
import { DeleteScope } from "@relica/websocket-contracts";
import { FactHandlers } from "../fact.handlers";
import { GraphServicePg } from "../../../graph/graph.service.pg";
import { e2ePool, e2eRedis } from "../../../../test/e2e/harness";
import { buildMethodServices } from "../../../../test/e2e/method-services";

/**
 * #1105: fact:validateBatch answers what fact:submitBatch would say about the
 * same facts, and writes nothing: no rows, no UIDs reserved.
 */
describe("fact:validateBatch, a dry run of fact:submitBatch — E2E (#1105)", () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const token = `vb${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let handlers: FactHandlers;
  let collection: number;
  let scope: DeleteScope;

  // A new kind (temporary UID); relation and supertype names left blank.
  const newKind = (temp: number, name: string) => ({
    lh_object_uid: temp,
    lh_object_name: `${token} ${name}`,
    rel_type_uid: 1146,
    rh_object_uid: PHYSICAL_OBJECT_UID,
    collection_uid: collection,
  });
  // The supertype under a name it doesn't have.
  const misnamed = () => ({
    ...newKind(2, "misnamed"),
    rh_object_name: `${token} not its name`,
  });

  const snapshot = async () => {
    const { rows } = await pgPool.query(
      `SELECT (SELECT count(*) FROM facts) AS facts,
              (SELECT last_value FROM fact_uid_seq) AS fact_seq,
              (SELECT last_value FROM entity_uid_seq) AS entity_seq`,
    );
    return rows[0];
  };

  const tokenFacts = async () =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE lh_object_name LIKE $1`,
          [`${token}%`],
        )
      ).rows[0].count,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    handlers = new FactHandlers(
      services.factService,
      services.gellishBaseService,
    );

    const { rows } = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 1`,
    );
    collection = Number(rows[0].collection_uid);
    scope = {
      visibleCollections: [collection],
      writableCollections: [collection],
      isAdmin: false,
    };
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("rejects what submit rejects, in the same words, and writes nothing", async () => {
    const before = await snapshot();
    const dryRun = await handlers.handleFactValidateBatch(
      { facts: [newKind(1, "kept"), misnamed()] },
      {} as any,
    );
    expect(await snapshot()).toEqual(before);

    expect(dryRun.valid).toBe(false);
    expect(dryRun.validationErrors).toHaveLength(1);
    expect(dryRun.validationErrors[0]).toMatchObject({ index: 1, field: "rh" });

    const submit = await handlers.handleFactSubmitBatch(
      { facts: [newKind(1, "kept"), misnamed()], callerScope: scope },
      {} as any,
    );
    expect(submit).toEqual({
      success: false,
      message: dryRun.message,
      validationErrors: dryRun.validationErrors,
    });
    expect(await tokenFacts()).toBe(0);
  });

  it("accepts what submit then writes, filling in the same names, and writes nothing itself", async () => {
    const before = await snapshot();
    const dryRun = await handlers.handleFactValidateBatch(
      { facts: [newKind(1, "accepted")] },
      {} as any,
    );
    expect(dryRun).toEqual({ valid: true, validationErrors: [] });
    expect(await snapshot()).toEqual(before);
    expect(await tokenFacts()).toBe(0);

    const submit = (await handlers.handleFactSubmitBatch(
      { facts: [newKind(1, "accepted")], callerScope: scope },
      {} as any,
    )) as { facts: any[] };
    expect(submit.facts).toHaveLength(1);
    // Both filled the blank names from the UIDs before validating.
    expect(submit.facts[0].rel_type_name).toBeTruthy();
    expect(submit.facts[0].rh_object_name).toBe("physical object");
    expect(await tokenFacts()).toBe(1);
  });
});
