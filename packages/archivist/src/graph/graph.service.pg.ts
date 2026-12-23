import { Injectable, Logger } from "@nestjs/common";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import * as queries from "./queries.pg";
import {
  currentScope,
  runInScope,
  savepointClient,
  ScopeMode,
  scopedQuery,
} from "./transaction-scope";
import { Uid } from "@relica/types";

const POOL_SIZE = 20;

/** Warn when this many committing runs hold connections at once (#1054). */
export const COMMITTING_SCOPES_WARNING = 10;

/** A committing run took longer than its time limit and was rolled back. */
export class ScopeTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(
      `Took longer than ${Math.round(timeoutMs / 1000)} s; rolled back, nothing was written`,
    );
    this.name = "ScopeTimeoutError";
  }
}

/**
 * The COMMIT statement failed without Postgres saying why (the connection
 * broke): the transaction may or may not have committed (#1276). A COMMIT
 * that Postgres refuses (an SQLSTATE) rolled back, and throws that error.
 */
export class CommitOutcomeUnknownError extends Error {
  constructor(readonly cause: unknown) {
    super(
      `The commit didn't report back (${cause instanceof Error ? cause.message : String(cause)}); it may or may not have been written`,
    );
    this.name = "CommitOutcomeUnknownError";
  }
}

const LOOKUP_COLUMNS = [
  "lh_object_name",
  "lh_role_name",
  "lh_context_name",
  "rel_type_name",
  "rh_object_name",
  "rh_role_name",
  "uom_name",
  "partial_definition",
  "full_definition",
  "collection_name",
  "validity_context_name",
  "language",
  "remarks",
  "approval_status",
  "author",
  "reference",
  "intention",
];

/** SQL: the fact is global or in one of the collections in this parameter. */
const visibleIn = (parameter: string) =>
  `(collection_uid = ANY(${parameter}::text[]) OR collection_uid IS NULL)`;

@Injectable()
export class GraphServicePg {
  private readonly logger = new Logger(GraphServicePg.name);
  private pgPool: Pool;

  constructor(private readonly configService: ConfigService) {
    this.logger.log("Initializing PostgreSQL-only GraphService");

    // Initialize PostgreSQL connection pool
    // Handle case where configService might not be available in tests
    this.pgPool = new Pool({
      host:
        this.configService?.get?.("POSTGRES_HOST") ||
        process.env.POSTGRES_HOST ||
        "localhost",
      port: parseInt(
        this.configService?.get?.("POSTGRES_PORT") ||
          process.env.POSTGRES_PORT ||
          "5432",
      ),
      database:
        this.configService?.get?.("POSTGRES_DB") ||
        process.env.POSTGRES_DB ||
        "postgres",
      user:
        this.configService?.get?.("POSTGRES_USER") ||
        process.env.POSTGRES_USER ||
        "postgres",
      password:
        this.configService?.get?.("POSTGRES_PASSWORD") ||
        process.env.POSTGRES_PASSWORD ||
        "password",
      max: POOL_SIZE,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });
  }

  /**
   * `settings` are Postgres settings that hold for this one statement only,
   * e.g. the trigram threshold `<%` reads (#953); see queryWithSettings.
   */
  async execQuery<T = Record<string, unknown>>(
    queryNameOrString: string,
    params = null,
    settings?: Record<string, string>,
  ): Promise<T[]> {
    // Determine if this is a query name or a raw query string
    const query = queries[queryNameOrString] || queryNameOrString;

    if (!query) {
      throw new Error(`Query not found: ${queryNameOrString}`);
    }

    // Convert parameters to PostgreSQL array format
    const pgParams = this.convertToPostgresParams(queryNameOrString, params);

    try {
      const result = settings
        ? await this.queryWithSettings(query, pgParams, settings)
        : await this.query(query, pgParams);
      return this.mapPostgresResult<T>(result);
    } catch (error) {
      this.logger.error("PostgreSQL query error:", error);
      throw error;
    }
  }

