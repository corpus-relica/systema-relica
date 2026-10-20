import { SetupService } from "../setup.service";

/**
 * Prism checks the database on boot (#1367), so a restart on a seeded
 * database reports setup as done instead of idle. Built directly rather than
 * through a Nest testing module (setup.service.spec's module lacks a
 * provider), with stubs for the services the boot check and reset touch.
 */
describe("SetupService boot check (#1367)", () => {
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    log = jest.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
    jest.useRealTimers();
  });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  /** What Nest does on start: every onModuleInit, then onApplicationBootstrap. */
  function boot(service: SetupService) {
    service.onModuleInit();
    service.onApplicationBootstrap();
  }

  function serviceWith(isDatabaseEmpty: () => Promise<boolean>) {
    const postgres = {
      isDatabaseEmpty: jest.fn(isDatabaseEmpty),
      clearDatabase: jest.fn().mockResolvedValue(undefined),
    };
    const service = new SetupService(
      postgres as any,
      {} as any,
      { clearCache: jest.fn().mockResolvedValue({ success: true }) } as any,
      { clearAllUsers: jest.fn().mockResolvedValue(undefined) } as any,
      { clearAllEnvironments: jest.fn().mockResolvedValue(undefined) } as any,
      {} as any,
    );
    return { service, postgres };
  }

  it("reports setup_complete after a restart on a database with data", async () => {
    const { service, postgres } = serviceWith(async () => false);
    boot(service);

    const state = await service.getSetupState();

    expect(postgres.isDatabaseEmpty).toHaveBeenCalledTimes(1);
    expect(state.status).toBe("setup_complete");
  });

  it("stays idle on an empty database, so a fresh install sees the welcome screen", async () => {
    const { service } = serviceWith(async () => true);
    boot(service);

    expect((await service.getSetupState()).status).toBe("idle");
  });

  it("stays idle when the check itself fails", async () => {
    const { service } = serviceWith(async () => {
      throw new Error("connection refused");
    });
    boot(service);

    expect((await service.getSetupState()).status).toBe("idle");
  });

  it("waits for a check still running before answering", async () => {
    const check = deferred<boolean>();
    const { service } = serviceWith(() => check.promise);
    boot(service);

    const answer = service.getSetupState();
    check.resolve(false);

    expect((await answer).status).toBe("setup_complete");
  });

  it("answers idle if the check takes longer than the wait", async () => {
    jest.useFakeTimers();
    const check = deferred<boolean>();
    const { service } = serviceWith(() => check.promise);
    boot(service);

    const answer = service.getSetupState();
    await jest.advanceTimersByTimeAsync(5000);

    expect((await answer).status).toBe("idle");
  });

  it("leaves a reset machine idle when the check finishes after the reset", async () => {
    const check = deferred<boolean>();
    const { service } = serviceWith(() => check.promise);
    boot(service);

    await service.resetSystem();
    check.resolve(false);

    expect((await service.getSetupState()).status).toBe("idle");
  });

  describe("the check on START_SETUP (#1374)", () => {
    let error: jest.SpyInstance;

    beforeEach(() => {
      error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => error.mockRestore());

    /** The check runs in the actor's subscriber, off the caller's stack. */
    async function statusAfterStart(service: SetupService) {
      service.startSetup();
      for (let i = 0; i < 10; i++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      return service.getSetupState();
    }

    it("lands in error when the check fails, never in the credentials step", async () => {
      const { service } = serviceWith(async () => {
        throw new Error("connection reset");
      });
      boot(service);

      const state = await statusAfterStart(service);

      expect(state.status).toBe("error");
      expect(state.error).toContain("connection reset");
    });

    it("asks for credentials on an empty database", async () => {
      const { service } = serviceWith(async () => true);
      boot(service);

      const state = await statusAfterStart(service);

      expect(state.status).toBe("awaiting_user_credentials");
    });
  });
});
