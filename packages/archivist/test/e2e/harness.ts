/**
 * Shared E2E harness (#1048).
 *
 * Connections: E2E specs get their Postgres pool and Redis client here, never
 * from literals. Both refuse to connect anywhere but the spec file's own
 * clone (see clone-environment.ts), so a spec can't reach the dev database or
 * the dev Redis index even by mistake.
 *
 * Fixtures: specs create graph data through FactService.submitBinaryFacts,
 * the same write path the application uses, so the lineage, subtypes and
 * facts caches are maintained the way they are in production. No spec writes
 * facts with raw SQL or writes `rlc:*` keys by hand (enforced by
 * src/__tests__/e2e-isolation-policy.spec.ts). Specs don't clean up: the
 * clone is thrown away after the file.
 */
import { Pool, PoolConfig } from "pg";
import Redis, { RedisOptions } from "ioredis";
import {
  compareUids,
  isLibraryCollectionSql,
  tempUid,
  Uid,
  uidOrderSql,
} from "@relica/types";
import { CLONE_PREFIX, RUN_REDIS_DB, pgServer, redisUrl } from "./template";

/** The spec file's clone. Throws unless the clone environment set it up. */
export function e2eDatabase(): string {
  const database = process.env.POSTGRES_DB;
  if (!database || !database.startsWith(CLONE_PREFIX)) {
    throw new Error(
      `E2E specs run only on a per-file clone, got POSTGRES_DB=${database ?? "(unset)"}. ` +
        "Run them with `yarn test:e2e`.",
    );
  }
  return database;
}

export function e2eRedisDb(): number {
  const db = Number(process.env.E2E_REDIS_DB);
  if (db !== RUN_REDIS_DB) {
    throw new Error(
      `E2E specs use Redis index ${RUN_REDIS_DB} only, got E2E_REDIS_DB=${process.env.E2E_REDIS_DB ?? "(unset)"}. ` +
        "Run them with `yarn test:e2e`.",
    );
  }
  return db;
}

export function e2ePool(options: PoolConfig = {}): Pool {
  return new Pool({ ...pgServer(), ...options, database: e2eDatabase() });
}

export function e2eRedis(options: RedisOptions = {}): Redis {
  return new Redis(redisUrl(), { ...options, db: e2eRedisDb() });
}

/**
 * SQL: `collection_uid` is not one of the library's collections (#27: a
 * digit UID of ten digits or more). UIDs are text, so a spec never compares
 * one by size: `>=` against a number is an error on a text column.
 */
export const NOT_LIBRARY_COLLECTION = `NOT ${isLibraryCollectionSql("collection_uid")}`;

/**
 * SQL for the clone's collections that aren't the library's, lowest UID
 * first, one row `{ collection_uid }` each. `except` is a parameter
 * (`"$1"`) naming a collection to leave out.
 */
export function nonLibraryCollectionsSql(limit = 1, except?: string): string {
  return `SELECT collection_uid FROM facts
           WHERE ${NOT_LIBRARY_COLLECTION}${except ? ` AND collection_uid <> ${except}` : ""}
           GROUP BY collection_uid
           ORDER BY ${uidOrderSql("collection_uid", { digitsOnly: true })}
           LIMIT ${Number(limit)}`;
}

interface Queryable {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }>;
}

/** The clone's first `limit` collections that aren't the library's, lowest UID first. */
export async function pickCollections(
  pool: Queryable,
  { limit = 1, except }: { limit?: number; except?: Uid } = {},
): Promise<Uid[]> {
  const { rows } = await pool.query(
    nonLibraryCollectionsSql(limit, except === undefined ? undefined : "$1"),
    except === undefined ? [] : [except],
  );
  return rows.map((row) => row.collection_uid as Uid);
}

/**
 * A collection a spec may write to: one that isn't the library's (methods
 * can't write there, #1340). Throws when the clone has none.
 */
export async function pickCollection(
  pool: Queryable,
  options: { except?: Uid } = {},
): Promise<Uid> {
  const [uid] = await pickCollections(pool, { ...options, limit: 1 });
  if (uid === undefined) {
    throw new Error("The clone has no collection outside the library");
  }
  return uid;
}

/** The clone's library collections (#1340: the ones methods can't write to). */
export async function libraryCollections(pool: Queryable): Promise<Uid[]> {
  const { rows } = await pool.query(
    `SELECT collection_uid FROM facts
      WHERE collection_uid IS NOT NULL
        AND ${isLibraryCollectionSql("collection_uid")}
      GROUP BY collection_uid`,
  );
  return rows.map((row) => row.collection_uid as Uid);
}

/** Anything FactService.submitBinaryFacts accepts. UIDs "1"–"99" are temp UIDs (#1263). */
export interface FactDraft {
  lh_object_uid: Uid;
  rel_type_uid: Uid;
  rh_object_uid: Uid;
  [column: string]: unknown;
}

interface FactWriter {
  // `null` scope: fixtures are internal writes, not a caller's (#1102).
  submitBinaryFacts: (
    facts: FactDraft[],
    scope: null,
  ) => Promise<{ facts: any[] }>;
}