  async execWriteQuery<T = Record<string, unknown>>(
    queryNameOrString: string,
    params = null,
  ): Promise<T[]> {
    // For PostgreSQL, write queries are handled the same as read queries
    return this.execQuery<T>(queryNameOrString, params);
  }

  // Expose pool for transaction handling. Inside a rolled-back scope this is
  // a proxy on the scope's connection whose BEGIN/COMMIT/ROLLBACK are
  // savepoints (see transaction-scope.ts).
  async getClient() {
    const scope = currentScope();
    if (scope) return savepointClient(scope);
    return await this.pgPool.connect();
  }

  /**
   * Run `fn` with every query from this service on one transaction that is
   * always rolled back (#1046: method dry-run). `fn` sees its own writes;
   * nothing it does is ever committed, and work deferred to a commit
   * (`deferToCommit`) is dropped. Calls nested inside a rolled-back scope join
   * it; inside a committing scope a dry run would be committed with it, so
   * that is refused.
   */
  async runRolledBack<T>(fn: () => Promise<T>): Promise<T> {
    const outer = currentScope();
    if (outer?.mode === "commit") {
      throw new Error("A dry run can't run inside a committing run");
    }
    if (outer) return fn();
    return this.runScoped("rollback", fn);
  }

  /**
   * Run `fn` with every query from this service on one transaction that is
   * committed if `fn` succeeds and rolled back if it throws (#1054: a real
   * method invoke writes all or nothing). Work deferred with `deferToCommit`
   * (cache writes, deletion and change announcements) runs after the COMMIT,
   * in order, before this returns, and is dropped on a rollback. Calls nested
   * in any scope join it, so inside a dry run this stays rolled back.
   *
   * With `timeoutMs`, a run that takes longer is rolled back and rejects with
   * a `ScopeTimeoutError`; no single statement may outlast it either.
   *
   * With `verify`, the run's result is checked after `fn`, inside the scope
   * and the time limit, before the COMMIT; a throw rolls everything back
   * (#1266: a real invoke must pass Submit's check). Only the call that
   * opens the scope verifies: a joining call ignores it, so the scope's
   * owner decides (a dry run reports, a script commit checks its totals).
   */
  async runCommitted<T>(
    fn: () => Promise<T>,
    options: { timeoutMs?: number; verify?: (result: T) => Promise<void> } = {},
  ): Promise<T> {
    if (currentScope()) return fn();
    const { verify } = options;
    const run = verify
      ? async () => {
          const result = await fn();
          await verify(result);
          return result;
        }
      : fn;
    return this.runScoped("commit", run, options.timeoutMs);
  }

  private openCommittingScopes = 0;

