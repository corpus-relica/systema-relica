import * as fs from "fs";
import * as path from "path";
import { nameTextOf } from "../graph/queries.pg";
import { requireTextUids } from "../../test/e2e/template";

const ROOT = path.resolve(__dirname, "../../../..");
const read = (relative: string) =>
  fs.readFileSync(path.join(ROOT, relative), "utf8");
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
    expect(uidLines).toHaveLength(21);
    for (const line of uidLines) {
      expect(line).toMatch(/^\w+ text(\[\])? COLLATE "C"( |$)/i);
    }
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
    expect(squeeze(index!)).toBe(nameTextOf("f").replace(/\bf\./g, ""));
    expect(squeeze(index!)).toContain("rel_type_uid = '5523' AND");
  });

  it("db/init.sql indexes facts in UID order for paging (#29)", () => {
    expect(normalise(read("db/init.sql"))).toContain(
      'CREATE INDEX IF NOT EXISTS idx_facts_fact_uid_order ON facts ((length(fact_uid)), fact_uid COLLATE "C");',
    );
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

  it("every migration in db/migrations is numbered 040 or later and none repeats", () => {
    const sql = fs
      .readdirSync(path.join(ROOT, "db/migrations"))
      .filter((file) => file.endsWith(".sql"));
    for (const file of sql) {
      expect([file, /^\d{3}_[a-z0-9_]+\.sql$/.test(file)]).toEqual([
        file,
        true,
      ]);
      expect([file, Number(file.slice(0, 3)) >= 40]).toEqual([file, true]);
    }
    const numbers = sql.map((file) => file.slice(0, 3));
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it("the migrations README says a column change is made on both tables and fact_rows is re-created", () => {
    const readme = read("db/migrations/README.md").replace(/\s+/g, " ");
    expect(readme).toMatch(
      /column change is made on \*\*both tables in the same migration\*\*/,
    );
    expect(readme).toMatch(/`fact_rows` is dropped and created again/);
  });

  it("the E2E template dumps fact_history with its rows and stops when the dump's UID columns are not text", async () => {
    const template = read("packages/archivist/test/e2e/template.ts");
    const skipped = template.match(
      /export const SKIP_TABLE_DATA = \[([^\]]*)\]/,
    )?.[1];
    expect(skipped).toBeDefined();
    expect(skipped).not.toContain("fact_history");
    const restore = template.indexOf("pg_restore");
    const required = template.indexOf("withClient(BUILD_DB, requireTextUids)");
    expect(restore).toBeGreaterThan(0);
    expect(required).toBeGreaterThan(restore);
    const dumpOf = (data_type: string | undefined) => ({
      query: async () => ({ rows: data_type ? [{ data_type }] : [] }),
    });
    await expect(
      requireTextUids(dumpOf("text") as any),
    ).resolves.toBeUndefined();
    await expect(requireTextUids(dumpOf("bigint") as any)).rejects.toThrow(
      /fact_uid is bigint, not text/,
    );
    await expect(requireTextUids(dumpOf(undefined) as any)).rejects.toThrow(
      /fact_uid is missing, not text/,
    );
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
