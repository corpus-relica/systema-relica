import * as fs from "fs";
import * as path from "path";
import { Pool } from "pg";
import { e2ePool } from "../../../test/e2e/harness";
import { pgServer } from "../../../test/e2e/template";

/**
 * #1453 and #29, against the file's clone: the schema as Postgres sees it,
 * and a fresh install from db/init.sql compared with it. The clone is a dump
 * of dev whose UID columns the template turned to text
 * (`test/e2e/dev-to-text-uids.sql`), so the two must agree column for column,
 * collation and index included. This file reads the schema only: it needs no
 * Archivist service, so it passes on a text install before Archivist's own
 * queries do (#30). A fact's dates on the wire are in
 * `fact-dates-on-the-wire.e2e.spec.ts`.
 */
const ROOT = path.resolve(__dirname, "../../../../..");
const migrationText = (n: string) => {
  const dir = path.join(ROOT, "db/migrations");
  const file = fs.readdirSync(dir).find((f) => f.startsWith(`${n}_`))!;
  return fs.readFileSync(path.join(dir, file), "utf8");
};
const UID_COLUMNS = [
  "author_uid",
  "collection_uid",
  "creator_uid",
  "fact_uid",
  "language_uid",
  "lh_context_uid",
  "lh_object_uid",
  "lh_role_uid",
  "rel_type_uid",
  "rh_object_uid",
  "rh_role_uid",
  "successor_uid",
  "uom_uid",
  "validity_context_uid",
];

/** docs/dev/text-uid-schema.check.sql: one row per problem, none when right */
const schemaProblems = async (pool: Pool) =>
  (
    await pool.query(
      fs.readFileSync(
        path.join(ROOT, "docs/dev/text-uid-schema.check.sql"),
        "utf8",
      ),
    )
  ).rows;

/** The definitions to compare: columns, indexes and the view */
const schemaOf = async (pool: Pool) => {
  const columns = (
    await pool.query(
      `SELECT table_name, ordinal_position, column_name, data_type,
              collation_name, character_maximum_length, is_nullable,
              column_default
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

describe("the facts schema on the clone and on a fresh install — E2E (#1453, #29)", () => {
  let pgPool: Pool;
  let fresh: Pool | undefined;
  let freshName: string;

  beforeAll(async () => {
    pgPool = e2ePool();
    freshName = `${(await pgPool.query(`SELECT current_database() AS d`)).rows[0].d}_fresh`;
  }, 60000);

  // No data cleanup: the clone is dropped after the file; the fresh install
  // made below is dropped here.
  afterAll(async () => {
    await fresh?.end();
    await pgPool?.query(`DROP DATABASE IF EXISTS "${freshName}" WITH (FORCE)`);
    await pgPool?.end();
  }, 30000);

  it("the clone has text UIDs, timestamptz dates, the three new columns and fact_history", async () => {
    const { rows } = await pgPool.query(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'facts'
          AND column_name IN ('effective_from', 'latest_update', 'reason', 'creator_uid', 'author_uid')
        ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: "author_uid", data_type: "text" },
      { column_name: "creator_uid", data_type: "text" },
      { column_name: "effective_from", data_type: "timestamp with time zone" },
      { column_name: "latest_update", data_type: "timestamp with time zone" },
      { column_name: "reason", data_type: "text" },
    ]);
    expect(
      (await pgPool.query(`SELECT to_regclass('public.fact_history') AS t`))
        .rows[0].t,
    ).toBe("fact_history");
  });

  it("every UID column of facts and fact_history is text with collation C (#29)", async () => {
    const { columns } = await schemaOf(pgPool);
    for (const table of ["facts", "fact_history"]) {
      const uids = columns
        .filter(
          (c: any) => c.table_name === table && /_uid$/.test(c.column_name),
        )
        .map((c: any) => [c.column_name, c.data_type, c.collation_name])
        .sort();
      expect([table, uids]).toEqual([
        table,
        UID_COLUMNS.map((name) => [name, "text", "C"]),
      ]);
    }
  });

  it("the schema check finds nothing wrong on the clone (#29)", async () => {
    expect(await schemaProblems(pgPool)).toEqual([]);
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

  it("a fresh install from db/init.sql has the same schema as the clone", async () => {
    await pgPool.query(`DROP DATABASE IF EXISTS "${freshName}" WITH (FORCE)`);
    await pgPool.query(`CREATE DATABASE "${freshName}" TEMPLATE template0`);
    // e2e-policy-exception: a second database, the fresh install (dropped in afterAll)
    fresh = new Pool({ ...pgServer(), database: freshName, max: 1 });
    await fresh.query(fs.readFileSync(path.join(ROOT, "db/init.sql"), "utf8"));
    expect(await schemaOf(fresh)).toEqual(await schemaOf(pgPool));
  }, 60000);

  it("the schema check finds nothing wrong on a fresh install (#29)", async () => {
    expect(fresh).toBeDefined();
    expect(await schemaProblems(fresh!)).toEqual([]);
  });

  it("migration 036 fails on a text install and changes nothing (#29)", async () => {
    expect(fresh).toBeDefined();
    const before = await schemaOf(fresh!);
    // 001 to 039 were written for bigint UIDs and are never applied to a
    // text install (db/migrations/README.md). 036 can't be by mistake: it
    // compares a UID with a number inside its own transaction.
    const client = await fresh!.connect();
    try {
      await expect(client.query(migrationText("036"))).rejects.toThrow(
        /operator does not exist: text < integer/,
      );
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    expect(await schemaOf(fresh!)).toEqual(before);
  }, 60000);
});
