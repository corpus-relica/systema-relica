/**
 * E2E database template (#1048).
 *
 * E2E specs never touch the dev database or dev Redis index. Each spec file
 * runs against its own clone of a template:
 *
 * - Postgres: `relica_seeded`, a pg_dump/pg_restore of the dev database. The
 *   dev database always has open connections, so it can't be used as a
 *   CREATE DATABASE template directly. The template is locked against
 *   connections (ALLOW_CONNECTIONS false) and cloned per spec file. While dev
 *   still holds bigint UIDs, the build turns the restored copy's UID columns
 *   to text (#29, `dev-to-text-uids.sql`), so the clones have db/init.sql's
 *   schema; dev itself is only read.
 * - Redis: index TEMPLATE_REDIS_DB, a copy of the dev index taken at the same
 *   time. It's copied into RUN_REDIS_DB for each spec file.
 *
 * Maintenance statements run on a small admin database (`relica_e2e`), never
 * on the dev database. Only a template build reads dev.
 *
 * CLI: `yarn workspace @relica/archivist e2e:template [--status|--refresh|--bench]`
 */
import { createHash } from "crypto";
import { spawn } from "child_process";
import { readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { Client } from "pg";
import Redis from "ioredis";

export const TEMPLATE_DB = "relica_seeded";
export const CLONE_PREFIX = "relica_test_";
const BUILD_DB = "relica_seeded_build";
const ADMIN_DB = "relica_e2e";

export const TEMPLATE_REDIS_DB = 14;
export const RUN_REDIS_DB = 15;
const BUILD_REDIS_DB = 13;

/** The dev database and Redis index a template build copies from. */
const SOURCE_DB = process.env.E2E_SOURCE_DB || "postgres";
const SOURCE_REDIS_DB = Number(process.env.E2E_SOURCE_REDIS_DB || 0);

const SCHEMA_DIR = resolve(__dirname, "../../../../db");

/**
 * Turns a restored bigint dump's UID columns to text (#29). Template only:
 * dev, stage and prod become text installs by being reinstalled, never by
 * this. Deleted, with `convertToTextUids`, once dev is a text install.
 */
export const TEXT_UIDS_SQL = join(__dirname, "dev-to-text-uids.sql");

/**
 * The two methods that write a number by its `#` UID (#28), as seed 099
 * carries them: dev's stored bodies are still the old ones, which look a
 * number up by name, and they stay that way until dev is reinstalled. The
 * template build puts these over the copy's rows, so E2E specs and content
 * checks run the bodies a fresh install has. Written from the seed by ctx
 * `30-archivist-on-text-uids/scripts/number-method-bodies.cjs`, and a unit
 * spec fails when the file and the seed differ. Harness only: deleted with
 * `convertToTextUids` once dev is a text install.
 */
export const NUMBER_METHOD_BODIES = join(
  __dirname,
  "number-method-bodies.json",
);

export interface TemplateMarker {
  migrationsHash: string;
  builtAt: string;
  source: string;
  facts: number;
  /** The highest fact UID, as text (#29); null when there is no fact */
  maxFactUid: string | null;
  redisKeys: number;
}

export const pgServer = () => ({
  host: process.env.POSTGRES_HOST || "localhost",
  port: Number(process.env.POSTGRES_PORT || 5432),
  user: process.env.POSTGRES_USER || "postgres",
  password: process.env.POSTGRES_PASSWORD || "password",
});

export const redisUrl = () =>
  process.env.E2E_REDIS_URL || "redis://:redis@localhost:6379";

function ident(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Refusing unsafe database name: ${name}`);
  }
  return `"${name}"`;
}

async function withClient<T>(
  database: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ ...pgServer(), database });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function databaseExists(client: Client, name: string) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [name],
  );
  return (rowCount ?? 0) > 0;
}

/** Run `fn` on the admin database, creating it on first use. */
export async function withAdmin<T>(
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const exists = await withClient("template1", (client) =>
    databaseExists(client, ADMIN_DB),
  );
  if (!exists) {
    await withClient("template1", (client) =>
      client.query(`CREATE DATABASE ${ident(ADMIN_DB)} TEMPLATE template0`),
    );
  }
  return withClient(ADMIN_DB, fn);
}

/** Hash of the schema sources: a change forces a template rebuild. */
export function migrationsHash(): string {
  const files = [
    join(SCHEMA_DIR, "init.sql"),
    TEXT_UIDS_SQL,
    NUMBER_METHOD_BODIES,
    ...readdirSync(join(SCHEMA_DIR, "migrations"))
      .filter((file) => file.endsWith(".sql"))
      .sort()
      .map((file) => join(SCHEMA_DIR, "migrations", file)),
  ];
  const hash = createHash("sha256");
  for (const file of files) hash.update(readFileSync(file));
  return hash.digest("hex").slice(0, 16);
}

export async function readMarker(): Promise<TemplateMarker | null> {
  return withAdmin(async (client) => {
    const { rows } = await client.query(
      `SELECT shobj_description(oid, 'pg_database') AS marker
         FROM pg_database WHERE datname = $1`,
      [TEMPLATE_DB],
    );
    if (!rows[0]?.marker) return null;
    try {
      return JSON.parse(rows[0].marker);
    } catch {
      return null;
    }
  });
}

function run(command: string, env: Record<string, string>): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("bash", ["-c", `set -o pipefail; ${command}`], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolvePromise()
        : reject(new Error(`Command failed (${code}): ${command}`)),
    );
  });
}

/** FLUSHDB `target`, then copy every key of `source` into it. */
export async function copyRedisDb(
  source: number,
  target: number,
): Promise<number> {
  const redis = new Redis(redisUrl(), { db: source, lazyConnect: true });
  await redis.connect();
  try {
    await redis.select(target);
    await redis.flushdb();
    await redis.select(source);

    let cursor = "0";
    let copied = 0;
    do {
      const [next, keys] = await redis.scan(cursor, "COUNT", 2000);
      cursor = next;
      if (keys.length === 0) continue;
      const pipeline = redis.pipeline();
      for (const key of keys) pipeline.copy(key, key, "DB", target, "REPLACE");
      const results = await pipeline.exec();
      const failed = (results ?? []).find(([error]) => error);
      if (failed) throw failed[0];
      copied += keys.length;
    } while (cursor !== "0");
    return copied;
  } finally {
    redis.disconnect();
  }
}

export async function flushRedisDb(db: number): Promise<void> {
  const redis = new Redis(redisUrl(), { db, lazyConnect: true });
  await redis.connect();
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

/**
 * Tables copied without their rows (#963): dev's entity embeddings (~0.5 GB
 * with the HNSW index) would be copied into every per-file clone. Specs that
 * need embeddings write their own through the backfill with a fake NOUS.
 */
export const SKIP_TABLE_DATA = ["public.entity_embeddings"];

/**
 * Migrations applied to the template after the dump (#1453). The template is
 * a dump of dev and applies no migration itself, so a schema migration dev
 * hasn't had yet would never reach the clones. Empty since #29: dev has every
 * migration up to 039, and those were written for bigint UIDs (036 fails on
 * text). A later one listed here is written for text and runs after the
 * conversion below. fact_history is dumped with its rows (it is not in
 * SKIP_TABLE_DATA).
 */
export const PENDING_ON_DEV: string[] = [];

/**
 * Turn the build database's UID columns to text when the dump came from a
 * bigint database (#29). Answers whether it had to.
 */
export async function convertToTextUids(client: Client): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'facts'
        AND column_name = 'fact_uid'`,
  );
  if (rows[0]?.data_type === "text") return false;
  await client.query(readFileSync(TEXT_UIDS_SQL, "utf8"));
  return true;
}

