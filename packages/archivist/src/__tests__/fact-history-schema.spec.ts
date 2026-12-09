import * as fs from "fs";
import * as path from "path";
import { nameTextOf } from "../graph/queries.pg";

/**
 * #1453: the history schema, read from its sources. db/init.sql must give a
 * fresh install what migrations 036 to 039 give a migrated database (the E2E
 * `fact-history-schema.e2e.spec.ts` compares the two databases themselves);
 * every migration reports before it changes anything.
 */
const ROOT = path.resolve(__dirname, "../../../..");
const read = (relative: string) =>
  fs.readFileSync(path.join(ROOT, relative), "utf8");
const migrationsDir = path.join(ROOT, "db/migrations");
const migration = (n: string) => {
  const file = fs.readdirSync(migrationsDir).find((f) => f.startsWith(`${n}_`));
  if (!file) throw new Error(`migration ${n} not found`);
  return read(`db/migrations/${file}`);
};
const HISTORY = ["036", "037", "038", "039"];

/** SQL without comments, "public." and repeated whitespace */
const normalise = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, "")
    .replace(/public\./g, "")
    .replace(/\s+/g, " ")
    .trim();

const historyIndexes = (sql: string) =>
  (
    normalise(sql).match(
      /CREATE (?:UNIQUE )?INDEX IF NOT EXISTS idx_fact_history_\w+ ON fact_history\([^)]*\)(?: WHERE [^;]*)?/g,
    ) ?? []
  ).sort();

const factRowsView = (sql: string) =>
  normalise(sql).match(/CREATE VIEW fact_rows AS [^;]*/)?.[0];

const factsColumns = (sql: string) => {
  const body = sql.match(
    /CREATE TABLE IF NOT EXISTS public\.facts \(([\s\S]*?)\n\);/,
  )?.[1];
  if (!body) throw new Error("no CREATE TABLE public.facts in db/init.sql");
  return body
    .split("\n")
    .map((line) => line.replace(/--.*/, "").trim().replace(/,$/, ""))
    .filter(Boolean)
    .map((line) => {
      const [name, ...type] = line.split(/\s+/);
      return { name, type: type.join(" ") };
    });
};

