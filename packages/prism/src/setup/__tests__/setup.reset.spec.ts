import { randomUUID } from "crypto";
import { ResetSystemResponseSchema } from "@relica/websocket-contracts";
import { SetupService } from "../setup.service";
import { PrismWebSocketGateway } from "../../websocket/websocket.gateway";

/**
 * A reset runs every step even when one fails, and answers which steps
 * failed (#1383): the gateway used to drop `errors`. Built directly with
 * stubs, as setup.admin-last.spec does.
 */
describe("SetupService: reset answers which steps failed (#1383)", () => {
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    spies.push(
      jest.spyOn(console, "log").mockImplementation(() => undefined),
      jest.spyOn(console, "warn").mockImplementation(() => undefined),
      jest.spyOn(console, "error").mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  function newService() {
    const postgres = {
      clearDatabase: jest.fn().mockResolvedValue(undefined),
    };
    const cache = {
      clearCache: jest.fn().mockResolvedValue({ success: true }),
    };
    const users = { clearAllUsers: jest.fn().mockResolvedValue(undefined) };
    const aperture = {
      clearAllEnvironments: jest.fn().mockResolvedValue(undefined),
    };
    const service = new SetupService(
      postgres as any,
      {} as any,
      cache as any,
      users as any,
      aperture as any,
      {} as any,
      {} as any,
    );
    return { service, postgres, cache, users, aperture };
  }

  it("answers success with no errors when every step works", async () => {
    const { service, postgres, cache, users, aperture } = newService();

    const result = await service.resetSystem();

    expect(result).toEqual({
      success: true,
      message: "✅ System reset completed successfully",
      errors: undefined,
    });
    expect(postgres.clearDatabase).toHaveBeenCalled();
    expect(cache.clearCache).toHaveBeenCalled();
    expect(aperture.clearAllEnvironments).toHaveBeenCalled();
    expect(users.clearAllUsers).toHaveBeenCalled();
  });

  it("runs the other steps after one fails, and names the failed one", async () => {
    const { service, users, aperture } = newService();
    aperture.clearAllEnvironments.mockRejectedValueOnce(
      new Error("Aperture is not connected"),
    );

    const result = await service.resetSystem();

    expect(result.success).toBe(false);
    expect(result.errors).toEqual(["Environments: Aperture is not connected"]);
    expect(users.clearAllUsers).toHaveBeenCalled();
  });

  it("names every failed step", async () => {
    const { service, postgres, cache } = newService();
    postgres.clearDatabase.mockRejectedValueOnce(new Error("connection lost"));
    cache.clearCache.mockResolvedValueOnce({
      success: false,
      error: "Redis is down",
    });

    const result = await service.resetSystem();

    expect(result.success).toBe(false);
    expect(result.message).toBe("⚠️ System reset completed with 2 error(s)");
    expect(result.errors).toEqual([
      "PostgreSQL: connection lost",
      "Redis: Redis is down",
    ]);
  });

  it("answers a failure, not a throw, when the reset itself breaks", async () => {
    const { service } = newService();
    jest
      .spyOn(service as any, "emptySystem")
      .mockRejectedValueOnce(new Error("unexpected"));

    const result = await service.resetSystem();

    expect(result).toEqual({
      success: false,
      message: "System reset failed: unexpected",
      errors: ["unexpected"],
    });
  });

  it("sends the failed steps over the socket, as the contract describes", async () => {
    const { service, cache } = newService();
    cache.clearCache.mockResolvedValueOnce({
      success: false,
      error: "Redis is down",
    });
    const gateway = new PrismWebSocketGateway(service, {} as any, {} as any);

    const response = await gateway.handleResetSystem({} as any, {
      id: randomUUID(),
      type: "request",
    });

    const parsed = ResetSystemResponseSchema.safeParse(response);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.data).toEqual({
      success: false,
      message: "⚠️ System reset completed with 1 error(s)",
      errors: ["Redis: Redis is down"],
    });
  });
});
