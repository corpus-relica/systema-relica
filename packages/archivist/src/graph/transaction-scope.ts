import { AsyncLocalStorage } from "async_hooks";
import type { PoolClient, QueryResult } from "pg";
import { Uid } from "@relica/types";

/**
 * A transaction scope: every Postgres statement issued inside it runs on one
 * transaction, so the scope sees its own writes and nobody else does until it
 * ends. It ends one of two ways:
 * - rolled back, always (#1046): a method dry run behaves like a real run
 *   against a throwaway copy of the database;
 * - committed if the work succeeds, rolled back if it throws (#1054): a real
 *   method invoke writes all or nothing.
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
 * changes in a per-scope overlay and reads it over Redis (#1047). Whatever
 * must only happen once the writes are real (cache writes, deletion and
 * change announcements) is handed to `deferToCommit`: run after a COMMIT,
 * dropped on a rollback.
 */
export type ScopeMode = "rollback" | "commit";

export interface TransactionScope {
  client: PoolClient;
  mode: ScopeMode;
  /** Set once the scope has ended; later queries from detached work throw. */
  closed: boolean;
  savepointSeq: number;
  /** Serializes statements: savepoint pairs must not interleave on one client. */
  queue: Promise<unknown>;
  /** Work to run once the transaction has committed, in order. */
  afterCommit: AfterCommitWork[];
  /** Entity UIDs handed out inside the scope, in order (UIDService). */
  minted: Uid[];
}

export type AfterCommitWork = () => unknown | Promise<unknown>;

const storage = new AsyncLocalStorage<TransactionScope>();

export function currentScope(): TransactionScope | undefined {
  return storage.getStore();
}

/**
 * True inside any transaction scope, including detached work that outlives
 * it: such work must not schedule anything of its own (its queries would
 * fail once the scope ends).
 */
export function inTransactionScope(): boolean {
  return storage.getStore() !== undefined;
}

/** True inside a scope that will always be rolled back (a dry run). */
export function inRolledBackScope(): boolean {
  return storage.getStore()?.mode === "rollback";
}

/**
 * Hand `work` to the current scope if there is one: a committing scope runs it
 * after its COMMIT (`first` puts it ahead of work already queued), a
 * rolled-back scope drops it, and so does a scope that rolls back. Returns
 * false outside any scope, where the caller does the work now.
 */
export function deferToCommit(
  work: AfterCommitWork,
  options: { first?: boolean } = {},
): boolean {
  const scope = storage.getStore();
  if (!scope) return false;
  if (scope.mode === "commit" && !scope.closed) {
    if (options.first) scope.afterCommit.unshift(work);
    else scope.afterCommit.push(work);
  }
  return true;
}

/**
 * Note entity UIDs handed out inside the current scope, if any, so a method
 * script can tell the things it made from the things it found (#1276).
 */
export function noteMinted(uids: Uid[]): void {
  storage.getStore()?.minted.push(...uids);
}

/** Entity UIDs handed out inside the current scope so far. */
export function mintedInScope(): readonly Uid[] {
  return storage.getStore()?.minted ?? [];
}

export function runInScope<T>(
  client: PoolClient,
  fn: () => Promise<T>,
  mode: ScopeMode = "rollback",
): { scope: TransactionScope; result: Promise<T> } {
  const scope: TransactionScope = {
    client,
    mode,
    closed: false,
    savepointSeq: 0,
    queue: Promise.resolve(),
    afterCommit: [],
    minted: [],
  };
  return { scope, result: storage.run(scope, fn) };
}

function nextSavepoint(scope: TransactionScope): string {
  scope.savepointSeq += 1;
  return `rlc_sp_${scope.savepointSeq}`;
}

/** Run `fn` on the scope's client once every earlier statement has finished. */
function serialized<T>(
  scope: TransactionScope,
  fn: () => Promise<T>,
): Promise<T> {
  if (scope.closed) {
    return Promise.reject(
      new Error("Query issued after its transaction scope ended"),
    );
  }
  const run = scope.queue.then(fn, fn);
  scope.queue = run.catch(() => undefined);
  return run;
}

/** One statement with autocommit-like failure isolation. */
export function scopedQuery(
  scope: TransactionScope,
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

function control(scope: TransactionScope, text: string): Promise<unknown> {
  return serialized(scope, () => scope.client.query(text));
}

const EMPTY_RESULT = {
  command: "",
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
export function savepointClient(scope: TransactionScope): PoolClient {
  const open: string[] = [];

  const query = async (text: string, params?: unknown[]) => {
    const command = text.trim().replace(/;$/, "").toUpperCase();

    if (command === "BEGIN") {
      const sp = nextSavepoint(scope);
      open.push(sp);
      await control(scope, `SAVEPOINT ${sp}`);
      return EMPTY_RESULT;
    }
    if (command === "COMMIT") {
      const sp = open.pop();
      if (sp) await control(scope, `RELEASE SAVEPOINT ${sp}`);
      return EMPTY_RESULT;
    }
    if (command === "ROLLBACK") {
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
        `Unsupported transaction statement inside a transaction scope: ${text}`,
      );
    }
    return scopedQuery(scope, text, params);
  };

  return { query, release: () => undefined } as unknown as PoolClient;
}
