import Redis from "ioredis";
import { Pool } from "pg";
import { FactSchema } from "@relica/websocket-contracts";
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
 * #1453: what a fact's dates look like on the way out, against the file's
 * clone. Split from `fact-history-schema.e2e.spec.ts` by #29: that file
 * reads the schema only and passes on a text install today, while this one
 * writes and reads facts through Archivist's services, which run on text UIDs
 * with #30 (the UIDs below are still numbers).
 */
describe("fact dates on the wire — E2E (#1453)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 30000);

  it("dates read back as ISO text or null and pass the contract", async () => {
    const collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    const kindUid = await mintFixtureKind(s.factService, {
      name: "fx_history_schema_dates",
      parentUid: 730044,
      parentName: "physical object",
      collectionUid,
    });
    const thing = await mintIndividual(s.factService, {
      name: "fx history schema thing",
      kindUid,
      collectionUid,
      effective_from: "1999-05-04",
    });
    const [link] = await insertFacts(s.factService, [
      {
        lh_object_uid: thing.uid,
        rel_type_uid: 5754,
        rh_object_uid: kindUid,
        collection_uid: collectionUid,
      },
    ]);
    // a library fact whose start migration 036 converted, and two new ones
    const library = Number(
      (
        await pgPool.query(
          `SELECT fact_uid FROM facts WHERE fact_uid < 2000000000
             AND effective_from IS NOT NULL ORDER BY fact_uid LIMIT 1`,
        )
      ).rows[0].fact_uid,
    );
    // submitBinaryFact's own answer: what a wire create (fact:create,
    // fact:submitFact) sends back
    const other = await mintIndividual(s.factService, {
      name: "fx history schema other thing",
      kindUid,
      collectionUid,
    });
    const created: any = await s.factService.submitBinaryFact(
      {
        lh_object_uid: thing.uid,
        rel_type_uid: 5754,
        rh_object_uid: other.uid,
        collection_uid: collectionUid,
        effective_from: "2001-02-03T04:05:06Z",
      } as any,
      null,
    );
    const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const answers: Array<[string, unknown]> = [
      ["submitBinaryFact's answer", created],
    ];
    for (const factUid of [
      library,
      thing.factUid,
      Number(link.fact_uid),
      Number(created.fact_uid),
    ]) {
      answers.push([
        `read of ${factUid}`,
        await s.gellishBaseService._getFactInternal(factUid),
      ]);
    }
    for (const [factUid, read] of answers) {
      const wire = JSON.parse(JSON.stringify(read));
      for (const column of ["effective_from", "latest_update"]) {
        const value = wire[column];
        expect([factUid, column, value === null || ISO.test(value)]).toEqual([
          factUid,
          column,
          true,
        ]);
      }
      const dates = FactSchema.pick({
        effective_from: true,
        latest_update: true,
      }).safeParse(wire);
      expect([factUid, dates.success]).toEqual([factUid, true]);
    }
    const stated = JSON.parse(
      JSON.stringify(
        await s.gellishBaseService._getFactInternal(thing.factUid),
      ),
    );
    expect(stated.effective_from).toBe("1999-05-04T00:00:00.000Z");
    const link2 = JSON.parse(
      JSON.stringify(
        await s.gellishBaseService._getFactInternal(Number(link.fact_uid)),
      ),
    );
    expect(link2.effective_from).toBeNull();
    const answered = JSON.parse(JSON.stringify(created));
    expect(answered.effective_from).toBe("2001-02-03T04:05:06.000Z");
    expect(answered.latest_update).toMatch(ISO);
  }, 60000);
});