/**
 * Put seed 099's number-writing method bodies over the copy's (see
 * `NUMBER_METHOD_BODIES`). Each must replace exactly one stored definition.
 */
export async function installNumberMethodBodies(client: Client): Promise<void> {
  const bodies: Record<string, unknown> = JSON.parse(
    readFileSync(NUMBER_METHOD_BODIES, "utf8"),
  );
  for (const [name, body] of Object.entries(bodies)) {
    const { rowCount } = await client.query(
      `UPDATE facts SET full_definition = $2
        WHERE lh_object_name = $1 AND rel_type_uid = '1225'
          AND rh_object_name = 'Relica method definition'`,
      [name, JSON.stringify(body)],
    );
    if (rowCount !== 1) {
      throw new Error(
        `E2E template: expected one stored definition of ${name}, found ${rowCount}`,
      );
    }
  }
}

/**
 * Rebuild the template from the dev database and dev Redis index. The old
 * template stays usable until the new one is complete; the marker is written
 * last, so an interrupted build is simply rebuilt next time.
 */
export async function buildTemplate(): Promise<TemplateMarker> {
  const server = pgServer();
  const started = Date.now();

  await withAdmin(async (client) => {
    await client.query(
      `DROP DATABASE IF EXISTS ${ident(BUILD_DB)} WITH (FORCE)`,
    );
    await client.query(`CREATE DATABASE ${ident(BUILD_DB)} TEMPLATE template0`);
  });

  const conn = `-h ${server.host} -p ${server.port} -U ${server.user}`;
  await run(
    `pg_dump ${conn} -Fc ${SKIP_TABLE_DATA.map((t) => `--exclude-table-data=${t}`).join(" ")} ${SOURCE_DB} | pg_restore ${conn} -d ${BUILD_DB} --no-owner --no-privileges --exit-on-error`,
    { PGPASSWORD: server.password },
  );

  const converted = await withClient(BUILD_DB, async (client) => {
    const wasBigint = await convertToTextUids(client);
    for (const file of PENDING_ON_DEV) {
      await client.query(
        readFileSync(join(SCHEMA_DIR, "migrations", file), "utf8"),
      );
    }
    await installNumberMethodBodies(client);
    return wasBigint;
  });

  const { facts, maxFactUid } = await withClient(BUILD_DB, async (client) => {
    // UID order is length, then character (`uidOrderSql`); MAX() on a text
    // UID would answer '999' over '1000'.
    const { rows } = await client.query(
      `SELECT (SELECT count(*)::int FROM facts) AS facts,
              (SELECT fact_uid FROM facts
                ORDER BY length(fact_uid) DESC, fact_uid COLLATE "C" DESC
                LIMIT 1) AS max`,
    );
    return { facts: rows[0].facts, maxFactUid: rows[0].max ?? null };
  });

  const redisKeys = await copyRedisDb(SOURCE_REDIS_DB, BUILD_REDIS_DB);

  const marker: TemplateMarker = {
    migrationsHash: migrationsHash(),
    builtAt: new Date().toISOString(),
    source: `${SOURCE_DB} + redis db${SOURCE_REDIS_DB}`,
    facts,
    maxFactUid,
    redisKeys,
  };

  await withAdmin(async (client) => {
    // Postgres refuses to drop a database flagged IS_TEMPLATE, which every
    // build sets below, so clear the flag on the old template first.
    const { rowCount } = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [TEMPLATE_DB],
    );
    if (rowCount) {
      await client.query(
        `ALTER DATABASE ${ident(TEMPLATE_DB)} WITH IS_TEMPLATE false`,
      );
    }
    await client.query(
      `DROP DATABASE IF EXISTS ${ident(TEMPLATE_DB)} WITH (FORCE)`,
    );
    await client.query(
      `ALTER DATABASE ${ident(BUILD_DB)} RENAME TO ${ident(TEMPLATE_DB)}`,
    );
    // Nothing may connect to the template: CREATE DATABASE ... TEMPLATE
    // requires it to be idle, and a stray connection could write to it.
    await client.query(
      `ALTER DATABASE ${ident(TEMPLATE_DB)} WITH ALLOW_CONNECTIONS false IS_TEMPLATE true`,
    );
  });

  const redis = new Redis(redisUrl(), { lazyConnect: true });
  await redis.connect();
  try {
    await redis.swapdb(BUILD_REDIS_DB, TEMPLATE_REDIS_DB);
    await redis.select(BUILD_REDIS_DB);
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }

  await withAdmin((client) =>
    client.query(
      `COMMENT ON DATABASE ${ident(TEMPLATE_DB)} IS ${client.escapeLiteral(JSON.stringify(marker))}`,
    ),
  );

  console.log(
    `[e2e] template ${TEMPLATE_DB} built in ${((Date.now() - started) / 1000).toFixed(1)}s ` +
      `(${facts} facts, ${redisKeys} redis keys` +
      `${converted ? ", UID columns turned to text" : ""})`,
  );
  return marker;
}

