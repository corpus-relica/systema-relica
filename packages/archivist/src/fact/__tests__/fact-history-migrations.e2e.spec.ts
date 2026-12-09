import * as fs from "fs";
import * as path from "path";
import { Pool, PoolClient } from "pg";
import { e2ePool } from "../../../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * #1453, inside the file's clone: migrations 036 to 039 run on a scratch
 * schema (`m1453`) built with the OLD fact schema (varchar dates, no reason,
 * creator_uid or author_uid, no fact_history) and crafted rows, through one
 * dedicated client whose search_path is the scratch schema, so the files run
 * exactly as written (unqualified names) without touching the clone's own
 * tables. The scratch schema is dropped after each case.
 */
const ROOT = path.resolve(__dirname, "../../../../..");
const SCHEMA = "m1453";
const migrationText = (n: string) => {
  const dir = path.join(ROOT, "db/migrations");
  const file = fs.readdirSync(dir).find((f) => f.startsWith(`${n}_`));
  if (!file) throw new Error(`migration ${n} not found`);
  // each file's own BEGIN/COMMIT out: one multi-statement query is one
  // implicit transaction anyway
  return fs
    .readFileSync(path.join(dir, file), "utf8")
    .split("\n")
    .filter((line) => !/^(BEGIN|COMMIT);\s*$/.test(line))
    .join("\n");
};
const { shapes } = JSON.parse(
  fs.readFileSync(path.join(ROOT, "db/fixtures/fact-date-shapes.json"), "utf8"),
) as {
  shapes: Array<{ input: string; utc: string | null; loader: string | null }>;
};

// Crafted rows. Fixture shapes are library rows 1000..; both dates equal.
const SHAPE_BASE = 1000;
const LIB_DIFFERS = "900001"; // library row whose two dates differ
const RELICA_LINK = "2000000001"; // Relica row, a link with a write-time start
const RELICA_KIND = "2000000002"; // Relica row, a 1146
const NON_DATE = "900002"; // its start is text
const SUCCESSOR_OF = "900003"; // names a successor
const SUCCESSOR = "900004";

