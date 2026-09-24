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
import { Pool, PoolConfig } from 'pg';
import Redis, { RedisOptions } from 'ioredis';
import { CLONE_PREFIX, RUN_REDIS_DB, pgServer, redisUrl } from './template';

/** The spec file's clone. Throws unless the clone environment set it up. */
export function e2eDatabase(): string {
  const database = process.env.POSTGRES_DB;
  if (!database || !database.startsWith(CLONE_PREFIX)) {
    throw new Error(
      `E2E specs run only on a per-file clone, got POSTGRES_DB=${database ?? '(unset)'}. ` +
        'Run them with `yarn test:e2e`.',
    );
  }
  return database;
}

export function e2eRedisDb(): number {
  const db = Number(process.env.E2E_REDIS_DB);
  if (db !== RUN_REDIS_DB) {
    throw new Error(
      `E2E specs use Redis index ${RUN_REDIS_DB} only, got E2E_REDIS_DB=${process.env.E2E_REDIS_DB ?? '(unset)'}. ` +
        'Run them with `yarn test:e2e`.',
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

/** Anything FactService.submitBinaryFacts accepts. UIDs 1–100 are temp UIDs. */
export interface FactDraft {
  lh_object_uid: number;
  rel_type_uid: number;
  rh_object_uid: number;
  [column: string]: unknown;
}

interface FactWriter {
  submitBinaryFacts: (facts: FactDraft[]) => Promise<{ facts: any[] }>;
}

/**
 * Insert facts through FactService and return the stored rows in draft
 * order. Temp UIDs (1–100) are replaced by freshly reserved entity UIDs, the
 * same UID across the batch for the same temp UID.
 */
export async function insertFacts(
  factService: FactWriter,
  drafts: FactDraft[],
): Promise<any[]> {
  const { facts } = await factService.submitBinaryFacts(drafts);
  // Fact UIDs are reserved in draft order from one ascending sequence.
  return [...facts].sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid));
}

export interface Minted {
  uid: number;
  factUid: number;
}

const minted = (row: any): Minted => ({
  uid: Number(row.lh_object_uid),
  factUid: Number(row.fact_uid),
});

/** A new kind: `name > 1146 > parent` (or another taxonomic relation). */
export async function mintKind(
  factService: FactWriter,
  kind: {
    name: string;
    parentUid: number;
    parentName?: string;
    collectionUid?: number;
    relTypeUid?: number;
    relTypeName?: string;
    [column: string]: unknown;
  },
): Promise<Minted> {
  const {
    name,
    parentUid,
    parentName = '',
    relTypeUid = 1146,
    relTypeName = 'is a specialization of',
    collectionUid,
    ...columns
  } = kind;
  const [row] = await insertFacts(factService, [
    {
      ...columns,
      lh_object_uid: 1,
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
    kindUid: number;
    kindName?: string;
    collectionUid?: number;
    [column: string]: unknown;
  },
): Promise<Minted> {
  const {
    name,
    kindUid,
    kindName = '',
    collectionUid,
    ...columns
  } = individual;
  const [row] = await insertFacts(factService, [
    {
      ...columns,
      lh_object_uid: 1,
      lh_object_name: name,
      rel_type_uid: 1225,
      rel_type_name: 'is classified as a',
      rh_object_uid: kindUid,
      rh_object_name: kindName,
      collection_uid: collectionUid,
    },
  ]);
  return minted(row);
}
