import { AsyncLocalStorage } from 'async_hooks';
import type { PoolClient, QueryResult } from 'pg';

/**
 * A rolled-back scope (#1046): every Postgres statement issued inside it runs
 * on one transaction that is always rolled back, so the scope sees its own
 * writes and nobody else ever does. It is what makes a method dry-run behave
 * like a real run against a throwaway copy of the database.
 *
 * Code inside the scope needs no changes:
 * - `GraphServicePg` sends every query to the scope's client.
 * - `getClient()` hands out a proxy whose BEGIN / COMMIT / ROLLBACK become
 *   SAVEPOINT / RELEASE / ROLLBACK TO, so services that manage their own
 *   transactions (deleteFact, submitBinaryFacts) nest inside the scope.
 * - Each statement runs under its own savepoint, so a failed statement undoes
 *   only itself, as it would under autocommit, instead of aborting the scope.
 *
 * Redis has no rollback: CacheService keeps the scope's taxonomy cache
 * changes in a per-scope overlay and reads it over Redis (#1047).
 */
export interface RolledBackScope {
  client: PoolClient;
  /** Set once the scope has ended; later queries from detached work throw. */
  closed: boolean;
  savepointSeq: number;
  /** Serializes statements: savepoint pairs must not interleave on one client. */
  queue: Promise<unknown>;
}

const storage = new AsyncLocalStorage<RolledBackScope>();

export function currentScope(): RolledBackScope | undefined {
  return storage.getStore();
}

/** True inside a rolled-back scope, including detached work that outlives it. */
export function inRolledBackScope(): boolean {
  return storage.getStore() !== undefined;
}

export function runInScope<T>(
  client: PoolClient,
  fn: () => Promise<T>,
): { scope: RolledBackScope; result: Promise<T> } {
  const scope: RolledBackScope = {
    client,
    closed: false,
    savepointSeq: 0,
    queue: Promise.resolve(),
  };
  return { scope, result: storage.run(scope, fn) };
}

function nextSavepoint(scope: RolledBackScope): string {
  scope.savepointSeq += 1;
  return `rlc_sp_${scope.savepointSeq}`;
}

/** Run `fn` on the scope's client once every earlier statement has finished. */
function serialized<T>(
  scope: RolledBackScope,
  fn: () => Promise<T>,
): Promise<T> {
  if (scope.closed) {
    return Promise.reject(
      new Error('Query issued after its rolled-back scope ended'),
    );
  }
  const run = scope.queue.then(fn, fn);
  scope.queue = run.catch(() => undefined);
  return run;
}

/** One statement with autocommit-like failure isolation. */
export function scopedQuery(
  scope: RolledBackScope,
  text: string,
  params?: unknown[],
): Promise<QueryResult> {
  return serialized(scope, async () => {
    const sp = nextSavepoint(scope);
    await scope.client.query(`SAVEPOINT ${sp}`);
    try {
      const result = await scope.client.query(text, params as any[]);
      await scope.client.query(`RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (error) {
      await scope.client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
      await scope.client.query(`RELEASE SAVEPOINT ${sp}`);
      throw error;
    }
  });
}

function control(scope: RolledBackScope, text: string): Promise<unknown> {
  return serialized(scope, () => scope.client.query(text));
}

const EMPTY_RESULT = {
  command: '',
  rowCount: 0,
  oid: 0,
  fields: [],
  rows: [],
} as unknown as QueryResult;

/**
 * The stand-in for `pool.connect()` inside a scope. It shares the scope's
 * connection, maps transaction control onto savepoints, and never releases
 * the connection (the scope owns it).
 */
export function savepointClient(scope: RolledBackScope): PoolClient {
  const open: string[] = [];

  const query = async (text: string, params?: unknown[]) => {
    const command = text.trim().replace(/;$/, '').toUpperCase();

    if (command === 'BEGIN') {
      const sp = nextSavepoint(scope);
      open.push(sp);
      await control(scope, `SAVEPOINT ${sp}`);
      return EMPTY_RESULT;
    }
    if (command === 'COMMIT') {
      const sp = open.pop();
      if (sp) await control(scope, `RELEASE SAVEPOINT ${sp}`);
      return EMPTY_RESULT;
    }
    if (command === 'ROLLBACK') {
      const sp = open.pop();
      if (sp) {
        await control(scope, `ROLLBACK TO SAVEPOINT ${sp}`);
        await control(scope, `RELEASE SAVEPOINT ${sp}`);
      }
      return EMPTY_RESULT;
    }
    if (
      /^(BEGIN|START TRANSACTION|COMMIT|END|ROLLBACK|ABORT)\b/.test(command)
    ) {
      throw new Error(
        `Unsupported transaction statement inside a rolled-back scope: ${text}`,
      );
    }
    return scopedQuery(scope, text, params);
  };

  return { query, release: () => undefined } as unknown as PoolClient;
}