describe("history migrations on the old schema — E2E (#1453)", () => {
  let pool: Pool;
  let client: PoolClient;

  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  /** Run one migration file; the result of every statement, in order */
  const run = async (n: string): Promise<any[]> => {
    const result: any = await client.query(migrationText(n));
    return Array.isArray(result) ? result : [result];
  };
  const reportRows = (results: any[], step: string) =>
    results
      .flatMap((r) => r.rows ?? [])
      .filter((row: any) => row.step === step);
  const snapshot = async () =>
    (
      await q(
        `SELECT fact_uid, lh_object_uid, rel_type_uid, rh_object_uid,
                effective_from::text AS ef, latest_update::text AS lu,
                intention, successor_uid, author, updated_at::text AS updated
           FROM facts ORDER BY fact_uid`,
      )
    ).rows;
  const columnsOf = async (table: string) =>
    (
      await q(
        `SELECT column_name, data_type FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`,
        [SCHEMA, table],
      )
    ).rows;

  /** A fresh scratch schema with the old fact schema and the crafted rows */
  const freshSchema = async () => {
    await q(`RESET search_path`);
    await q(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await q(`CREATE SCHEMA ${SCHEMA}`);
    // the clone's facts as they were before 036 and 039
    await q(
      `CREATE TABLE ${SCHEMA}.facts (LIKE public.facts INCLUDING DEFAULTS)`,
    );
    // ... and before #29: 036 to 039 were written for bigint UID columns and
    // are never run on a text install (db/migrations/README.md), so the
    // scratch table gets the UID columns those files expect.
    const { rows: uidColumns } = await q(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'facts'
          AND column_name LIKE '%\\_uid' AND data_type = 'text'`,
      [SCHEMA],
    );
    for (const { column_name } of uidColumns) {
      await q(
        `ALTER TABLE ${SCHEMA}.facts
           ALTER COLUMN ${column_name} TYPE bigint USING ${column_name}::bigint`,
      );
    }
    for (const column of ["reason", "creator_uid", "author_uid"]) {
      await q(`ALTER TABLE ${SCHEMA}.facts DROP COLUMN IF EXISTS ${column}`);
    }
    await q(
      `ALTER TABLE ${SCHEMA}.facts
         ALTER COLUMN effective_from TYPE varchar(100) USING effective_from::text,
         ALTER COLUMN latest_update TYPE varchar(100) USING latest_update::text`,
    );
    await q(`CREATE TABLE ${SCHEMA}.users (id int, username varchar(255))`);
    await q(
      `CREATE TABLE ${SCHEMA}.user_settings (id int, user_id int, person_uid int)`,
    );
    await q(
      `INSERT INTO ${SCHEMA}.users VALUES (1, 'benson'), (2, 'nopeople')`,
    );
    await q(
      `INSERT INTO ${SCHEMA}.user_settings VALUES (1, 1, 1000006983), (2, 2, NULL)`,
    );

    const rows: Array<Record<string, unknown>> = shapes.map((shape, i) => ({
      fact_uid: String(SHAPE_BASE + i),
      effective_from: shape.input,
      latest_update: shape.input,
      author: "Andries van Renssen",
    }));
    rows.push(
      {
        fact_uid: LIB_DIFFERS,
        effective_from: "25-Jan-96",
        latest_update: "22-Jan-07",
        intention: "Y",
        author: "electrical peers",
      },
      {
        fact_uid: NON_DATE,
        effective_from: "ISO 1998:1998 definition 4.30.050",
        latest_update: "22-Jan-07",
        intention: "N",
      },
      {
        fact_uid: SUCCESSOR_OF,
        effective_from: "1998-09-22",
        latest_update: "1998-09-22",
        successor_uid: SUCCESSOR,
        intention: "",
      },
      {
        fact_uid: SUCCESSOR,
        effective_from: "1996-03-11",
        latest_update: "2005-04-11",
        intention: "maybe",
      },
      {
        fact_uid: RELICA_LINK,
        rel_type_uid: "5754",
        effective_from: "2023-12-12T21:25:00.000Z",
        latest_update: "2023-12-12T21:25:00.000Z",
        author: "benson",
      },
      {
        fact_uid: RELICA_KIND,
        rel_type_uid: "1146",
        effective_from: "2026-03-22 20:31:42.295816+00",
        latest_update: "",
        author: "nopeople",
      },
    );
    for (const row of rows) {
      const fact = {
        lh_object_uid: String(1000000000 + Number(row.fact_uid)),
        rel_type_uid: "1225",
        rh_object_uid: "730044",
        lh_object_name: `thing ${row.fact_uid}`,
        rel_type_name: "is classified as a",
        rh_object_name: "physical object",
        ...row,
      };
      const columns = Object.keys(fact);
      await q(
        `INSERT INTO ${SCHEMA}.facts (${columns.join(", ")})
         VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
        columns.map((c) => (fact as any)[c]),
      );
    }
    await q(`SET search_path TO ${SCHEMA}`);
  };

  beforeAll(async () => {
    pool = e2ePool();
    client = await pool.connect();
  }, 30000);

  afterEach(async () => {
    await client.query(`RESET search_path`);
    await client.query(`RESET TimeZone`);
    await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  });

  afterAll(async () => {
    client?.release();
    await pool?.end();
  }, 15000);

  it("036 converts every date shape of the shared fixture to the same instant in any session time zone", async () => {
    for (const zone of ["UTC", "Asia/Tokyo", "America/Los_Angeles"]) {
      await freshSchema();
      await q(`SET TimeZone TO '${zone}'`);
      await run("036");
      const { rows } = await q(
        `SELECT fact_uid, effective_from, latest_update FROM facts
          WHERE fact_uid >= $1 AND fact_uid < $2 ORDER BY fact_uid`,
        [SHAPE_BASE, SHAPE_BASE + shapes.length],
      );
      expect(rows).toHaveLength(shapes.length);
      rows.forEach((row: any, i: number) => {
        const shape = shapes[i];
        const got = (d: Date | null) => (d ? d.toISOString() : null);
        expect([zone, shape.input, got(row.effective_from)]).toEqual([
          zone,
          shape.input,
          shape.utc,
        ]);
        expect([zone, shape.input, got(row.latest_update)]).toEqual([
          zone,
          shape.input,
          shape.utc,
        ]);
      });
    }
  }, 60000);

  it("036 blanks a text that is not a date, and an empty string, and keeps Relica's write times", async () => {
    await freshSchema();
    await run("036");
    const row = async (uid: Uid) =>
      (await q(`SELECT * FROM facts WHERE fact_uid = $1`, [uid])).rows[0];
    expect((await row(NON_DATE)).effective_from).toBeNull();
    expect((await row(NON_DATE)).latest_update.toISOString()).toBe(
      "2007-01-22T00:00:00.000Z",
    );
    expect((await row(RELICA_KIND)).latest_update).toBeNull();
    expect((await row(RELICA_LINK)).effective_from.toISOString()).toBe(
      "2023-12-12T21:25:00.000Z",
    );
    expect((await row(RELICA_KIND)).effective_from.toISOString()).toBe(
      "2026-03-22T20:31:42.295Z",
    );
  }, 30000);

  it("036 reports before it changes anything", async () => {
    await freshSchema();
    const results = await run("036");
    const steps = results.map((r: any) => r.rows?.[0]?.step ?? r.command);
    const report = steps.indexOf("migration 036: report");
    const change = steps.indexOf("DO");
    expect(report).toBeGreaterThanOrEqual(0);
    expect(change).toBeGreaterThan(report);
    // every report SELECT comes before the change
    for (const step of [
      "migration 036: by shape",
      "migration 036: not a date, becomes NULL",
      "migration 036: counts",
    ]) {
      expect([step, steps.indexOf(step) < change]).toEqual([step, true]);
    }

    const [head] = reportRows(results, "migration 036: report");
    expect(head.time_zone).toBe(
      (await q(`SELECT current_setting('TimeZone') AS z`)).rows[0].z,
    );
    // a row per shape per column
    const byShape = reportRows(results, "migration 036: by shape");
    for (const column of ["effective_from", "latest_update"]) {
      for (const shape of [
        "YYYY-MM-DD",
        "date-time",
        "M/D/Y",
        "D-Mon-Y",
        "other",
        "empty",
      ]) {
        expect([
          column,
          shape,
          byShape.some(
            (r: any) => r.column_name === column && r.shape === shape,
          ),
        ]).toEqual([column, shape, true]);
      }
    }
    // the crafted non-date with its fact UID
    const nonDates = reportRows(
      results,
      "migration 036: not a date, becomes NULL",
    );
    expect(nonDates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fact_uid: String(NON_DATE),
          column_name: "effective_from",
          value: "ISO 1998:1998 definition 4.30.050",
        }),
      ]),
    );
    const [counts] = reportRows(results, "migration 036: counts");
    expect(Number(counts.library_rows_whose_two_dates_differ)).toBe(3);
    expect(Number(counts.relica_starts_not_1146_1726_kept)).toBe(1);
    // the four fixture date-times, each in both columns of one row
    expect(Number(counts.library_values_with_a_time_of_day)).toBe(
      shapes.filter((s) => /^\d{4}-\d{2}-\d{2}[ T]/.test(s.input)).length,
    );
  }, 30000);

  it("037 reports intention by value", async () => {
    await freshSchema();
    await run("036");
    const results = await run("037");
    const report = reportRows(results, "migration 037: report");
    const count = (value: string) =>
      Number(report.find((r: any) => r.intention === value)?.facts ?? 0);
    expect(count("Y")).toBe(1);
    expect(count("N")).toBe(1);
    expect(count("empty")).toBe(1);
    expect(count("other")).toBe(1);
    expect(count("NULL")).toBe(shapes.length + 2);
    const steps = results.map((r: any) => r.rows?.[0]?.step ?? r.command);
    expect(steps.indexOf("migration 037: report")).toBeLessThan(
      steps.indexOf("UPDATE"),
    );
  }, 30000);

  it("037 blanks the Y and N intentions and nothing else", async () => {
    await freshSchema();
    const before = await snapshot();
    await run("037");
    const after = await snapshot();
    const of = (rows: any[], uid: Uid) => rows.find((r) => r.fact_uid === uid);
    expect(of(after, LIB_DIFFERS).intention).toBeNull();
    expect(of(after, NON_DATE).intention).toBeNull();
    expect(of(after, SUCCESSOR_OF).intention).toBe("");
    expect(of(after, SUCCESSOR).intention).toBe("maybe");
    // nothing else changed, updated_at included
    const strip = (rows: any[]) =>
      rows.map(({ intention, ...rest }: any) => rest);
    expect(strip(after)).toEqual(strip(before));
  }, 30000);

  it("038 lists each successor in its report", async () => {
    await freshSchema();
    const results = await run("038");
    const report = reportRows(results, "migration 038: report");
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({
      fact_uid: String(SUCCESSOR_OF),
      successor_uid: String(SUCCESSOR),
      fact: `thing ${SUCCESSOR_OF} / is classified as a / physical object`,
      successor: `thing ${SUCCESSOR} / is classified as a / physical object`,
    });
  }, 30000);

  it("038 reports then clears every successor", async () => {
    await freshSchema();
    const results = await run("038");
    const steps = results.map((r: any) => r.rows?.[0]?.step ?? r.command);
    expect(steps.indexOf("migration 038: report")).toBeLessThan(
      steps.indexOf("UPDATE"),
    );
    const { rows } = await q(
      `SELECT count(*) AS n FROM facts WHERE successor_uid IS NOT NULL`,
    );
    expect(Number(rows[0].n)).toBe(0);
  }, 30000);

  it("039 reports how many authors match an account", async () => {
    await freshSchema();
    await run("036");
    const results = await run("039");
    const [report] = reportRows(results, "migration 039: report");
    expect(report).toMatchObject({
      accounts_present: true,
      rows_with_author: String(shapes.length + 3),
      rows_matching_an_account: "2",
      rows_matching_an_account_with_a_person: "1",
      authors_matching_an_account: "2",
      authors_matching_none: "2",
      rows_matching_none: String(shapes.length + 1),
      fact_history_exists: false,
    });
  }, 30000);

  it("039 adds reason, creator_uid and author_uid after updated_at, fills author_uid from the accounts and leaves creator_uid NULL", async () => {
    await freshSchema();
    await run("036");
    const before = await snapshot();
    await run("039");
    const names = (await columnsOf("facts")).map((c: any) => c.column_name);
    expect(names.slice(names.indexOf("updated_at"))).toEqual([
      "updated_at",
      "reason",
      "creator_uid",
      "author_uid",
    ]);
    const { rows } = await q(
      `SELECT fact_uid, author_uid, creator_uid, reason FROM facts
        WHERE author_uid IS NOT NULL OR creator_uid IS NOT NULL OR reason IS NOT NULL`,
    );
    expect(rows).toEqual([
      {
        fact_uid: String(RELICA_LINK),
        author_uid: "1000006983",
        creator_uid: null,
        reason: null,
      },
    ]);
    // updated_at untouched, and every old column as it was
    expect(await snapshot()).toEqual(before);
  }, 30000);

  it("039 creates an empty fact_history with the columns of facts, its indexes and fact_rows", async () => {
    await freshSchema();
    await run("036");
    await run("039");
    expect(await columnsOf("fact_history")).toEqual(await columnsOf("facts"));
    expect(
      Number((await q(`SELECT count(*) AS n FROM fact_history`)).rows[0].n),
    ).toBe(0);
    const { rows: indexes } = await q(
      `SELECT indexname, indexdef FROM pg_indexes
        WHERE schemaname = $1 AND tablename = 'fact_history' ORDER BY indexname`,
      [SCHEMA],
    );
    expect(indexes.map((i: any) => i.indexname)).toEqual([
      "idx_fact_history_collection",
      "idx_fact_history_fact_uid",
      "idx_fact_history_lh_uid",
      "idx_fact_history_rh_uid",
      "idx_fact_history_successor",
    ]);
    expect(
      indexes.find((i: any) => i.indexname === "idx_fact_history_successor")
        .indexdef,
    ).toMatch(
      /CREATE UNIQUE INDEX .*\(successor_uid\) WHERE \(successor_uid IS NOT NULL\)/,
    );
    const { rows: view } = await q(
      `SELECT ended, count(*) AS n FROM fact_rows GROUP BY ended`,
    );
    expect(view).toEqual([{ ended: false, n: String(shapes.length + 6) }]);
  }, 30000);

  it("036 run twice changes nothing", async () => {
    await freshSchema();
    await run("036");
    const once = await snapshot();
    const types = await columnsOf("facts");
    await run("036");
    expect(await snapshot()).toEqual(once);
    expect(await columnsOf("facts")).toEqual(types);
  }, 30000);

  it("039 run twice changes nothing", async () => {
    await freshSchema();
    await run("036");
    await run("039");
    const once = {
      rows: (await q(`SELECT * FROM facts ORDER BY fact_uid`)).rows,
      facts: await columnsOf("facts"),
      history: await columnsOf("fact_history"),
      indexes: (
        await q(
          `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 ORDER BY 1`,
          [SCHEMA],
        )
      ).rows,
    };
    await run("039");
    expect({
      rows: (await q(`SELECT * FROM facts ORDER BY fact_uid`)).rows,
      facts: await columnsOf("facts"),
      history: await columnsOf("fact_history"),
      indexes: (
        await q(
          `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 ORDER BY 1`,
          [SCHEMA],
        )
      ).rows,
    }).toEqual(once);
  }, 30000);

  it("039 refuses to run before 036 and changes nothing", async () => {
    await freshSchema();
    const before = await snapshot();
    const columns = await columnsOf("facts");
    await expect(run("039")).rejects.toThrow(/apply 036 first/);
    expect(await snapshot()).toEqual(before);
    expect(await columnsOf("facts")).toEqual(columns);
    expect(
      (await q(`SELECT to_regclass('fact_history') AS t`)).rows[0].t,
    ).toBeNull();
  }, 30000);

  it("036 to 039 leave fact_uid, the triple and the row count as they were", async () => {
    await freshSchema();
    const triples = async () =>
      (
        await q(
          `SELECT fact_uid, lh_object_uid, rel_type_uid, rh_object_uid
             FROM facts ORDER BY fact_uid`,
        )
      ).rows;
    const before = await triples();
    for (const n of ["036", "037", "038", "039"]) await run(n);
    expect(await triples()).toEqual(before);
  }, 60000);
});
