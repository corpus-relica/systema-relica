import { Test, TestingModule } from "@nestjs/testing";
import { SetupService } from "../../setup/setup.service";
import { PostgresService } from "../../database/postgres.service";

import { CacheService } from "../../cache/cache.service";
import { ConfigService } from "@nestjs/config";

describe("System Reset Integration Tests", () => {
  let setupService: SetupService;
  let postgresService: any;
  let cacheService: CacheService;
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        SetupService,
        {
          provide: PostgresService,
          useValue: {
            executeQuery: jest.fn(),
            clearDatabase: jest.fn(),
          },
        },
        {
          provide: CacheService,
          useValue: {
            clearCache: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(),
          },
        },
      ],
    }).compile();

    setupService = module.get<SetupService>(SetupService);
    postgresService = module.get<PostgresService>(PostgresService);
    cacheService = module.get<CacheService>(CacheService);

    jest.clearAllMocks();
  });

  afterEach(async () => {
    await module.close();
  });

  describe("Complete System Reset", () => {
    it("should reset all system components successfully", async () => {
      // Mock successful operations
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(true);
      expect(result.message).toBe("✅ System reset completed successfully");
      expect(result.errors).toBeUndefined();

      // Verify all services were called
      expect(postgresService.executeQuery).toHaveBeenCalledWith(
        expect.stringContaining("DETACH DELETE"),
      );
      expect(cacheService.clearCache).toHaveBeenCalled();

      // Verify logging
      expect(consoleSpy).toHaveBeenCalledWith(
        "🚨 Starting complete system reset...",
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        "Clearing PostgreSQL database...",
      );
      expect(consoleSpy).toHaveBeenCalledWith("Clearing Redis cache...");
      expect(consoleSpy).toHaveBeenCalledWith(
        "✅ System reset completed successfully",
      );

      consoleSpy.mockRestore();
    });

    it("should handle PostgreSQL reset failures", async () => {
      // Mock PostgreSQL failure
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: false,
        error: "Database connection failed",
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(false);
      expect(result.message).toBe("⚠️ System reset completed with 1 error(s)");
      expect(result.errors).toEqual(["PostgreSQL: Database connection failed"]);

      // Should still attempt cache clearing
      expect(cacheService.clearCache).toHaveBeenCalled();

      expect(consoleErrorSpy).toHaveBeenCalledWith("Reset errors:", [
        "PostgreSQL: Database connection failed",
      ]);

      consoleSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it("should handle Redis reset failures", async () => {
      // Mock Redis failure
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: false,
        error: "Redis connection timeout",
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(false);
      expect(result.message).toBe("⚠️ System reset completed with 1 error(s)");
      expect(result.errors).toEqual(["Redis: Redis connection timeout"]);

      expect(consoleErrorSpy).toHaveBeenCalledWith("Reset errors", [
        "Redis: Redis connection timeout",
      ]);

      consoleSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it("should handle multiple service failures", async () => {
      // Mock both services failing
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: false,
        error: "PostgreSQL error",
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: false,
        error: "Redis error",
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(false);
      expect(result.message).toBe("⚠️ System reset completed with 2 error(s)");
      expect(result.errors).toEqual([
        "PostgreSQL: PostgreSQL error",
        "Redis: Redis error",
      ]);

      expect(consoleErrorSpy).toHaveBeenCalledWith("Reset errors:", [
        "PostgreSQL: PostgreSQL error",
        "Redis: Redis error",
      ]);

      consoleSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it("should handle service exceptions during reset", async () => {
      // Mock PostgreSQL throwing an exception
      (postgresService.executeQuery as jest.Mock).mockRejectedValue(
        new Error("Unexpected PostgreSQL error"),
      );
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(false);
      expect(result.message).toBe(
        "System reset failed: Unexpected PostgreSQL error",
      );
      expect(result.errors).toEqual(["Unexpected PostgreSQL error"]);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "❌ System reset failed:",
        expect.any(Error),
      );

      consoleSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });
  });

  describe("Reset Operation Sequence", () => {
    it("should execute reset operations in correct order", async () => {
      const operationOrder: string[] = [];

      (postgresService.executeQuery as jest.Mock).mockImplementation(
        async () => {
          operationOrder.push("postgres");
          return { success: true, results: [] };
        },
      );

      (cacheService.clearCache as jest.Mock).mockImplementation(async () => {
        operationOrder.push("redis");
        return { success: true };
      });

      await setupService.resetSystem();

      expect(operationOrder).toEqual(["postgres", "redis"]);
    });

    it("should continue with remaining operations even if one fails", async () => {
      const operationOrder: string[] = [];

      (postgresService.executeQuery as jest.Mock).mockImplementation(
        async () => {
          operationOrder.push("postgres");
          return { success: false, error: "PostgreSQL failed" };
        },
      );

      (cacheService.clearCache as jest.Mock).mockImplementation(async () => {
        operationOrder.push("redis");
        return { success: true };
      });

      await setupService.resetSystem();

      expect(operationOrder).toEqual(["postgres", "redis"]);
    });
  });

  describe("PostgreSQL Database Clearing", () => {
    it("should execute correct PostgreSQL query for database clearing", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      await setupService.resetSystem();

      expect(postgresService.executeQuery).toHaveBeenCalledWith(
        "MATCH (n) DETACH DELETE n",
      );
    });

    it("should handle PostgreSQL query response correctly", async () => {
      const mockResults = [{ deleted_nodes: 100, deleted_relationships: 50 }];

      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: mockResults,
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const result = await setupService.resetSystem();

      expect(result.success).toBe(true);
      expect(postgresService.executeQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe("Redis Cache Clearing", () => {
    it("should call cache service clear method", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      await setupService.resetSystem();

      expect(cacheService.clearCache).toHaveBeenCalledTimes(1);
      expect(cacheService.clearCache).toHaveBeenCalledWith();
    });

    it("should handle cache service response correctly", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
        details: "All cache keys cleared",
      });

      const result = await setupService.resetSystem();

      expect(result.success).toBe(true);
    });
  });

  describe("PostgreSQL Reset Warning", () => {
    it("should log warning about PostgreSQL reset not implemented", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();

      await setupService.resetSystem();

      expect(consoleSpy).toHaveBeenCalledWith(
        "⚠️ PostgreSQL reset not implemented (requires Clarity/Aperture integration)",
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Reset Result Format", () => {
    it("should return success result with correct format", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const result = await setupService.resetSystem();

      expect(result).toEqual({
        success: true,
        message: "✅ System reset completed successfully",
        errors: undefined,
      });
    });

    it("should return failure result with errors array", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: false,
        error: "PostgreSQL error",
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: false,
        error: "Redis error",
      });

      const result = await setupService.resetSystem();

      expect(result).toEqual({
        success: false,
        message: "⚠️ System reset completed with 2 error(s)",
        errors: ["PostgreSQL: PostgreSQL error", "Redis: Redis error"],
      });
    });

    it("should return exception result with error message", async () => {
      (postgresService.executeQuery as jest.Mock).mockRejectedValue(
        new Error("Catastrophic failure"),
      );

      const result = await setupService.resetSystem();

      expect(result).toEqual({
        success: false,
        message: "System reset failed: Catastrophic failure",
        errors: ["Catastrophic failure"],
      });
    });
  });

  describe("Logging and Monitoring", () => {
    it("should log all reset steps with appropriate messages", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: true,
        results: [],
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();

      await setupService.resetSystem();

      const logCalls = consoleSpy.mock.calls.map((call) => call[0]);
      expect(logCalls).toContain("🚨 Starting complete system reset...");
      expect(logCalls).toContain("Clearing PostgreSQL database...");
      expect(logCalls).toContain("Clearing Redis cache...");
      expect(logCalls).toContain(
        "⚠️ PostgreSQL reset not implemented (requires Clarity/Aperture integration)",
      );
      expect(logCalls).toContain("✅ System reset completed successfully");

      consoleSpy.mockRestore();
    });

    it("should log errors appropriately when services fail", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue({
        success: false,
        error: "Database locked",
      });
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      await setupService.resetSystem();

      expect(consoleErrorSpy).toHaveBeenCalledWith("Reset errors:", [
        "PostgreSQL: Database locked",
      ]);

      consoleSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });
  });

  describe("Edge Cases and Error Handling", () => {
    it("should handle service methods returning undefined", async () => {
      (postgresService.executeQuery as jest.Mock).mockResolvedValue(undefined);
      (cacheService.clearCache as jest.Mock).mockResolvedValue(undefined);

      const result = await setupService.resetSystem();

      // Should handle gracefully, treating undefined as failure
      expect(result.success).toBe(false);
    });

    it("should handle services throwing non-Error objects", async () => {
      (postgresService.executeQuery as jest.Mock).mockRejectedValue(
        "String error",
      );

      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await setupService.resetSystem();

      expect(result.success).toBe(false);
      expect(result.message).toContain("System reset failed");

      consoleErrorSpy.mockRestore();
    });

    it("should handle concurrent reset attempts gracefully", async () => {
      // This would be more relevant if there was locking, but we can test basic concurrency
      (postgresService.executeQuery as jest.Mock).mockImplementation(
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return { success: true, results: [] };
        },
      );
      (cacheService.clearCache as jest.Mock).mockResolvedValue({
        success: true,
      });

      const resetPromises = [
        setupService.resetSystem(),
        setupService.resetSystem(),
      ];

      const results = await Promise.all(resetPromises);

      expect(results).toHaveLength(2);
      expect(results.every((r) => r.success)).toBe(true);
    });
  });
});
