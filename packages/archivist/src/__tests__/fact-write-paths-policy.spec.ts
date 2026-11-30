import { existsSync, readdirSync, readFileSync } from "fs";
import { join, relative } from "path";

/**
 * #951: every store derived from `facts` follows a write only because the
 * service that wrote calls `CacheService.reconcile` and announces on
 * `ThingChangeBus` / `DeletionEventBus` after COMMIT. Nothing makes a new
 * write path do the same, so this policy lists every place that writes to
 * `facts`, with how the derived stores follow it. A new one fails here until
 * it is checked and added (the matrix is
 * systema-relica-ctx/951-audit-fact-write-paths-derived-data/write-path-matrix.md).
 *
 * Two kinds of write are counted:
 * - SQL text writing to `facts` (INSERT INTO / UPDATE / DELETE FROM), per file;
 * - uses of the write templates exported from `graph/queries.pg.ts`, per file.
 */
const REPO = join(__dirname, "..", "..", "..", "..");
const PACKAGES = join(REPO, "packages");

// Upper case, as the code writes its SQL; prose like "update facts" is not a write.
// fact_history (#1453) holds facts too, and a TRUNCATE empties either.
const WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE\s+TABLE)\s+(public\.)?(facts|fact_history)\b/g;

const CHECK =
  "Check it reconciles the taxonomy caches (cacheService.reconcile) and announces on " +
  "ThingChangeBus or DeletionEventBus after COMMIT, then update this list and the #951 matrix.";

/** Files holding SQL that writes to `facts`, how many statements, and how the derived stores follow. */
const SQL_WRITERS: Record<string, { count: number; follows: string }> = {
  "archivist/src/fact/fact.service.ts": {
    count: 2,
    follows:
      "upsertFact UPDATE and submitBinaryFacts INSERT: reconcile + ThingChangeBus",
  },
  "archivist/src/entity-retrieval/entity-retrieval.service.ts": {
    count: 7,
    follows:
      "collection update (2), rename (1), collection delete (3), empty (1): reconcile + both buses",
  },
  "archivist/src/entity/time-cascade.ts": {
    count: 1,
    follows:
      "the delete of what an entity delete takes along (#1392), run by EntityService.deleteAll: reconcile + DeletionEventBus",
  },
  "archivist/src/submission/submission.service.ts": {
    count: 1,
    follows: "collection create: thingChanged (a 1225, no taxonomy effect)",
  },
  "archivist/src/graph/queries.pg.ts": {
    count: 4,
    follows: "the write templates; their users are checked below",
  },
  "archivist/src/graph/graph.service.pg.ts": {
    count: 1,
    follows:
      "not a write: matches the createFact query text to pick its parameters",
  },
  "prism/src/batch/batch.service.ts": {
    count: 1,
    follows:
      "the seed loader: setup then rebuilds the taxonomy caches and backfills embeddings",
  },
  "prism/src/database/postgres.service.ts": {
    count: 2,
    follows:
      "the setup reset's TRUNCATE of facts and fact_history (#1453): setup then reseeds, rebuilds the caches and backfills embeddings",
  },
  "prism/src/setup/setup.service.ts": {
    count: 1,
    follows:
      "collection_uid 0 to NULL during setup: the embeddings backfill follows",
  },
};

/** Files using a write template from `graph/queries.pg.ts`, by template. */
const TEMPLATE_USERS: Record<string, string[]> = {
  createFact: ["archivist/src/fact/fact.service.ts"],
  deleteFactQuery: ["archivist/src/fact/fact.service.ts"],
  deleteEntityQuery: ["archivist/src/entity/entity.service.ts"],
  removeSupertypeQuery: [],
};

function sources(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.spec\.tsx?$|\.test\.tsx?$|\.d\.ts$/.test(file) &&
        !/(^|\/)(__tests__|node_modules|dist)\//.test(file),
    )
    .map((file) => join(dir, file));
}