/**
 * Insert facts through FactService and return the stored rows in draft
 * order. Temp UIDs ("1"–"99") are replaced by freshly reserved entity UIDs, the
 * same UID across the batch for the same temp UID.
 */
export async function insertFacts(
  factService: FactWriter,
  drafts: FactDraft[],
): Promise<any[]> {
  const { facts } = await factService.submitBinaryFacts(drafts, null);
  // Fact UIDs are reserved in draft order from one ascending sequence.
  return [...facts].sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
}

export interface Minted {
  uid: Uid;
  factUid: Uid;
}

const minted = (row: any): Minted => ({
  uid: row.lh_object_uid,
  factUid: row.fact_uid,
});

/** A new kind: `name > 1146 > parent` (or another taxonomic relation). */
export async function mintKind(
  factService: FactWriter,
  kind: {
    name: string;
    parentUid: Uid;
    parentName?: string;
    collectionUid?: Uid;
    relTypeUid?: Uid;
    relTypeName?: string;
    [column: string]: unknown;
  },
): Promise<Minted> {
  const {
    name,
    parentUid,
    parentName = "",
    relTypeUid = "1146",
    relTypeName = "is a specialization of",
    collectionUid,
    ...columns
  } = kind;
  const [row] = await insertFacts(factService, [
    {
      ...columns,
      lh_object_uid: tempUid(1),
      lh_object_name: name,
      rel_type_uid: relTypeUid,
      rel_type_name: relTypeName,
      rh_object_uid: parentUid,
      rh_object_name: parentName,
      collection_uid: collectionUid,
    },
  ]);
  return minted(row);
}

/** A new individual: `name > 1225 > kind`. */
export async function mintIndividual(
  factService: FactWriter,
  individual: {
    name: string;
    kindUid: Uid;
    kindName?: string;
    collectionUid?: Uid;
    [column: string]: unknown;
  },
): Promise<Minted> {
  const {
    name,
    kindUid,
    kindName = "",
    collectionUid,
    ...columns
  } = individual;
  const [row] = await insertFacts(factService, [
    {
      ...columns,
      lh_object_uid: tempUid(1),
      lh_object_name: name,
      rel_type_uid: "1225",
      rel_type_name: "is classified as a",
      rh_object_uid: kindUid,
      rh_object_name: kindName,
      collection_uid: collectionUid,
    },
  ]);
  return minted(row);
}

/**
 * Fixture methods and kinds (#1056). A platform test may write throwaway
 * methods to its clone to exercise the runtime; they are scaffolding, not
 * content, so they follow these rules:
 * - defined inside the test, for the test: a minimal DSL exercising one
 *   feature (or an existing native key / assert validator, which are platform
 *   code), never a realistic domain method or a shared deployable module;
 * - named `fx_…`, so they can't collide with, or be mistaken for, a real
 *   method in the clone;
 * - mounted on a kind the test mints under a quintessential root, never on
 *   the root itself;
 * - no teardown: the clone is dropped after the file.
 * Whether a real method (`requalify`, …) behaves is a content check
 * (`content-checks/`), not a platform test.
 */
export const FIXTURE_PREFIX = "fx_";

function requireFixtureName(name: string): void {
  if (!name.startsWith(FIXTURE_PREFIX)) {
    throw new Error(
      `Fixture names start with '${FIXTURE_PREFIX}', got '${name}'`,
    );
  }
}

/** A throwaway kind under `parentUid` (a quintessential root or a fixture kind). */
export async function mintFixtureKind(
  factService: FactWriter,
  kind: {
    name: string;
    parentUid: Uid;
    parentName?: string;
    collectionUid?: Uid;
  },
): Promise<Uid> {
  requireFixtureName(kind.name);
  const { uid } = await mintKind(factService, kind);
  return uid;
}

interface FixtureAuthor {
  defineMethod: (...args: any[]) => Promise<{ methodEntityUid: Uid }>;
  defineNativeMethod: (...args: any[]) => Promise<{ methodEntityUid: Uid }>;
}

/**
 * A throwaway method on a fixture kind: `dsl` for a DSL method, or `native`
 * naming an existing NATIVE_READERS key. Instance-wired (2069) unless
 * `isStatic` (1727). Returns the method entity UID.
 */
export async function defineFixtureMethod(
  author: FixtureAuthor,
  method: {
    name: string;
    kindUid: Uid;
    params?: unknown[];
    returns?: unknown[];
    dsl?: string;
    native?: string;
    isStatic?: boolean;
  },
): Promise<Uid> {
  requireFixtureName(method.name);
  const { name, kindUid, params = [], returns, dsl, native, isStatic } = method;
  if ((dsl === undefined) === (native === undefined)) {
    throw new Error(
      `Fixture method '${name}' needs exactly one of dsl or native`,
    );
  }
  const { methodEntityUid } =
    dsl !== undefined
      ? await author.defineMethod(
          name,
          kindUid,
          params,
          dsl,
          returns,
          "fixture",
          isStatic,
        )
      : await author.defineNativeMethod(
          name,
          kindUid,
          params,
          native,
          returns,
          "fixture",
          isStatic,
        );
  return methodEntityUid;
}
