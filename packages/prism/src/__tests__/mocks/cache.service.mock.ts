export const mockCacheService = {
  buildTaxonomyCache: jest.fn(),
  buildEmbeddings: jest.fn(),
  rebuildAllCaches: jest.fn(),
  clearCache: jest.fn(),
  getRebuildStatus: jest.fn(),
  resetRebuildStatus: jest.fn(),
};

const completed = { status: "complete", progress: 100, c3Errors: [] };
const embedded = { status: "complete", progress: 100, embedded: 0 };

// Default return values for common scenarios
export const setupCacheMockDefaults = () => {
  mockCacheService.buildTaxonomyCache.mockResolvedValue(completed);
  mockCacheService.buildEmbeddings.mockResolvedValue(embedded);
  mockCacheService.rebuildAllCaches.mockResolvedValue(true);
  mockCacheService.clearCache.mockResolvedValue({ success: true });
  mockCacheService.getRebuildStatus.mockReturnValue({
    status: "idle",
    progress: 0,
  });
  mockCacheService.resetRebuildStatus.mockReturnValue(undefined);
};

// Scenario-specific setups
export const setupCacheForSuccessfulBuilding = () => {
  mockCacheService.buildTaxonomyCache.mockResolvedValue(completed);
  mockCacheService.buildEmbeddings.mockResolvedValue(embedded);
};

export const setupCacheForBuildingException = () => {
  mockCacheService.buildTaxonomyCache.mockRejectedValue(
    new Error("taxonomy cache building failed"),
  );
};

export const setupCacheForClearError = () => {
  mockCacheService.clearCache.mockResolvedValue({
    success: false,
    error: "Failed to clear cache",
  });
};
