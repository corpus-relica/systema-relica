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

@Injectable()
export class PostgresService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PostgresService.name);
  private pool: Pool;
  private isConnected = false;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    await this.connect();
    await this.initializeSchema();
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
   * Initialize database schema - create tables if they don't exist
   */
  private async initializeSchema() {
    try {
      // Check if tables already exist
      const tablesExist = await this.query(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables 
          WHERE table_schema = 'public' 
          AND table_name IN ('facts', 'entities')
        ) as tables_exist
      `);

      if (tablesExist.rows[0]?.tables_exist) {
        this.logger.log("Database schema already exists");
        return;
      }

      this.logger.log("Initializing database schema...");

      // Create entities table
      await this.query(`
        CREATE TABLE IF NOT EXISTS entities (
          uid BIGINT PRIMARY KEY,
          name VARCHAR(500) NOT NULL,
          type_uid BIGINT,
          type_name VARCHAR(500),
          definition TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Create facts table with full schema
      await this.query(`
        CREATE TABLE IF NOT EXISTS facts (
          fact_uid BIGINT PRIMARY KEY,
          sequence INTEGER,
          language_uid BIGINT,
          language VARCHAR(100),
          lh_context_uid BIGINT,
          lh_context_name VARCHAR(500),
          lh_object_uid BIGINT NOT NULL,
          lh_cardinalities VARCHAR(50),
          lh_object_name VARCHAR(500),
          lh_role_uid BIGINT,
          lh_role_name VARCHAR(500),
          rel_type_uid BIGINT NOT NULL,
          rel_type_name VARCHAR(500),
          rh_object_uid BIGINT NOT NULL,
          rh_cardinalities VARCHAR(50),
          rh_object_name VARCHAR(500),
          rh_role_uid BIGINT,
          rh_role_name VARCHAR(500),
          partial_definition TEXT,
          full_definition TEXT,
          uom_uid BIGINT,
          uom_name VARCHAR(100),
          remarks TEXT,
          approval_status VARCHAR(50),
          successor_uid BIGINT,
          effective_from VARCHAR(100),
          latest_update VARCHAR(100),
          author VARCHAR(255),
          reference VARCHAR(500),
          collection_uid BIGINT,
          collection_name VARCHAR(500),
          validity_context_uid BIGINT,
          validity_context_name VARCHAR(500),
          intention VARCHAR(500),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Create indexes for performance
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_lh_uid ON facts(lh_object_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_rh_uid ON facts(rh_object_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_rel_type ON facts(rel_type_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_collection ON facts(collection_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_language ON facts(language_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_approval ON facts(approval_status)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_composite_lh_rel_rh ON facts(lh_object_uid, rel_type_uid, rh_object_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_facts_composite_collection_rel ON facts(collection_uid, rel_type_uid)",
      );
      await this.query(
        "CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(type_uid)",
      );

      this.logger.log("Database schema initialized successfully");
    } catch (error) {
      this.logger.error("Failed to initialize database schema", error);
      // Don't throw - allow service to start even if schema exists
      // This handles race conditions in multi-instance deployments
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
   * Check if the database is empty (no facts or entities)
   */
  async isDatabaseEmpty(): Promise<boolean> {
    try {
      // Check if tables exist first
      const tablesExist = await this.query(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables 
          WHERE table_schema = 'public' 
          AND table_name IN ('facts', 'entities')
        ) as tables_exist
      `);

      if (!tablesExist.rows[0]?.tables_exist) {
        return true; // Tables don't exist, so database is empty
      }

      // Check if tables have any data
      const factCount = await this.query("SELECT COUNT(*) FROM facts LIMIT 1");
      const entityCount = await this.query(
        "SELECT COUNT(*) FROM entities LIMIT 1",
      );

      return (
        factCount.rows[0].count === "0" && entityCount.rows[0].count === "0"
      );
    } catch (error) {
      // Missing tables answered "empty" above; anything else means the check
      // couldn't run, which callers must not read as an empty database (#1374).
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
   * Clear all data from facts and entities tables, and what was made from
   * them (#1382): the entity embeddings (#963), which have no foreign key to
   * facts, and the setup record. Each of those tables is emptied only if it
   * exists: entity_embeddings comes from a migration applied by hand.
   */
  async clearDatabase(): Promise<void> {
    const client = await this.getClient();
    try {
      await client.query("BEGIN");
      await client.query("TRUNCATE TABLE facts CASCADE");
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

  /**
   * Get entity count
   */
  async getEntityCount(): Promise<number> {
    try {
      const result = await this.query("SELECT COUNT(*) FROM entities");
      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      this.logger.error("Error getting entity count", error);
      return 0;
    }
  }

  /**
   * Get fact count
   */
  async getFactCount(): Promise<number> {
    try {
      const result = await this.query("SELECT COUNT(*) FROM facts");
      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      this.logger.error("Error getting fact count", error);
      return 0;
    }
  }

  /**
   * Execute raw SQL for complex operations or migrations
   */
  async executeSql(sql: string): Promise<void> {
    const client = await this.getClient();
    try {
      await client.query(sql);
    } catch (error) {
      this.logger.error("Error executing SQL", error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get the connection pool for advanced operations
   */
  getPool(): Pool {
    if (!this.pool) {
      throw new Error("PostgreSQL pool not initialized");
    }
    return this.pool;
  }

  /**
   * Check connection status
   */
  isHealthy(): boolean {
    return this.isConnected;
  }
}