describe("fact history schema sources (#1453)", () => {
  it("each migration prints a report before its first change", () => {
    for (const n of HISTORY) {
      const sql = migration(n).replace(/--[^\n]*/g, "");
      const report = sql.search(new RegExp(`SELECT 'migration ${n}: report'`));
      const change = sql.search(
        /^\s*(ALTER TABLE|UPDATE |CREATE TABLE|CREATE (UNIQUE )?INDEX|DROP |INSERT |DELETE |DO \$do\$)/m,
      );
      expect([n, report >= 0]).toEqual([n, true]);
      expect([n, change > report]).toEqual([n, true]);
    }
  });

  it("db/init.sql defines facts with timestamptz dates, reason, creator_uid and author_uid after updated_at", () => {
    const columns = factsColumns(read("db/init.sql"));
    const type = (name: string) => columns.find((c) => c.name === name)?.type;
    expect(type("effective_from")).toBe("TIMESTAMPTZ");
    expect(type("latest_update")).toBe("TIMESTAMPTZ");
    const names = columns.map((c) => c.name);
    expect(names.slice(names.indexOf("updated_at"))).toEqual([
      "updated_at",
      "reason",
      "creator_uid",
      "author_uid",
    ]);
    expect(type("reason")).toBe("TEXT");
    expect(type("creator_uid")).toBe('TEXT COLLATE "C"');
    expect(type("author_uid")).toBe('TEXT COLLATE "C"');
  });

  it("db/init.sql holds every UID column as text with collation C (#29)", () => {
    const init = read("db/init.sql");
    const uidLines = init
      .split("\n")
      .map((line) => line.replace(/--.*/, "").trim().replace(/,$/, ""))
      .filter((line) =>
        /^(uid|\w+_uid|default_collection_id|owned_collection_ids)\s/.test(
          line,
        ),
      );
    // facts 14, entities 2, entity_embeddings 1, modelling_session 1,
    // user_settings 3
    expect(uidLines).toHaveLength(21);
    for (const line of uidLines) {
      expect(line).toMatch(/^\w+ text(\[\])? COLLATE "C"( |$)/i);
    }
    // no whole-number type is left on any column but the row ids, the user
    // ids and a fact's sequence; the two sequences count in bigint
    const wholeNumbers = init
      .split("\n")
      .map((line) => line.replace(/--.*/, "").trim())
      .filter((line) =>
        /\b(bigint|integer|smallint|int[248]|serial[48]?|bigserial)\b/i.test(
          line,
        ),
      )
      .filter((line) => !/^(id|user_id|sequence) |^AS BIGINT$/i.test(line));
    expect(wholeNumbers).toEqual([]);
  });

  it("the name search index is built on nameTextOf, character for character (#29)", () => {
    const squeeze = (sql: string) => sql.replace(/\s+/g, " ").trim();
    const index = read("db/init.sql").match(
      /CREATE INDEX IF NOT EXISTS idx_facts_name_text_trgm ON public\.facts\s+USING gin \(\s*(\(CASE[\s\S]*?END\))\s+gin_trgm_ops/,
    )?.[1];
    expect(index).toBeDefined();
    // the query names the row's alias; the index has none
    expect(squeeze(index!)).toBe(nameTextOf("f").replace(/\bf\./g, ""));
    // a UID column is text: an integer literal there is an error, and any
    // other wording leaves the index unused
    expect(squeeze(index!)).toContain("rel_type_uid = '5523' AND");
  });

  it("the template's conversion gives a bigint dump what db/init.sql gives a fresh install (#29)", () => {
    const init = read("db/init.sql");
    const conversion = read("packages/archivist/test/e2e/dev-to-text-uids.sql");
    const squeeze = (sql: string) => normalise(sql);
    // every UID column of facts, on both tables
    const uids = factsColumns(init)
      .filter((c) => /_uid$/.test(c.name))
      .map((c) => c.name);
    expect(uids).toHaveLength(14);
    for (const table of ["facts", "fact_history"]) {
      const alter = squeeze(conversion).match(
        new RegExp(`ALTER TABLE ${table} ((?:ALTER COLUMN [^;]*))`),
      )?.[1];
      expect([table, alter !== undefined]).toEqual([table, true]);
      for (const name of uids) {
        expect([table, name, alter]).toEqual([
          table,
          name,
          expect.stringContaining(
            `ALTER COLUMN ${name} TYPE text COLLATE "C" USING ${name}::text`,
          ),
        ]);
      }
    }
    // the same indexes and view, word for word
    const statement = (sql: string, start: string) => {
      const text = squeeze(sql);
      const from = text.indexOf(start);
      return from < 0 ? undefined : text.slice(from, text.indexOf(";", from));
    };
    for (const start of [
      "CREATE INDEX IF NOT EXISTS idx_facts_name_text_trgm",
      "CREATE INDEX IF NOT EXISTS idx_facts_fact_uid_order",
      "CREATE VIEW fact_rows",
    ]) {
      expect([start, statement(init, start) !== undefined]).toEqual([
        start,
        true,
      ]);
      expect(statement(conversion, start)).toBe(statement(init, start));
    }
    // it is the template's own, never a migration
    expect(
      fs.readdirSync(migrationsDir).some((f) => /text.?uid/i.test(f)),
    ).toBe(false);
  });

  it("db/init.sql indexes facts in UID order for paging (#29)", () => {
    expect(normalise(read("db/init.sql"))).toContain(
      'CREATE INDEX IF NOT EXISTS idx_facts_fact_uid_order ON facts ((length(fact_uid)), fact_uid COLLATE "C");',
    );
  });

  it("db/init.sql and migration 039 give fact_history the same indexes and fact_rows the same definition", () => {
    const init = read("db/init.sql");
    const m039 = migration("039");
    expect(historyIndexes(init)).toHaveLength(5);
    expect(historyIndexes(init)).toEqual(historyIndexes(m039));
    expect(factRowsView(init)).toBeDefined();
    expect(factRowsView(init)).toBe(factRowsView(m039));
  });

  it("db/init.sql makes fact_history from facts and indexes both sides, the collection, the fact UID and a unique successor", () => {
    const init = normalise(read("db/init.sql"));
    expect(init).toContain(
      "CREATE TABLE IF NOT EXISTS fact_history (LIKE facts INCLUDING DEFAULTS)",
    );
    const indexes = historyIndexes(init).join("\n");
    for (const column of [
      "lh_object_uid",
      "rh_object_uid",
      "collection_uid",
      "fact_uid",
    ]) {
      expect(indexes).toContain(`ON fact_history(${column})`);
    }
    expect(indexes).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_history_successor ON fact_history\(successor_uid\) WHERE successor_uid IS NOT NULL/,
    );
    expect(factRowsView(init)).toBe(
      "CREATE VIEW fact_rows AS SELECT f.*, false AS ended FROM facts f UNION ALL SELECT h.*, true AS ended FROM fact_history h",
    );
  });

  it("the migrations README says a column change is made on both tables and fact_rows is re-created", () => {
    const readme = read("db/migrations/README.md").replace(/\s+/g, " ");
    expect(readme).toMatch(
      /column change is made on \*\*both tables in the same migration\*\*/,
    );
    expect(readme).toMatch(/`fact_rows` is dropped and created again/);
    for (const n of HISTORY) {
      expect(readme).toContain(`## Migration ${n}:`);
    }
  });

  it("migrations 036 to 039 follow 035, each in its own BEGIN and COMMIT, with no psql command", () => {
    const numbers = fs
      .readdirSync(migrationsDir)
      .map((f) => f.match(/^(\d{3})_.*\.sql$/)?.[1])
      .filter((n): n is string => Boolean(n));
    expect(new Set(numbers).size).toBe(numbers.length);
    const later = numbers.filter((n) => n > "035").sort();
    expect(later).toEqual(HISTORY);
    for (const n of HISTORY) {
      const lines = migration(n).split("\n");
      expect([n, lines.filter((l) => /^BEGIN;\s*$/.test(l)).length]).toEqual([
        n,
        1,
      ]);
      expect([n, lines.filter((l) => /^COMMIT;\s*$/.test(l)).length]).toEqual([
        n,
        1,
      ]);
      expect([n, lines.filter((l) => /^\s*\\/.test(l))]).toEqual([n, []]);
    }
  });

  it("the E2E template dumps fact_history with its rows, turns a bigint dump's UIDs to text and has no pending migration (#29)", () => {
    const template = read("packages/archivist/test/e2e/template.ts");
    const skipped = template.match(
      /export const SKIP_TABLE_DATA = \[([^\]]*)\]/,
    )?.[1];
    expect(skipped).toBeDefined();
    expect(skipped).not.toContain("fact_history");
    // 036 to 039 were written for bigint UIDs: none is applied to the template
    expect(template).toMatch(/export const PENDING_ON_DEV: string\[\] = \[\];/);
    // after the restore: the conversion, then any pending migration, then the count
    const restore = template.indexOf("pg_restore");
    const convert = template.indexOf("await convertToTextUids(client)");
    const apply = template.indexOf("for (const file of PENDING_ON_DEV)");
    const counted = template.indexOf(
      "SELECT (SELECT count(*)::int FROM facts)",
    );
    expect(restore).toBeGreaterThan(0);
    expect(convert).toBeGreaterThan(restore);
    expect(apply).toBeGreaterThan(convert);
    expect(counted).toBeGreaterThan(apply);
    // a change to the conversion rebuilds the template
    expect(template).toMatch(
      /join\(SCHEMA_DIR, "init\.sql"\),\s+TEXT_UIDS_SQL,/,
    );
    // every dump script keeps the whole database (no table left out)
    for (const script of [
      "scripts/backup-postgres.sh",
      "scripts/export-environment.sh",
    ]) {
      expect([script, read(script)]).not.toEqual([
        script,
        expect.stringMatching(/--exclude-table|pg_dump.* -T /),
      ]);
    }
  });
});