  private async runScoped<T>(
    mode: ScopeMode,
    fn: () => Promise<T>,
    timeoutMs?: number,
  ): Promise<T> {
    const client = await this.pgPool.connect();
    if (mode === "commit") this.noteCommittingScopeOpened();

    let timer: NodeJS.Timeout | undefined;
    const { scope, result } = runInScope(
      client,
      async () => {
        await client.query("BEGIN");
        if (timeoutMs) {
          await client.query(
            `SET LOCAL statement_timeout = ${Math.ceil(timeoutMs)}`,
          );
        }
        return fn();
      },
      mode,
    );
    const outcome = timeoutMs
      ? Promise.race([
          result,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new ScopeTimeoutError(timeoutMs)),
              timeoutMs,
            );
          }),
        ])
      : result;
    // A timed-out `fn` goes on until its next query fails on the closed scope
    result.catch(() => undefined);

    let value: T;
    let failure: unknown;
    let failed = false;
    try {
      value = await outcome;
    } catch (error) {
      failed = true;
      failure = error;
    } finally {
      if (timer) clearTimeout(timer);
    }

    // Close the scope so later queries from detached work fail loudly instead
    // of using a released connection, then wait for statements already queued.
    scope.closed = true;
    await scope.queue;

    const commit = mode === "commit" && !failed;
    let releaseError: Error | undefined;
    try {
      await client.query(commit ? "COMMIT" : "ROLLBACK");
    } catch (error) {
      releaseError = error as Error;
      this.logger.error(
        `Transaction scope: ${commit ? "COMMIT" : "ROLLBACK"} failed`,
        error,
      );
      if (commit) {
        failed = true;
        failure = (error as { code?: unknown })?.code
          ? error
          : new CommitOutcomeUnknownError(error);
      }
    }
    client.release(releaseError);
    if (mode === "commit") this.openCommittingScopes--;

    const deferred = scope.afterCommit.splice(0);
    if (failed) throw failure;

    // Outside the scope now: the work sees committed data and Redis.
    for (const work of deferred) {
      try {
        await work();
      } catch (error) {
        this.logger.error("Work deferred to a commit failed", error);
      }
    }
    return value!;
  }

  /** A committing run holds a pooled connection until it ends (#1054). */
  private noteCommittingScopeOpened() {
    this.openCommittingScopes++;
    if (this.openCommittingScopes >= COMMITTING_SCOPES_WARNING) {
      this.logger.warn(
        `${this.openCommittingScopes} committing runs hold database connections at once (pool of ${POOL_SIZE}); other requests may wait for one`,
      );
    }
  }

  /**
   * One statement in its own transaction, after `set_config(name, value,
   * true)` for each setting, so the settings end with it. Inside a rolled-back
   * scope it runs under a savepoint, and the settings last until the scope
   * ends.
   */
  private async queryWithSettings(
    text: string,
    params: unknown[],
    settings: Record<string, string>,
  ) {
    const client = await this.getClient();
    try {
      await client.query("BEGIN");
      for (const [name, value] of Object.entries(settings)) {
        await client.query("SELECT set_config($1, $2, true)", [name, value]);
      }
      const result = await client.query(text, params as any[]);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Every query goes through here so a rolled-back scope can claim it. */
  private query(text: string, params?: unknown[]) {
    const scope = currentScope();
    if (scope) return scopedQuery(scope, text, params);
    return this.pgPool.query(text, params as any[]);
  }

  /**
   * Answers the UID of a fact with this triple, among global facts and those
   * of the caller's collections; undefined when there is none.
   */
  async findFactByTriplet(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    visibleCollections: Uid[],
  ): Promise<Uid | undefined> {
    const query = `
      SELECT fact_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
        AND ${visibleIn("$4")}
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        visibleCollections,
      ]);
      return result.rows[0]?.fact_uid;
    } catch (error) {
      this.logger.error(
        `Database error during fact triplet lookup (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid}):`,
        error,
      );
      throw new Error(`Failed to lookup fact by triplet: ${error.message}`);
    }
  }

  /**
   * Answers a fact of this thing and relation whose column holds this value,
   * among global facts and those of the caller's collections; undefined when
   * there is none.
   * @throws if the column isn't one a fact may be looked up by
   */
  async findFactByTripletAndField(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    field_name: string,
    field_value: string,
    visibleCollections: Uid[],
  ): Promise<{ fact_uid: Uid; rh_object_uid: Uid } | undefined> {
    if (!LOOKUP_COLUMNS.includes(field_name)) {
      throw new Error(
        `Invalid field name for fact lookup: ${field_name}. Must be one of: ${LOOKUP_COLUMNS.join(", ")}`,
      );
    }

    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND ${field_name} = $3
        AND ${visibleIn("$4")}
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        rel_type_uid,
        field_value,
        visibleCollections,
      ]);
      return result.rows[0];
    } catch (error) {
      this.logger.error(
        `Database error during fact triplet+field lookup (${lh_object_uid}, ${rel_type_uid}, ${field_name}='${field_value}'):`,
        error,
      );
      throw new Error(
        `Failed to lookup fact by triplet and field: ${error.message}`,
      );
    }
  }

  /**
   * Answers a classification (1225) of this thing, among global facts and
   * those of the caller's collections; undefined when there is none.
   */
  async findClassificationFact(
    lh_object_uid: Uid,
    visibleCollections: Uid[],
  ): Promise<{ fact_uid: Uid; rh_object_uid: Uid } | undefined> {
    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = '1225'
        AND ${visibleIn("$2")}
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        visibleCollections,
      ]);
      return result.rows[0];
    } catch (error) {
      this.logger.error(
        `Database error during classification fact lookup for entity ${lh_object_uid}:`,
        error,
      );
      throw new Error(`Failed to lookup classification fact: ${error.message}`);
    }
  }

  /**
   * Answers a fact of this thing and relation, whatever its right side, among
   * global facts and those of the caller's collections; undefined when there
   * is none.
   */
  async findFactByRelationship(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    visibleCollections: Uid[],
  ): Promise<{ fact_uid: Uid; rh_object_uid: Uid } | undefined> {
    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND ${visibleIn("$3")}
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        rel_type_uid,
        visibleCollections,
      ]);
      return result.rows[0];
    } catch (error) {
      this.logger.error(
        `Database error during relationship lookup (${lh_object_uid}, ${rel_type_uid}):`,
        error,
      );
      throw new Error(
        `Failed to lookup fact by relationship: ${error.message}`,
      );
    }
  }

  /**
   * Answers a name of this thing from global facts and those of the caller's
   * collections; undefined when they hold none.
   */
  async findNameOf(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<string | undefined> {
    const [row] = await this.execQuery<{ name: string | null }>(
      `SELECT lh_object_uid AS uid, lh_object_name AS name
         FROM facts
        WHERE lh_object_uid = $1 AND ${visibleIn("$2")}
        UNION
       SELECT rh_object_uid AS uid, rh_object_name AS name
         FROM facts
        WHERE rh_object_uid = $1 AND ${visibleIn("$2")}
        LIMIT 1`,
      [uid, visibleCollections],
    );
    return row?.name || undefined;
  }

  /**
   * Answers a thing with this name (in any case) that this relation puts under
   * this kind, by a global fact or one of the caller's collections; undefined
   * when there is none.
   */
  async findClassifiedEntityByName(
    relationUid: Uid,
    typeUid: Uid,
    name: string,
    visibleCollections: Uid[],
  ): Promise<Uid | undefined> {
    const [row] = await this.execQuery<{ lh_object_uid: Uid }>(
      `SELECT lh_object_uid FROM facts
        WHERE rel_type_uid = $1
          AND rh_object_uid = $2
          AND LOWER(lh_object_name) = LOWER($3)
          AND ${visibleIn("$4")}
        LIMIT 1`,
      [relationUid, typeUid, name, visibleCollections],
    );
    return row?.lh_object_uid;
  }

  private convertToPostgresParams(queryName: string, params: any): any[] {
    if (!params) return [];

    // If params is already an array, it's positional - return as-is
    if (Array.isArray(params)) {
      return params;
    }

    // Parameter mappings for each query (param name -> PostgreSQL position)
    const parameterMappings = {
      fact: ["uid"],
      facts: ["uids"],
      entity: ["uid"],
      entities: ["uids"],
      partialDefs: ["uid"],
      textSearchQuery: [
        "relTypeUIDs",
        "exactMatch",
        "searchTerm",
        "collectionUID",
        "filterUIDs",
        "skip",
        "pageSize",
        "visibleCollections",
      ],
      countTextSearchQuery: [
        "relTypeUIDs",
        "exactMatch",
        "searchTerm",
        "collectionUID",
        "filterUIDs",
        "visibleCollections",
      ],
      uidSearchQuery: [
        "relTypeUIDs",
        "searchTerm",
        "collectionUID",
        "skip",
        "pageSize",
        "visibleCollections",
      ],
      countUIDSearchQuery: [
        "relTypeUIDs",
        "searchTerm",
        "collectionUID",
        "visibleCollections",
      ],
      specializationHierarchy: ["uid", "rel_type_uids"],
      allSubtypePaths: ["uid"],
      specializationFact: ["uid"],
      qualificationFact: ["uid"],
      qualificationsFact: ["uid"],
      supertypes: ["uid"],
      subtypes: ["uid"],
      classified: ["uid"],
      classificationFact: ["uid"],
      factFromFactUID: ["factUID"],
      synonyms: ["uid"],
      inverses: ["uid"],
      factsAboutIndividual: ["uid"],
      intrinsicAspectsDef: ["uid"],
      qualitativeAspectsDef: ["uid"],
      qualificationsOfAspect: ["uid"],
      partsDef: ["uid"],
      collectionsDef: ["uid"],
      allFactsInvolvingEntity: ["uid"],
      deleteFactQuery: ["uid"],
      deleteEntityQuery: ["uid"],
      getFactsBatch: ["skip", "range"],
      getFactsBatchOnRelationType: ["relationTypeUIDs", "skip", "range"],
      getListOfKindsQuery: ["sortOrder", "sortField", "skip", "pageSize"],
      reparentKindQuery: [
        "uid",
        "newParentUID",
        "partialDefinition",
        "fullDefinition",
        "latestUpdate",
      ],
      removeSupertypeQuery: ["uid", "supertypeUid"],
      allRelatedFactsQuery: ["start_uid", "end_uid"],
      allRelatedFactsQueryb: ["start_uid", "end_uid"],
      allRelatedFactsQueryc: ["start_uid", "rel_type_uids"],
      allRelatedFactsQueryd: ["start_uid", "rel_type_uids"],
      highestUID: ["minThreshold", "maxThreshold"],
    };

    // Check if queryName exists in queries
    const mapping =
      parameterMappings[queryName] ||
      parameterMappings[
        Object.keys(queries).find((key) => queries[key] === queryName)
      ];

    if (!mapping) {
      // Special handling for createFact
      if (
        queryName === "createFact" ||
        queryName.includes("INSERT INTO facts")
      ) {
        const props = params.properties || {};
        return [
          props.fact_uid,
          params.lh_object_uid || props.lh_object_uid,
          params.rh_object_uid || props.rh_object_uid,
          props.rel_type_uid,
          props.lh_object_name,
          props.rh_object_name,
          props.rel_type_name,
          props.partial_definition,
          props.full_definition,
          props.collection_uid,
          props.collection_name,
          props.language_uid,
          props.language,
          props.approval_status,
          props.author,
          props.reference,
        ];
      }
      // If no mapping, return empty array
      return [];
    }

    // Convert named parameters to positional array
    return mapping.map((paramName) => {
      const value = params[paramName];
      // Handle numeric conversions
      if (typeof value === "object" && value?.toNumber) {
        return value.toNumber();
      }
      return value;
    });
  }

  /**
   * Rows as Postgres gives them (#30): a UID column is text and stays text
   * (`#34E-1` is a UID; `Number()` of it is NaN). A query that counts casts
   * its own count (`count(*)::int`), since a bigint comes back as a string.
   */
  private mapPostgresResult<T>(pgResult: { rows: T[] }): T[] {
    return pgResult.rows;
  }

  // Transform methods for compatibility with existing code
  transformResult(res) {
    // For PostgreSQL, res is already a plain object
    const item = res.toObject ? res.toObject().r.properties : res;
    return {
      fact_uid: item.fact_uid,
      lh_object_uid: item.lh_object_uid,
      lh_object_name: item.lh_object_name,
      rel_type_uid: item.rel_type_uid,
      rel_type_name: item.rel_type_name,
      rh_object_uid: item.rh_object_uid,
      rh_object_name: item.rh_object_name,
      collection_uid: item.collection_uid,
      collection_name: item.collection_name,
      partial_definition: item.partial_definition,
      full_definition: item.full_definition,
      uom_uid: item.uom_uid,
      uom_name: item.uom_name,
    };
  }

  transformResults(res) {
    return res.map((item) => {
      return this.transformResult(item);
    });
  }

  transformPathResults(res) {
    this.logger.debug("transformPathResults");
    this.logger.debug(res);

    const result = res.map((item) => {
      const path = item.get("path");
      const rels = path.segments.map((seg) => {
        const { end } = seg;
        if (end.labels && end.labels.includes("Fact")) {
          return end.properties;
        }
        return null;
      });
      const filteredRels = rels.filter((rel) => rel !== null);
      return filteredRels;
    });
    return result;
  }

  // Cleanup method
  async onModuleDestroy() {
    if (this.pgPool) {
      await this.pgPool.end();
    }
  }
}
