import { SetupService } from "../setup.service";

/**
 * #15: setup stops when the seed run refuses a file or a row, with the
 * loader's own message (file, row, reason), even when earlier files
 * already loaded. It used to carry on whenever any row had loaded, and
 * otherwise replaced the reason with "No data was loaded during seed".
 * Built like setup.admin-last.spec, with stubs for every service.
 */

const REFUSAL =
  "Seed file 099_systema relica - Individuals.xlsx, row 812: fact 2000000417 can't be inserted: value too long for type character varying(255)";

function serviceWithSeedResult(result: unknown) {
  const postgres = {
    inspectSetup: jest.fn(async () => "empty"),
    clearDatabase: jest.fn().mockResolvedValue(undefined),
    markSetupStarted: jest.fn().mockResolvedValue(undefined),
    markSetupComplete: jest.fn().mockResolvedValue(undefined),
  };
  const batch = { seedDatabase: jest.fn().mockResolvedValue(result) };
  const cache = {
    clearCache: jest.fn().mockResolvedValue({ success: true }),
    buildTaxonomyCache: jest.fn().mockResolvedValue(undefined),
    buildEmbeddings: jest.fn().mockResolvedValue(undefined),
  };
  const shutter = {
    createFirstAdmin: jest.fn().mockResolvedValue({ id: 1, username: "root" }),
  };
  const service = new SetupService(
    postgres as any,
    batch as any,
    cache as any,
    { clearAllUsers: jest.fn() } as any,
    { clearAllEnvironments: jest.fn() } as any,
    {} as any,
    shutter as any,
  );
  const foundation = jest
    .spyOn(service as any, "createFoundationEntities")
    .mockResolvedValue(undefined);
  service.onModuleInit();
  return { service, postgres, cache, shutter, foundation };
}

async function settle(service: SetupService, status: string) {
  for (let i = 0; i < 50; i++) {
    if ((await service.getSetupState()).status === status) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(
    `never reached ${status}: ${JSON.stringify(await service.getSetupState())}`,
  );
}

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

it("fails setup with the seed's own message when seeding fails after rows loaded", async () => {
  const loaded = {
    file: "000_Formal language definition base.xlsx",
    rowsRead: 7558,
    blankRows: 0,
    rowsAfterBlankRun10: 0,
    refused: 0,
    facts: { loaded: 7558 },
    entities: { loaded: 4100, alreadyPresent: 0 },
  };
  const { service, postgres, cache, shutter, foundation } =
    serviceWithSeedResult({
      success: false,
      error: REFUSAL,
      statistics: {
        files: [loaded],
        totals: { ...loaded, files: 1 },
      },
    });

  service.startSetup();
  await settle(service, "awaiting_user_credentials");
  service.submitCredentials("root", "root@example.com", "s3cret-passphrase");
  await settle(service, "error");

  const state = await service.getSetupState();
  expect(state.error).toBe(`Database seeding failed: ${REFUSAL}`);
  // Nothing after the seed runs: no foundation, caches, admin or completion
  expect(foundation).not.toHaveBeenCalled();
  expect(cache.buildTaxonomyCache).not.toHaveBeenCalled();
  expect(shutter.createFirstAdmin).not.toHaveBeenCalled();
  expect(postgres.markSetupComplete).not.toHaveBeenCalled();
  // The run is marked started, so Try again empties what loaded (#1382)
  expect(postgres.markSetupStarted).toHaveBeenCalledTimes(1);
});