const files = readdirSync(PACKAGES).flatMap((pkg) =>
  ["src", "scripts"].flatMap((dir) => sources(join(PACKAGES, pkg, dir))),
);

function name(file: string): string {
  return relative(PACKAGES, file);
}

describe("fact write paths policy (#951)", () => {
  it("scans the packages", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it("audits a write to fact_history like one to facts", () => {
    const writes = (text: string) => text.match(new RegExp(WRITE.source, "g"));
    for (const sql of [
      "INSERT INTO fact_history (fact_uid) SELECT fact_uid FROM facts",
      "UPDATE public.fact_history SET reason = 'x'",
      "DELETE FROM fact_history WHERE fact_uid = $1",
      "TRUNCATE TABLE fact_history",
    ]) {
      expect([sql, writes(sql)?.length]).toEqual([sql, 1]);
    }
    for (const sql of [
      "SELECT * FROM fact_history",
      "INSERT INTO fact_history_archive (x) VALUES (1)",
      "update fact_history in prose",
    ]) {
      expect([sql, writes(sql)]).toEqual([sql, null]);
    }
  });

  it("audits the setup reset's TRUNCATE of facts and fact_history", () => {
    const file = "prism/src/database/postgres.service.ts";
    const found = readFileSync(join(PACKAGES, file), "utf8").match(WRITE);
    expect(found?.map((w) => w.replace(/\s+/g, " "))).toEqual([
      "TRUNCATE TABLE facts",
      "TRUNCATE TABLE fact_history",
    ]);
    expect(SQL_WRITERS[file].count).toBe(2);
  });

  it("finds SQL writing to facts only where it is audited", () => {
    const found: Record<string, number> = {};
    for (const file of files) {
      const count = readFileSync(file, "utf8").match(WRITE)?.length ?? 0;
      if (count) found[name(file)] = count;
    }
    const problems: string[] = [];
    for (const [file, count] of Object.entries(found)) {
      const known = SQL_WRITERS[file];
      if (!known)
        problems.push(
          `${file}: ${count} unaudited write(s) to facts. ${CHECK}`,
        );
      else if (known.count !== count)
        problems.push(
          `${file}: ${count} write(s) to facts, ${known.count} audited. ${CHECK}`,
        );
    }
    for (const file of Object.keys(SQL_WRITERS))
      if (!found[file])
        problems.push(
          `${file}: listed, but no longer writes to facts; remove it`,
        );
    expect(problems).toEqual([]);
  });

  it("knows every write template in queries.pg.ts", () => {
    const queries = readFileSync(
      join(PACKAGES, "archivist/src/graph/queries.pg.ts"),
      "utf8",
    );
    const templates = [
      ...queries.matchAll(/export const (\w+)\s*=\s*`([^`]*)`/g),
    ]
      .filter(([, , text]) => new RegExp(WRITE.source).test(text))
      .map(([, template]) => template)
      .sort();
    expect(templates).toEqual(Object.keys(TEMPLATE_USERS).sort());
  });

  it("finds the write templates used only where it is audited", () => {
    const problems: string[] = [];
    for (const [template, users] of Object.entries(TEMPLATE_USERS)) {
      const used = new RegExp(`\\b${template}\\b`);
      const found = files
        .filter((file) => name(file).startsWith("archivist/src/"))
        .filter(
          (file) => !/graph\/(queries\.pg|graph\.service\.pg)\.ts$/.test(file),
        )
        .filter((file) => used.test(readFileSync(file, "utf8")))
        .map(name)
        .sort();
      for (const file of found)
        if (!users.includes(file))
          problems.push(
            `${file}: uses ${template}, which writes to facts. ${CHECK}`,
          );
      for (const file of users)
        if (!found.includes(file))
          problems.push(
            `${file}: listed for ${template}, but no longer uses it; remove it`,
          );
    }
    expect(problems).toEqual([]);
  });
});