/** Build the template if it's missing, stale, or `refresh` is set. */
export async function ensureTemplate(refresh = false): Promise<TemplateMarker> {
  const marker = await readMarker();
  if (!refresh && marker && marker.migrationsHash === migrationsHash()) {
    return marker;
  }
  console.log(
    `[e2e] ${marker ? (refresh ? "refreshing" : "migrations changed; rebuilding") : "building"} template ${TEMPLATE_DB}`,
  );
  return buildTemplate();
}

export async function createClone(name: string): Promise<void> {
  await withAdmin((client) =>
    client.query(
      `CREATE DATABASE ${ident(name)} TEMPLATE ${ident(TEMPLATE_DB)}`,
    ),
  );
}

export async function dropClone(name: string): Promise<void> {
  if (!name.startsWith(CLONE_PREFIX)) {
    throw new Error(`Refusing to drop a database that isn't a clone: ${name}`);
  }
  await withAdmin((client) =>
    client.query(`DROP DATABASE IF EXISTS ${ident(name)} WITH (FORCE)`),
  );
}

/** Drop clones left behind by interrupted runs. */
export async function sweepClones(): Promise<string[]> {
  const names = await withAdmin(async (client) => {
    const { rows } = await client.query(
      `SELECT datname FROM pg_database WHERE datname LIKE $1`,
      [`${CLONE_PREFIX}%`],
    );
    return rows.map((row) => row.datname as string);
  });
  for (const name of names) await dropClone(name);
  return names;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--status")) {
    const marker = await readMarker();
    const current = migrationsHash();
    console.log(
      JSON.stringify(
        {
          marker,
          currentMigrationsHash: current,
          fresh: !!marker && marker.migrationsHash === current,
        },
        null,
        2,
      ),
    );
    return;
  }

  await ensureTemplate(args.includes("--refresh"));

  if (args.includes("--bench")) {
    const name = `${CLONE_PREFIX}bench`;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      await createClone(name);
      const t1 = Date.now();
      const keys = await copyRedisDb(TEMPLATE_REDIS_DB, RUN_REDIS_DB);
      const t2 = Date.now();
      await dropClone(name);
      await flushRedisDb(RUN_REDIS_DB);
      const t3 = Date.now();
      console.log(
        `[e2e] bench ${i + 1}: clone ${t1 - t0}ms, redis copy ${t2 - t1}ms (${keys} keys), drop+flush ${t3 - t2}ms`,
      );
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
