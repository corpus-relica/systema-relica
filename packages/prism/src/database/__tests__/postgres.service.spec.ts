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
    it("should connect to PostgreSQL and initialize schema on module initialization", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });
      mockPool.query.mockResolvedValue({ rows: [{ tables_exist: false }] });

      await service.onModuleInit();

      expect(mockPool.connect).toHaveBeenCalled();
      expect(mockClient.query).toHaveBeenCalledWith("SELECT NOW()");
      expect(mockClient.release).toHaveBeenCalled();
      // Schema initialization check
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining("SELECT EXISTS"),
        undefined,
      );
    });

    it("should skip schema initialization if tables exist", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });
      mockPool.query.mockResolvedValue({ rows: [{ tables_exist: true }] });

      await service.onModuleInit();

      expect(mockPool.connect).toHaveBeenCalled();
      // Should check for tables but not create them
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining("SELECT EXISTS"),
        undefined,
      );
      expect(mockPool.query).not.toHaveBeenCalledWith(
        expect.stringContaining("CREATE TABLE"),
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
    it("should return true when tables do not exist", async () => {
      mockPool.query.mockResolvedValue({ rows: [{ tables_exist: false }] });
      (service as any).isConnected = true;

      const result = await service.isDatabaseEmpty();

      expect(result).toBe(true);
    });

    it("should return true when tables exist but are empty", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ tables_exist: true }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] })
        .mockResolvedValueOnce({ rows: [{ count: "0" }] });
      (service as any).isConnected = true;

      const result = await service.isDatabaseEmpty();

      expect(result).toBe(true);
    });

    it("should return false when tables contain data", async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ tables_exist: true }] })
        .mockResolvedValueOnce({ rows: [{ count: "10" }] })
        .mockResolvedValueOnce({ rows: [{ count: "5" }] });
      (service as any).isConnected = true;

      const result = await service.isDatabaseEmpty();

      expect(result).toBe(false);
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

  describe("clearDatabase", () => {
    it("should clear facts and entities tables", async () => {
      mockPool.connect.mockResolvedValue(mockClient);
      mockClient.query.mockResolvedValue({});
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

  describe("getEntityCount", () => {
    it("should return entity count", async () => {
      mockPool.query.mockResolvedValue({ rows: [{ count: "42" }] });
      (service as any).isConnected = true;

      const result = await service.getEntityCount();

      expect(result).toBe(42);
      expect(mockPool.query).toHaveBeenCalledWith(
        "SELECT COUNT(*) FROM entities",
        undefined,
      );
    });

    it("should return 0 on error", async () => {
      mockPool.query.mockRejectedValue(new Error("Query failed"));
      (service as any).isConnected = true;

      const result = await service.getEntityCount();

      expect(result).toBe(0);
    });
  });

  describe("getFactCount", () => {
    it("should return fact count", async () => {
      mockPool.query.mockResolvedValue({ rows: [{ count: "100" }] });
      (service as any).isConnected = true;

      const result = await service.getFactCount();

      expect(result).toBe(100);
      expect(mockPool.query).toHaveBeenCalledWith(
        "SELECT COUNT(*) FROM facts",
        undefined,
      );
    });

    it("should return 0 on error", async () => {
      mockPool.query.mockRejectedValue(new Error("Query failed"));
      (service as any).isConnected = true;

      const result = await service.getFactCount();

      expect(result).toBe(0);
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

  describe("isHealthy", () => {
    it("should return connection status", () => {
      (service as any).isConnected = true;
      expect(service.isHealthy()).toBe(true);

      (service as any).isConnected = false;
      expect(service.isHealthy()).toBe(false);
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
