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
    c3Fallbacks: [],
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

/**
 * #963: Prism runs Archivist's embeddings backfill after the taxonomy caches,
 * the same start-and-poll way; it waits through `waiting` (NOUS away).
 */
describe("Prism CacheService embeddings build (#963)", () => {
  let archivist: {
    isConnected: jest.Mock;
    startEmbeddingBackfill: jest.Mock;
    getEmbeddingBackfillStatus: jest.Mock;
  };
  let service: CacheService;

  const status = (overrides: object) => ({
    status: "running",
    total: 10,
    done: 0,
    progress: 0,
    embedded: 0,
    skipped: 0,
    excluded: 0,
    failed: 0,
    truncated: 0,
    pruned: 0,
    ...overrides,
  });

  beforeEach(() => {
    archivist = {
      isConnected: jest.fn().mockReturnValue(true),
      startEmbeddingBackfill: jest.fn(),
      getEmbeddingBackfillStatus: jest.fn(),
    };
    const config = { get: (_key: string, fallback: string) => fallback };
    service = new CacheService(config as any, archivist as any);
  });

  it("starts the backfill and polls it through waiting until it completes", async () => {
    archivist.startEmbeddingBackfill.mockResolvedValue(status({ progress: 0 }));
    archivist.getEmbeddingBackfillStatus
      .mockResolvedValueOnce(status({ status: "waiting", progress: 0 }))
      .mockResolvedValueOnce(status({ progress: 50 }))
      .mockResolvedValueOnce(status({ status: "complete", progress: 100 }));
    const progress: number[] = [];

    const result = await service.buildEmbeddings((p) => progress.push(p), 0);

    expect(result.status).toBe("complete");
    expect(progress).toEqual([0, 0, 50]);
    expect(archivist.startEmbeddingBackfill).toHaveBeenCalledTimes(1);
  });

  it("throws with the job's error when it doesn't complete", async () => {
    archivist.startEmbeddingBackfill.mockResolvedValue(
      status({ status: "error", error: "not_configured: no key" }),
    );

    await expect(service.buildEmbeddings(undefined, 0)).rejects.toThrow(
      "not_configured: no key",
    );
  });

  it("refuses to start without an Archivist connection", async () => {
    archivist.isConnected.mockReturnValue(false);

    await expect(service.buildEmbeddings(undefined, 0)).rejects.toThrow(
      "not connected",
    );
    expect(archivist.startEmbeddingBackfill).not.toHaveBeenCalled();
  });
});
