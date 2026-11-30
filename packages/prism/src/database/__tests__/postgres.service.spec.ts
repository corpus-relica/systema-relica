import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { PostgresService } from "../postgres.service";
import { Pool } from "pg";

// Mock pg module
jest.mock("pg", () => {
  const mPool = {
    connect: jest.fn(),
    query: jest.fn(),
    end: jest.fn(),
    on: jest.fn(),
  };
  const mClient = {
    query: jest.fn(),
    release: jest.fn(),
  };
  return { Pool: jest.fn(() => mPool), Client: jest.fn(() => mClient) };
});

describe("PostgresService", () => {
  let service: PostgresService;
  let mockPool: any;
  let mockClient: any;

  beforeEach(async () => {
    // Reset the mocks before each test
    jest.clearAllMocks();

    // Create mock instances that will be returned by Pool constructor
    mockClient = {
      query: jest.fn(),
      release: jest.fn(),
    };

    mockPool = {
      connect: jest.fn().mockResolvedValue(mockClient),
      query: jest.fn(),
      end: jest.fn(),
      on: jest.fn(),
    };

    // Update the Pool mock to return our mockPool
    (Pool as unknown as jest.Mock).mockImplementation(() => mockPool);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PostgresService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: any) => {
              const config: any = {
                POSTGRES_HOST: "test-host",
                POSTGRES_PORT: 5432,
                POSTGRES_DB: "test-db",
                POSTGRES_USER: "test-user",
                POSTGRES_PASSWORD: "test-pass",
                POSTGRES_POOL_SIZE: 10,
              };
              return config[key] || defaultValue;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<PostgresService>(PostgresService);
    // connect() assigns the pool; tests that skip it and set isConnected
    // need it too, or every query runs on undefined (#1374).
    (service as any).pool = mockPool;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("onModuleInit", () => {
    it("should connect to PostgreSQL on module initialization", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });
      mockPool.query.mockResolvedValue({ rows: [] });

      await service.onModuleInit();

      expect(mockPool.connect).toHaveBeenCalled();
      expect(mockClient.query).toHaveBeenCalledWith("SELECT NOW()");
      expect(mockClient.release).toHaveBeenCalled();
    });

    it("never creates the graph's tables: db/init.sql does (#1383)", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });
      mockPool.query.mockResolvedValue({ rows: [] });

      await service.onModuleInit();

      const statements = mockPool.query.mock.calls.map(([sql]) => sql);
      expect(statements.join("\n")).not.toMatch(
        /CREATE (TABLE|INDEX)[^;]*\b(facts|entities)\b/,
      );
    });

    it("creates the setup record's table on every boot (#1382)", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });
      mockPool.query.mockResolvedValue({ rows: [] });

      await service.onModuleInit();

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining("CREATE TABLE IF NOT EXISTS setup_state"),
        undefined,
      );
    });

    it("should handle connection errors", async () => {
      const error = new Error("Connection failed");
      mockPool.connect.mockRejectedValue(error);

      await expect(service.onModuleInit()).rejects.toThrow("Connection failed");
    });
  });

  describe("healthCheck", () => {
    it("should return true when database is healthy", async () => {
      mockPool.query.mockResolvedValue({ rows: [{ health: 1 }] });
      (service as any).isConnected = true;

      const result = await service.healthCheck();

      expect(result).toBe(true);
      expect(mockPool.query).toHaveBeenCalledWith(
        "SELECT 1 as health",
        undefined,
      );
    });

    it("should return false when query fails", async () => {
      mockPool.query.mockRejectedValue(new Error("Query failed"));
      (service as any).isConnected = true;

      const result = await service.healthCheck();

      expect(result).toBe(false);
    });

    it("should return false when not connected", async () => {
      (service as any).isConnected = false;

      const result = await service.healthCheck();

      expect(result).toBe(false);
    });
  });

  describe("isDatabaseEmpty", () => {
    it("throws, naming the missing tables, rather than answering empty (#1383)", async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ missing: ["facts", "entities"] }],
      });
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).rejects.toThrow(
        "The facts and entities tables are missing: apply db/init.sql first",
      );
    });

    it("names the one table that is missing (#1383)", async () => {
      mockPool.query.mockResolvedValue({ rows: [{ missing: ["facts"] }] });
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).rejects.toThrow(
        "The facts table is missing: apply db/init.sql first",
      );
    });

    it("should return true when tables exist but are empty", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] }); // fact_history (#1453)
      (service as any).isConnected = true;

      const result = await service.isDatabaseEmpty();

      expect(result).toBe(true);
    });

    it("should return false when tables contain data", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "10" }] })
        .mockResolvedValueOnce({ rows: [{ count: "5" }] });
      (service as any).isConnected = true;

      const result = await service.isDatabaseEmpty();

      expect(result).toBe(false);
    });

    it("counts fact_history with facts and entities (#1453)", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] });
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).resolves.toBe(true);
      const sql = mockPool.query.mock.calls.map(([q]) => String(q));
      expect(sql[0]).toContain("'facts', 'entities', 'fact_history'");
      expect(sql).toContain("SELECT COUNT(*) FROM fact_history LIMIT 1");
    });

    it("answers not empty for a database that holds only history (#1453)", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "3" }] });
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).resolves.toBe(false);
    });

    it("throws, naming fact_history, when only that table is missing (#1453)", async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ missing: ["fact_history"] }],
      });
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).rejects.toThrow(
        "The fact_history table is missing: apply db/init.sql first",
      );
    });

    it("throws when a query fails, rather than answering empty (#1374)", async () => {
      mockPool.query.mockRejectedValue(new Error("connection reset"));
      (service as any).isConnected = true;

      await expect(service.isDatabaseEmpty()).rejects.toThrow(
        "connection reset",
      );
    });

    it("throws when not connected (#1374)", async () => {
      (service as any).isConnected = false;

      await expect(service.isDatabaseEmpty()).rejects.toThrow(
        "PostgreSQL is not connected",
      );
    });
  });

  describe("setup record (#1382)", () => {
    beforeEach(() => {
      (service as any).isConnected = true;
    });

    it("answers unfinished for a started setup, whatever the tables hold", async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [{ completed_at: null }],
      });

      await expect(service.inspectSetup()).resolves.toBe("unfinished");
      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    it("answers empty with no record and an empty database", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] }); // fact_history (#1453)

      await expect(service.inspectSetup()).resolves.toBe("empty");
    });

    it("answers complete for data with no record (set up before the record existed)", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "10" }] })
        .mockResolvedValueOnce({ rows: [{ count: "5" }] });

      await expect(service.inspectSetup()).resolves.toBe("complete");
    });

    it("answers complete for a database that holds only history (#1453)", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "7" }] });

      await expect(service.inspectSetup()).resolves.toBe("complete");
    });

    it("answers complete for data with a finished record", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ completed_at: new Date() }] })
        .mockResolvedValueOnce({ rows: [{ missing: [] }] })
        .mockResolvedValueOnce({ rows: [{ count: "10" }] })
        .mockResolvedValueOnce({ rows: [{ count: "5" }] });

      await expect(service.inspectSetup()).resolves.toBe("complete");
    });

    it("throws when the record can't be read, rather than guessing", async () => {
      mockPool.query.mockRejectedValueOnce(
        new Error('relation "setup_state" does not exist'),
      );

      await expect(service.inspectSetup()).rejects.toThrow("setup_state");
    });

    it("throws when the emptiness check fails (#1374)", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockRejectedValueOnce(new Error("connection reset"));

      await expect(service.inspectSetup()).rejects.toThrow("connection reset");
    });

    it("marks a setup started, unfinishing any earlier record", async () => {
      mockPool.query.mockResolvedValueOnce({});

      await service.markSetupStarted();

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringMatching(
          /INSERT INTO setup_state[\s\S]*ON CONFLICT \(id\) DO UPDATE SET started_at = NOW\(\), completed_at = NULL/,
        ),
        undefined,
      );
    });

    it("marks the started setup complete", async () => {
      mockPool.query.mockResolvedValueOnce({});

      await service.markSetupComplete();

      expect(mockPool.query).toHaveBeenCalledWith(
        "UPDATE setup_state SET completed_at = NOW()",
        undefined,
      );
    });
  });

  describe("clearDatabase", () => {
    /** Answers the which-tables-exist question; everything else succeeds. */
    function tablesPresent(embeddings: boolean, setupState: boolean) {
      mockClient.query.mockImplementation(async (sql: string) =>
        sql.includes("to_regclass")
          ? { rows: [{ embeddings, setup_state: setupState }] }
          : {},
      );
    }

    it("should clear facts and entities tables", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      tablesPresent(false, false);
      (service as any).isConnected = true;

      await service.clearDatabase();

      expect(mockClient.query).toHaveBeenCalledWith("BEGIN");
      expect(mockClient.query).toHaveBeenCalledWith(
        "TRUNCATE TABLE facts CASCADE",
      );
      expect(mockClient.query).toHaveBeenCalledWith(
        "TRUNCATE TABLE entities CASCADE",
      );
      expect(mockClient.query).toHaveBeenCalledWith("COMMIT");
      expect(mockClient.release).toHaveBeenCalled();
    });

    it("empties fact_history with facts (#1453)", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      tablesPresent(false, false);
      (service as any).isConnected = true;

      await service.clearDatabase();

      const calls = mockClient.query.mock.calls.map(([sql]) => sql);
      expect(calls).toContain("TRUNCATE TABLE fact_history");
      expect(calls.indexOf("TRUNCATE TABLE fact_history")).toBeGreaterThan(
        calls.indexOf("BEGIN"),
      );
      expect(calls.indexOf("TRUNCATE TABLE fact_history")).toBeLessThan(
        calls.indexOf("COMMIT"),
      );
    });

    it("also empties the embeddings and the setup record (#1382)", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      tablesPresent(true, true);
      (service as any).isConnected = true;

      await service.clearDatabase();

      expect(mockClient.query).toHaveBeenCalledWith(
        "TRUNCATE TABLE entity_embeddings",
      );
      expect(mockClient.query).toHaveBeenCalledWith("DELETE FROM setup_state");
      const calls = mockClient.query.mock.calls.map(([sql]) => sql);
      expect(calls.indexOf("DELETE FROM setup_state")).toBeLessThan(
        calls.indexOf("COMMIT"),
      );
    });

    it("leaves out a table that doesn't exist (migration 008 is applied by hand)", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      tablesPresent(false, true);
      (service as any).isConnected = true;

      await service.clearDatabase();

      expect(mockClient.query).not.toHaveBeenCalledWith(
        "TRUNCATE TABLE entity_embeddings",
      );
      expect(mockClient.query).toHaveBeenCalledWith("DELETE FROM setup_state");
    });

    it("should rollback on error", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      mockClient.query
        .mockResolvedValueOnce({}) // BEGIN
        .mockRejectedValueOnce(new Error("Truncate failed")); // TRUNCATE fails
      (service as any).isConnected = true;

      await expect(service.clearDatabase()).rejects.toThrow("Truncate failed");

      expect(mockClient.query).toHaveBeenCalledWith("ROLLBACK");
      expect(mockClient.release).toHaveBeenCalled();
    });
  });

  describe("query", () => {
    it("should execute query with parameters", async () => {
      const expectedResult = { rows: [{ id: 1 }] };
      mockPool.query.mockResolvedValue(expectedResult);
      (service as any).isConnected = true;

      const result = await service.query("SELECT * FROM test WHERE id = $1", [
        1,
      ]);

      expect(result).toBe(expectedResult);
      expect(mockPool.query).toHaveBeenCalledWith(
        "SELECT * FROM test WHERE id = $1",
        [1],
      );
    });

    it("should throw error when not connected", async () => {
      (service as any).isConnected = false;

      await expect(service.query("SELECT 1")).rejects.toThrow(
        "PostgreSQL is not connected",
      );
    });
  });

  describe("getClient", () => {
    it("should return a client from the pool", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      (service as any).isConnected = true;

      const client = await service.getClient();

      expect(client).toBe(mockClient);
      expect(mockPool.connect).toHaveBeenCalled();
    });

    it("should throw error when not connected", async () => {
      (service as any).isConnected = false;

      await expect(service.getClient()).rejects.toThrow(
        "PostgreSQL is not connected",
      );
    });
  });

  describe("onModuleDestroy", () => {
    it("should close the pool on module destroy", async () => {
      (service as any).isConnected = true;

      await service.onModuleDestroy();

      expect(mockPool.end).toHaveBeenCalled();
      expect((service as any).isConnected).toBe(false);
    });
  });
});
