import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool, PoolConfig, PoolClient, QueryResult } from "pg";

/**
 * How far setup got (#1382): `empty` (nothing loaded, no setup under way),
 * `complete`, or `unfinished` (a setup started and never finished).
 */
export type SetupProgress = "empty" | "complete" | "unfinished";

/**
 * A database without the graph's tables (#1383), e.g. "The facts table is
 * missing: apply db/init.sql first".
 */
export function missingTablesMessage(tables: string[]): string {
  const subject =
    tables.length === 1
      ? `The ${tables[0]} table is`
      : `The ${tables.join(" and ")} tables are`;
  return `${subject} missing: apply db/init.sql first`;
}

@Injectable()
export class PostgresService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PostgresService.name);
  private pool: Pool;
  private isConnected = false;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    await this.connect();
    await this.ensureSetupStateTable();
  }

  async onModuleDestroy() {
    await this.disconnect();
  }

  private async connect() {
    try {
      const poolConfig: PoolConfig = {
        host: this.configService.get<string>("POSTGRES_HOST", "localhost"),
        port: this.configService.get<number>("POSTGRES_PORT", 5432),
        database: this.configService.get<string>("POSTGRES_DB", "postgres"),
        user: this.configService.get<string>("POSTGRES_USER", "postgres"),
        password: this.configService.get<string>(
          "POSTGRES_PASSWORD",
          "password",
        ),

        // Performance tuning
        max: this.configService.get<number>("POSTGRES_POOL_SIZE", 20),
        min: 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,

        // Application name for monitoring
        application_name: "prism-service-facts",
      };

      this.pool = new Pool(poolConfig);

      // Test the connection
      const client = await this.pool.connect();
      await client.query("SELECT NOW()");
      client.release();

      this.isConnected = true;
      this.logger.log("PostgreSQL connection established");

      // Setup error handlers
      this.pool.on("error", (err) => {
        this.logger.error("Unexpected PostgreSQL pool error", err);
        this.isConnected = false;
      });
    } catch (error) {
      this.logger.error("Failed to connect to PostgreSQL", error);
      throw error;
    }
  }

  /**
   * The setup record's table (#1382), also in db/init.sql. Created here on
   * every boot so a database made before the record needs no migration. A
   * failure is logged: inspectSetup then fails too, which callers read as a
   * check that couldn't run, never as empty or complete.
   */
  private async ensureSetupStateTable() {
    try {
      await this.query(`
        CREATE TABLE IF NOT EXISTS setup_state (
          id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          completed_at TIMESTAMPTZ
        )
      `);
    } catch (error) {
      this.logger.error("Failed to create the setup_state table", error);
    }
  }

  private async disconnect() {
    if (this.pool) {
      await this.pool.end();
      this.isConnected = false;
      this.logger.log("PostgreSQL connection closed");
    }
  }

  /**
   * Get a client from the pool for transaction support
   */
  async getClient(): Promise<PoolClient> {
    if (!this.isConnected) {
      throw new Error("PostgreSQL is not connected");
    }
    return this.pool.connect();
  }

  /**
   * Execute a query using the pool
   */
  async query<T = any>(text: string, params?: any[]): Promise<QueryResult<T>> {
    if (!this.isConnected) {
      throw new Error("PostgreSQL is not connected");
    }
    return this.pool.query<T>(text, params);
  }

  /**
   * Health check for PostgreSQL connection
   */
  async healthCheck(): Promise<boolean> {
    try {
      const result = await this.query("SELECT 1 as health");
      return result.rows[0]?.health === 1;
    } catch (error) {
      this.logger.error("Health check failed", error);
      return false;
    }
  }

  /**
   * Whether the graph is empty (no facts, no entities and no history). The
   * tables come from db/init.sql, not from Prism (#1383): a database without
   * them is a failed check that names them, never an empty one, or setup would
   * start and fail on every row. fact_history (#1453, migration 039) counts
   * like facts: a database holding only history isn't empty, and one without
   * the table is an error like one without facts. Throws when it can't check
   * (#1374).
   */
  async isDatabaseEmpty(): Promise<boolean> {
    try {
      const tables = await this.query(`
        SELECT ARRAY(
          SELECT name FROM unnest(ARRAY['facts', 'entities', 'fact_history']) AS name
          WHERE to_regclass('public.' || name) IS NULL
        ) AS missing
      `);
      const missing: string[] = tables.rows[0]?.missing ?? [];
      if (missing.length > 0) {
        throw new Error(missingTablesMessage(missing));
      }

      const factCount = await this.query("SELECT COUNT(*) FROM facts LIMIT 1");
      const entityCount = await this.query(
        "SELECT COUNT(*) FROM entities LIMIT 1",
      );

      if (
        factCount.rows[0].count !== "0" ||
        entityCount.rows[0].count !== "0"
      ) {
        return false;
      }
      const historyCount = await this.query(
        "SELECT COUNT(*) FROM fact_history LIMIT 1",
      );
      return historyCount.rows[0].count === "0";
    } catch (error) {
      // Callers must not read a failed check as an empty database (#1374).
      this.logger.error("Error checking if database is empty", error);
      throw error;
    }
  }

  /**
   * How far setup got (#1382). A started setup that never finished is
   * `unfinished` whatever the tables hold. Otherwise an empty database is
   * `empty`, and data is `complete`: a database set up before the record
   * existed has data and no record. Throws when it can't check (#1374), so a
   * failure is never read as empty or complete.
   */
  async inspectSetup(): Promise<SetupProgress> {
    const record = await this.query(
      "SELECT completed_at FROM setup_state LIMIT 1",
    );
    if (record.rows.length > 0 && record.rows[0].completed_at == null) {
      return "unfinished";
    }
    return (await this.isDatabaseEmpty()) ? "empty" : "complete";
  }

  /** Records that a setup started (#1382): it is unfinished until complete. */
  async markSetupStarted(): Promise<void> {
    await this.query(
      `INSERT INTO setup_state (id, started_at, completed_at)
       VALUES (TRUE, NOW(), NULL)
       ON CONFLICT (id) DO UPDATE SET started_at = NOW(), completed_at = NULL`,
    );
  }

  /** Records that the started setup finished (#1382). */
  async markSetupComplete(): Promise<void> {
    await this.query("UPDATE setup_state SET completed_at = NOW()");
  }

  /**
   * Clear all data from facts, fact_history (#1453) and entities, and what was made from
   * them (#1382): the entity embeddings (#963), which have no foreign key to
   * facts, and the setup record. Each of those tables is emptied only if it
   * exists: entity_embeddings comes from a migration applied by hand.
   */
  async clearDatabase(): Promise<void> {
    const client = await this.getClient();
    try {
      await client.query("BEGIN");
      await client.query("TRUNCATE TABLE facts CASCADE");
      await client.query("TRUNCATE TABLE fact_history");
      await client.query("TRUNCATE TABLE entities CASCADE");
      const derived = await client.query(
        `SELECT to_regclass('public.entity_embeddings') IS NOT NULL AS embeddings,
                to_regclass('public.setup_state') IS NOT NULL AS setup_state`,
      );
      if (derived.rows?.[0]?.embeddings) {
        await client.query("TRUNCATE TABLE entity_embeddings");
      }
      if (derived.rows?.[0]?.setup_state) {
        await client.query("DELETE FROM setup_state");
      }
      await client.query("COMMIT");
      this.logger.log("Database cleared successfully");
    } catch (error) {
      await client.query("ROLLBACK");
      this.logger.error("Failed to clear database", error);
      throw error;
    } finally {
      client.release();
    }
  }
}
