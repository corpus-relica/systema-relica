import {
  NOT_AWAITING_CREDENTIALS_MESSAGE,
  SetupService,
} from "../setup.service";
import type { SetupProgress } from "../../database/postgres.service";

/**
 * Setup asks for the admin first and has Shutter make it last, once the
 * library is loaded (#1382); a setup that never finished is emptied and run
 * again on Try again. Built directly, as setup.boot-check.spec does (the
 * Nest testing module in setup.service.spec lacks a provider), with stubs
 * for every service a run touches.
 */
describe("SetupService: the admin made last, and Try again (#1382)", () => {
  const credentials = {
    username: "root",
    email: "root@example.com",
    password: "s3cret-passphrase",
  };

  let logged: unknown[][];
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    logged = [];
    spies.push(
      jest.spyOn(console, "log").mockImplementation((...args) => {
        logged.push(args);
      }),
      jest.spyOn(console, "warn").mockImplementation(() => undefined),
      jest.spyOn(console, "error").mockImplementation((...args) => {
        logged.push(args);
      }),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  function serviceWith(progress: SetupProgress[]) {
    const answers = [...progress];
    const postgres = {
      inspectSetup: jest.fn(async () => answers.shift() ?? "empty"),
      clearDatabase: jest.fn().mockResolvedValue(undefined),
      markSetupStarted: jest.fn().mockResolvedValue(undefined),
      markSetupComplete: jest.fn().mockResolvedValue(undefined),
    };
    const batch = {
      seedDatabase: jest.fn().mockResolvedValue({ success: true }),
    };
    const cache = {
      clearCache: jest.fn().mockResolvedValue({ success: true }),
      buildTaxonomyCache: jest.fn().mockResolvedValue(undefined),
      buildEmbeddings: jest.fn().mockResolvedValue(undefined),
    };
    const users = { clearAllUsers: jest.fn().mockResolvedValue(undefined) };
    const aperture = {
      clearAllEnvironments: jest.fn().mockResolvedValue(undefined),
    };
    const shutter = {
      createFirstAdmin: jest
        .fn()
        .mockResolvedValue({ id: 1, username: "root" }),
    };
    const service = new SetupService(
      postgres as any,
      batch as any,
      cache as any,
      users as any,
      aperture as any,
      {} as any,
      shutter as any,
    );
    // The foundation step talks to Archivist; its own behaviour is unchanged.
    jest
      .spyOn(service as any, "createFoundationEntities")
      .mockResolvedValue(undefined);
    service.onModuleInit();
    return { service, postgres, batch, cache, users, aperture, shutter };
  }

  /** Activities run in the actor's subscriber, off the caller's stack. */
  async function settle(service: SetupService, status: string) {
    for (let i = 0; i < 50; i++) {
      if ((await service.getSetupState()).status === status) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(
      `never reached ${status}: ${JSON.stringify(await service.getSetupState())}`,
    );
  }

  async function submit(service: SetupService) {
    service.startSetup();
    await settle(service, "awaiting_user_credentials");
    service.submitCredentials(
      credentials.username,
      credentials.email,
      credentials.password,
    );
  }

  it("loads the library first and has Shutter make the admin last", async () => {
    const { service, postgres, batch, shutter } = serviceWith(["empty"]);

    await submit(service);
    await settle(service, "setup_complete");

    expect(postgres.markSetupStarted).toHaveBeenCalledTimes(1);
    expect(postgres.markSetupStarted.mock.invocationCallOrder[0]).toBeLessThan(
      batch.seedDatabase.mock.invocationCallOrder[0],
    );
    expect(shutter.createFirstAdmin).toHaveBeenCalledWith(credentials);
    expect(batch.seedDatabase.mock.invocationCallOrder[0]).toBeLessThan(
      shutter.createFirstAdmin.mock.invocationCallOrder[0],
    );
    expect(postgres.markSetupComplete).toHaveBeenCalledTimes(1);
    expect(shutter.createFirstAdmin.mock.invocationCallOrder[0]).toBeLessThan(
      postgres.markSetupComplete.mock.invocationCallOrder[0],
    );
  });

  it("ends in error, not complete, when Shutter refuses the admin", async () => {
    const { service, postgres, shutter } = serviceWith(["empty"]);
    shutter.createFirstAdmin.mockRejectedValueOnce(
      new Error("Shutter refused setup's admin: Archivist is unavailable"),
    );

    await submit(service);
    await settle(service, "error");

    expect((await service.getSetupState()).error).toContain(
      "Archivist is unavailable",
    );
    expect(postgres.markSetupComplete).not.toHaveBeenCalled();
  });

  it("on Try again, empties what it wrote and runs again with the details it holds", async () => {
    const { service, postgres, batch, cache, users, aperture, shutter } =
      serviceWith(["empty", "unfinished"]);
    shutter.createFirstAdmin.mockRejectedValueOnce(new Error("Shutter down"));
    await submit(service);
    await settle(service, "error");

    service.startSetup();
    await settle(service, "setup_complete");

    // Emptied as Reset empties, before the second load.
    expect(postgres.clearDatabase).toHaveBeenCalledTimes(1);
    expect(cache.clearCache).toHaveBeenCalledTimes(1);
    expect(aperture.clearAllEnvironments).toHaveBeenCalledTimes(1);
    expect(users.clearAllUsers).toHaveBeenCalledTimes(1);
    expect(postgres.clearDatabase.mock.invocationCallOrder[0]).toBeLessThan(
      batch.seedDatabase.mock.invocationCallOrder[1],
    );
    // Not asked for the admin again.
    expect(batch.seedDatabase).toHaveBeenCalledTimes(2);
    expect(shutter.createFirstAdmin).toHaveBeenLastCalledWith(credentials);
  });

  it("after a restart, empties the unfinished setup and asks for the admin again", async () => {
    const { service, postgres } = serviceWith(["unfinished", "unfinished"]);
    service.onApplicationBootstrap();
    await settle(service, "error");

    service.startSetup();
    await settle(service, "awaiting_user_credentials");

    expect(postgres.clearDatabase).toHaveBeenCalledTimes(1);
  });

  it("stays in error, loading nothing, when the unfinished setup can't be emptied", async () => {
    const { service, postgres, batch } = serviceWith([
      "unfinished",
      "unfinished",
    ]);
    postgres.clearDatabase.mockRejectedValueOnce(new Error("deadlock"));
    service.onApplicationBootstrap();
    await settle(service, "error");

    service.startSetup();
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    const state = await service.getSetupState();
    expect(state.status).toBe("error");
    expect(state.error).toContain("deadlock");
    expect(batch.seedDatabase).not.toHaveBeenCalled();
  });

  it("refuses details it would refuse at the end, before loading anything", async () => {
    const { service, batch } = serviceWith(["empty"]);
    service.startSetup();
    await settle(service, "awaiting_user_credentials");

    expect(() =>
      service.submitCredentials("root", "not-an-email", "s3cret-passphrase"),
    ).toThrow("Email isn't a valid address");
    expect(() =>
      service.submitCredentials("root", "root@example.com", "short"),
    ).toThrow("Password must be at least 8 characters");
    expect((await service.getSetupState()).status).toBe(
      "awaiting_user_credentials",
    );
    expect(batch.seedDatabase).not.toHaveBeenCalled();
  });

  it("refuses details while setup isn't asking for them", () => {
    const { service } = serviceWith([]);

    expect(() =>
      service.submitCredentials(
        credentials.username,
        credentials.email,
        credentials.password,
      ),
    ).toThrow(NOT_AWAITING_CREDENTIALS_MESSAGE);
  });

  it("never logs the held password", async () => {
    const { service } = serviceWith(["empty"]);

    await submit(service);
    await settle(service, "setup_complete");

    const text = logged
      .map((args) =>
        args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))),
      )
      .join("\n");
    expect(text).toContain("root@example.com");
    expect(text).not.toContain(credentials.password);
  });
});
