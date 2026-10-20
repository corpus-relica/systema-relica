import { PrismWebSocketClientService } from "./prism-websocket-client.service";

describe("PrismWebSocketClientService.isSetupComplete (#1381)", () => {
  const service = (getSetupStatus: jest.Mock) =>
    new PrismWebSocketClientService({ getSetupStatus } as any);

  it("is true only for Prism's setup_complete status", async () => {
    for (const [status, complete] of [
      ["setup_complete", true],
      ["idle", false],
      ["awaiting_user_credentials", false],
      ["error", false],
    ] as const) {
      await expect(
        service(jest.fn().mockResolvedValue({ status })).isSetupComplete(),
      ).resolves.toBe(complete);
    }
  });

  it("reads Prism's error state, which getSetupStatus throws on", async () => {
    // Prism's answer in its error state, as the client resolves it
    const getSetupStatus = jest.fn().mockResolvedValue({
      status: "error",
      error: "Seeding failed",
    });

    await expect(service(getSetupStatus).isSetupComplete()).resolves.toBe(
      false,
    );
  });

  it("throws when Prism can't answer", async () => {
    const getSetupStatus = jest
      .fn()
      .mockRejectedValue(new Error("Prism is not connected"));

    await expect(service(getSetupStatus).isSetupComplete()).rejects.toThrow(
      "Prism is not connected",
    );
  });
});
