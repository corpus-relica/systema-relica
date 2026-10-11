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
  async execQuery(
    queryNameOrString: string,
    params = null,
    settings?: Record<string, string>,
  ) {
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
      return this.mapPostgresResult(result);
    } catch (error) {
      this.logger.error("PostgreSQL query error:", error);
      throw error;
    }
  }

  async execWriteQuery(queryNameOrString: string, params = null) {
    // For PostgreSQL, write queries are handled the same as read queries
    return this.execQuery(queryNameOrString, params);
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
   * Find existing fact by semantic triplet (lh_object_uid, rel_type_uid, rh_object_uid)
   * Used by scaffold to determine if a relationship already exists in the database
   * @param lh_object_uid Left-hand object UID
   * @param rel_type_uid Relation type UID
   * @param rh_object_uid Right-hand object UID
   * @returns fact_uid if found, undefined if not found
   * @throws Error if database query fails
   */
  async findFactByTriplet(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
  ): Promise<number | undefined> {
    const query = `
      SELECT fact_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
      ]);

      if (result.rows.length > 0) {
        return Number(result.rows[0].fact_uid);
      }

      // No existing fact found - this is valid, will CREATE new fact
      return undefined;
    } catch (error) {
      this.logger.error(
        `Database error during fact triplet lookup (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid}):`,
        error,
      );
      // Re-throw error - don't silently create duplicate facts on DB errors
      throw new Error(`Failed to lookup fact by triplet: ${error.message}`);
    }
  }

  /**
   * Find existing fact by semantic triplet with field-based lookup
   * Used by scaffold to determine if a relationship already exists when we have
   * the field value but not the rh_object_uid (e.g., for _field specs)
   *
   * @param lh_object_uid Left-hand object UID
   * @param rel_type_uid Relation type UID
   * @param field_name Name of the field to match (must be whitelisted)
   * @param field_value Value to match in the specified field
   * @returns Object with fact_uid and rh_object_uid if found, undefined if not found
   * @throws Error if field_name is not whitelisted or if database query fails
   */
  async findFactByTripletAndField(
    lh_object_uid: number,
    rel_type_uid: number,
    field_name: string,
    field_value: string,
  ): Promise<{ fact_uid: number; rh_object_uid: number } | undefined> {
    // Whitelist of allowed field names from Fact interface
    const allowedFields = [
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
      "effective_from",
      "latest_update",
      "author",
      "reference",
      "intention",
    ];

    if (!allowedFields.includes(field_name)) {
      throw new Error(
        `Invalid field name for fact lookup: ${field_name}. Must be one of: ${allowedFields.join(", ")}`,
      );
    }

    // Construct query with validated field name (safe from SQL injection)
    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND ${field_name} = $3
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [
        lh_object_uid,
        rel_type_uid,
        field_value,
      ]);

      if (result.rows.length > 0) {
        const foundFactUid = Number(result.rows[0].fact_uid);
        const foundRhUid = Number(result.rows[0].rh_object_uid);
        return { fact_uid: foundFactUid, rh_object_uid: foundRhUid };
      }

      // No existing fact found - this is valid, will CREATE new fact
      return undefined;
    } catch (error) {
      this.logger.error(
        `Database error during fact triplet+field lookup (${lh_object_uid}, ${rel_type_uid}, ${field_name}='${field_value}'):`,
        error,
      );
      // Re-throw error - don't silently create duplicate facts on DB errors
      throw new Error(
        `Failed to lookup fact by triplet and field: ${error.message}`,
      );
    }
  }

  /**
   * Find the classification fact for an entity (rel_type_uid = 1225)
   * Used when updating root fields on existing entities
   */
  async findClassificationFact(
    lh_object_uid: number,
  ): Promise<{ fact_uid: number; rh_object_uid: number } | undefined> {
    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = 1225
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [lh_object_uid]);

      if (result.rows.length > 0) {
        const foundFactUid = Number(result.rows[0].fact_uid);
        const foundRhUid = Number(result.rows[0].rh_object_uid);
        return { fact_uid: foundFactUid, rh_object_uid: foundRhUid };
      }

      // No classification fact found - entity doesn't exist or hasn't been classified
      return undefined;
    } catch (error) {
      this.logger.error(
        `Database error during classification fact lookup for entity ${lh_object_uid}:`,
        error,
      );
      throw new Error(`Failed to lookup classification fact: ${error.message}`);
    }
  }

  /**
   * Find existing fact by relationship only (lh_object_uid, rel_type_uid)
   * Used for singular (non-array) relationships where only one fact can exist
   * For example: start_point has only ONE value, so we can find it without knowing the rh_object_uid
   *
   * @param lh_object_uid Left-hand object UID
   * @param rel_type_uid Relation type UID
   * @returns Object with fact_uid and rh_object_uid if found, undefined if not found
   * @throws Error if database query fails
   */
  async findFactByRelationship(
    lh_object_uid: number,
    rel_type_uid: number,
  ): Promise<{ fact_uid: number; rh_object_uid: number } | undefined> {
    const query = `
      SELECT fact_uid, rh_object_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
      LIMIT 1
    `;

    try {
      const result = await this.query(query, [lh_object_uid, rel_type_uid]);

      if (result.rows.length > 0) {
        const foundFactUid = Number(result.rows[0].fact_uid);
        const foundRhUid = Number(result.rows[0].rh_object_uid);
        return { fact_uid: foundFactUid, rh_object_uid: foundRhUid };
      }

      // No fact found - this is valid for CREATE operations
      return undefined;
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

  private convertToPostgresParams(queryName: string, params: any): any[] {
    if (!params) return [];

    // If params is already an array, it's positional - return as-is
    if (Array.isArray(params)) {
      return params;
    }

    // Parameter mappings for each query (Neo4j param name -> PostgreSQL position)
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
      requiredRole1: ["uid"],
      requiredRole2: ["uid"],
      requiringRelations: ["uid"],
      factFromFactUID: ["factUID"],
      possibleRolePlayers: ["uid"],
      possibleRoles: ["uid"],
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
      updateFactDefinitionQuery: [
        "fact_uid",
        "full_definition",
        "partial_definition",
      ],
      updateFactCollectionQuery: [
        "fact_uid",
        "collection_uid",
        "collection_name",
      ],
      updateFactNameQuery: ["fact_uid", "name"],
      updateFactNamesQuery: ["fact_uid", "lh_name", "rh_name"],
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

  private mapPostgresResult(pgResult: any): any[] {
    // For PostgreSQL, return plain objects directly without Neo4j wrapper
    return pgResult.rows.map((row) => {
      // Convert string numbers back to numbers for consistency
      const normalizedRow = { ...row };

      // Convert known numeric fields from strings to numbers
      const numericFields = [
        "fact_uid",
        "lh_object_uid",
        "rh_object_uid",
        "rel_type_uid",
        "collection_uid",
        "language_uid",
        "uom_uid",
        "successor_uid",
        "validity_context_uid",
        "lh_context_uid",
        "rh_role_uid",
        "lh_role_uid",
        "total",
        "count",
      ];

      numericFields.forEach((field) => {
        if (
          normalizedRow[field] !== null &&
          normalizedRow[field] !== undefined
        ) {
          normalizedRow[field] = Number(normalizedRow[field]);
        }
      });

      // Return plain object for PostgreSQL usage
      return normalizedRow;
    });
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
