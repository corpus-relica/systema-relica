jest.mock("redis", () => ({
  createClient: () => ({
    on: jest.fn(),
    connect: jest.fn().mockResolvedValue(undefined),
    flushAll: jest.fn().mockResolvedValue("OK"),
  }),
}));

import { CacheService } from "../cache.service";

/**
 * #1047: Prism no longer builds the taxonomy caches itself. It runs
 * Archivist's rebuild job (the same code as write-path maintenance) and
 * waits for it, failing loudly when the job fails.
 */
describe("Prism CacheService taxonomy build (#1047)", () => {
  let archivist: {
    isConnected: jest.Mock;
    startTaxonomyRebuild: jest.Mock;
    getTaxonomyRebuildStatus: jest.Mock;
  };
  let service: CacheService;

  const status = (overrides: object) => ({
    status: "running",
    processed: 0,
    total: 10,
    progress: 0,
    c3Errors: [],
    ...overrides,
  });

  beforeEach(() => {
    archivist = {
      isConnected: jest.fn().mockReturnValue(true),
      startTaxonomyRebuild: jest.fn(),
      getTaxonomyRebuildStatus: jest.fn(),
    };
    const config = { get: (_key: string, fallback: string) => fallback };
    service = new CacheService(config as any, archivist as any);
  });

  it("starts the Archivist job and polls it until it completes", async () => {
    archivist.startTaxonomyRebuild.mockResolvedValue(status({ progress: 10 }));
    archivist.getTaxonomyRebuildStatus
      .mockResolvedValueOnce(status({ progress: 70 }))
      .mockResolvedValueOnce(status({ status: "complete", progress: 100 }));
    const progress: number[] = [];

    const result = await service.buildTaxonomyCache((p) => progress.push(p), 0);

    expect(result.status).toBe("complete");
    expect(progress).toEqual([10, 70]);
    expect(archivist.startTaxonomyRebuild).toHaveBeenCalledTimes(1);
  });

  it("fails loudly when the job fails", async () => {
    archivist.startTaxonomyRebuild.mockResolvedValue(
      status({ status: "error", error: "database went away" }),
    );

    await expect(service.buildTaxonomyCache(undefined, 0)).rejects.toThrow(
      "database went away",
    );
  });

  it("refuses to start without an Archivist connection", async () => {
    archivist.isConnected.mockReturnValue(false);

    await expect(service.buildTaxonomyCache(undefined, 0)).rejects.toThrow(
      "not connected",
    );
    expect(archivist.startTaxonomyRebuild).not.toHaveBeenCalled();
  });

  it("rebuildAllCaches reports the job's progress and outcome", async () => {
    archivist.startTaxonomyRebuild.mockResolvedValue(
      status({ status: "complete", progress: 100 }),
    );

    await expect(service.rebuildAllCaches()).resolves.toBe(true);
    expect(service.getRebuildStatus()).toMatchObject({
      status: "complete",
      progress: 100,
    });
  });

  it("rebuildAllCaches reports a failed job as an error", async () => {
    archivist.startTaxonomyRebuild.mockResolvedValue(
      status({ status: "error", error: "boom" }),
    );

    await expect(service.rebuildAllCaches()).resolves.toBe(false);
    expect(service.getRebuildStatus()).toMatchObject({
      status: "error",
      error: "boom",
    });
  });
});
