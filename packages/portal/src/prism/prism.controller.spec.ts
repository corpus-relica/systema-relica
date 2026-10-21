import { PrismController } from "./prism.controller";
import { PrismService } from "./prism.service";

describe("PrismController setup routes (#1381)", () => {
  let prismClient: Record<string, jest.Mock>;
  let controller: PrismController;
  const user = { username: "admin", email: "a@b.c", password: "pw" };

  beforeEach(() => {
    prismClient = {
      isSetupComplete: jest.fn().mockResolvedValue(true),
      getSetupStatus: jest.fn().mockResolvedValue({ status: "setup_complete" }),
      startSetup: jest.fn().mockResolvedValue({ message: "started" }),
      createUser: jest.fn().mockResolvedValue({ message: "creating" }),
    };
    const service = new PrismService(prismClient as any);
    (service as any).logger.error = jest.fn();
    controller = new PrismController(service);
  });

  const setupRoutes = () => [
    controller.startSetup({}),
    controller.createUser({}, user),
  ];

  it("refuses every setup action once setup is complete", async () => {
    for (const response of await Promise.all(setupRoutes())) {
      expect(response).toEqual({
        success: false,
        error: "Setup is already complete",
      });
    }
    expect(prismClient.startSetup).not.toHaveBeenCalled();
    expect(prismClient.createUser).not.toHaveBeenCalled();
  });

  it("forwards them before setup is complete", async () => {
    prismClient.isSetupComplete.mockResolvedValue(false);

    for (const response of await Promise.all(setupRoutes())) {
      expect(response.success).toBe(true);
    }
    expect(prismClient.startSetup).toHaveBeenCalledTimes(1);
    expect(prismClient.createUser).toHaveBeenCalledWith(user);
  });

  it("refuses when Prism can't say whether setup is complete", async () => {
    prismClient.isSetupComplete.mockRejectedValue(
      new Error("Prism is not connected"),
    );

    for (const response of await Promise.all(setupRoutes())) {
      expect(response.success).toBe(false);
    }
    expect(prismClient.startSetup).not.toHaveBeenCalled();
  });

  it("passes on why Prism refused the admin's details (#1382)", async () => {
    prismClient.isSetupComplete.mockResolvedValue(false);
    prismClient.createUser.mockRejectedValue(
      new Error("Email isn't a valid address"),
    );

    await expect(controller.createUser({}, user)).resolves.toEqual({
      success: false,
      error: "Email isn't a valid address",
    });
  });

  it("has no import-data route (#1382)", () => {
    expect((controller as any).importData).toBeUndefined();
  });

  it("still answers the setup status", async () => {
    await expect(controller.getSetupStatus()).resolves.toEqual({
      success: true,
      status: { status: "setup_complete" },
    });
    expect(prismClient.isSetupComplete).not.toHaveBeenCalled();
  });
});
