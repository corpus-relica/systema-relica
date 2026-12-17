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

  it("reads Prism's error state as not complete", async () => {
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

describe("PrismWebSocketClientService.getSetupStatus (#1382)", () => {
  const service = (getSetupStatus: jest.Mock) =>
    new PrismWebSocketClientService({ getSetupStatus } as any);

  it("answers Prism's error state, so the wizard can show it and offer Try again", async () => {
    const status = {
      status: "error",
      error:
        "Setup didn't finish. Press Try again to load the library again and finish it.",
    };

    await expect(
      service(jest.fn().mockResolvedValue(status)).getSetupStatus(),
    ).resolves.toEqual(status);
  });

  it("throws when Prism can't answer", async () => {
    const getSetupStatus = jest
      .fn()
      .mockRejectedValue(new Error("Request timeout for prism service"));

    await expect(service(getSetupStatus).getSetupStatus()).rejects.toThrow(
      "Request timeout",
    );
  });
});
