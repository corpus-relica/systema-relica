import * as fs from "fs";
import * as path from "path";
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
import { pgServer } from "../../../test/e2e/template";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #1453, against the file's clone (a dev dump with 036 to 039 applied by the
 * template): the history schema as Postgres sees it, a fresh install from
 * db/init.sql compared with it, and what a fact's dates look like on the way
 * out.
 */
const ROOT = path.resolve(__dirname, "../../../../..");
const HISTORY = ["036", "037", "038", "039"];
const migrationText = (n: string) => {
  const dir = path.join(ROOT, "db/migrations");
  const file = fs.readdirSync(dir).find((f) => f.startsWith(`${n}_`))!;
  return fs.readFileSync(path.join(dir, file), "utf8");
};

/** The definitions to compare: columns, indexes and the view */
const schemaOf = async (pool: Pool) => {
  const columns = (
    await pool.query(
      `SELECT table_name, ordinal_position, column_name, data_type,
              character_maximum_length, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('facts', 'fact_history')
        ORDER BY table_name, ordinal_position`,
    )
  ).rows;
  const indexes = (
    await pool.query(
      `SELECT tablename, indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND tablename IN ('facts', 'fact_history')
        ORDER BY tablename, indexname`,
    )
  ).rows;
  const view = (
    await pool.query(`SELECT pg_get_viewdef('public.fact_rows'::regclass) AS v`)
  ).rows[0].v;
  return { columns, indexes, view };
};

describe("history schema on the migrated clone — E2E (#1453)", () => {
  let pgPool: Pool;
  let fresh: Pool | undefined;
  let freshName: string;
  let redis: Redis;
  let s: MethodServices;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    freshName = `${(await pgPool.query(`SELECT current_database() AS d`)).rows[0].d}_fresh`;
  }, 60000);

  // No data cleanup: the clone is dropped after the file; the fresh install
  // made below is dropped here.
  afterAll(async () => {
    await fresh?.end();
    await pgPool?.query(`DROP DATABASE IF EXISTS "${freshName}" WITH (FORCE)`);
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 30000);

  it("the clone has timestamptz dates, the three new columns and fact_history", async () => {
    const { rows } = await pgPool.query(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'facts'
          AND column_name IN ('effective_from', 'latest_update', 'reason', 'creator_uid', 'author_uid')
        ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: "author_uid", data_type: "bigint" },
      { column_name: "creator_uid", data_type: "bigint" },
      { column_name: "effective_from", data_type: "timestamp with time zone" },
      { column_name: "latest_update", data_type: "timestamp with time zone" },
      { column_name: "reason", data_type: "text" },
    ]);
    expect(
      (await pgPool.query(`SELECT to_regclass('public.fact_history') AS t`))
        .rows[0].t,
    ).toBe("fact_history");
  });

  it("facts and fact_history have identical columns", async () => {
    const { columns } = await schemaOf(pgPool);
    const of = (table: string) =>
      columns
        .filter((c: any) => c.table_name === table)
        .map(({ table_name, ...column }: any) => column);
    expect(of("facts").length).toBeGreaterThan(30);
    expect(of("fact_history")).toEqual(of("facts"));
  });

  it("fact_rows shows facts as not ended and a copy in fact_history as ended", async () => {
    const client = await pgPool.connect();
    try {
      await client.query("BEGIN");
      const { rows: before } = await client.query(
        `SELECT ended, count(*)::int AS n FROM fact_rows GROUP BY ended ORDER BY ended`,
      );
      const facts = Number(
        (await client.query(`SELECT count(*) AS n FROM facts`)).rows[0].n,
      );
      expect(before).toEqual([{ ended: false, n: facts }]);
      const copyOne =
        // e2e-policy-exception: nothing ends a fact yet (#1453); rolled back below
        "INSERT INTO fact_history SELECT * FROM facts ORDER BY fact_uid LIMIT 1";
      await client.query(copyOne);
      const { rows: after } = await client.query(
        `SELECT ended, count(*)::int AS n FROM fact_rows GROUP BY ended ORDER BY ended`,
      );
      expect(after).toEqual([
        { ended: false, n: facts },
        { ended: true, n: 1 },
      ]);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("a fresh install from db/init.sql has the same schema as the migrated clone", async () => {
    await pgPool.query(`DROP DATABASE IF EXISTS "${freshName}" WITH (FORCE)`);
    await pgPool.query(`CREATE DATABASE "${freshName}" TEMPLATE template0`);
    // e2e-policy-exception: a second database, the fresh install (dropped in afterAll)
    fresh = new Pool({ ...pgServer(), database: freshName, max: 1 });
    await fresh.query(fs.readFileSync(path.join(ROOT, "db/init.sql"), "utf8"));
    expect(await schemaOf(fresh)).toEqual(await schemaOf(pgPool));
  }, 60000);

  it("036 to 039 applied to a fresh install change nothing", async () => {
    expect(fresh).toBeDefined();
    const before = await schemaOf(fresh!);
    for (const n of HISTORY) await fresh!.query(migrationText(n));
    expect(await schemaOf(fresh!)).toEqual(before);
  }, 60000);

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
