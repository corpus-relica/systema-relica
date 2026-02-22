export const mockPostgresService = {
  query: jest.fn(),
  getClient: jest.fn(),
  healthCheck: jest.fn(),
  isDatabaseEmpty: jest.fn(),
  clearDatabase: jest.fn(),
  getEntityCount: jest.fn(),
  getFactCount: jest.fn(),
  executeSql: jest.fn(),
  getPool: jest.fn(),
  onModuleInit: jest.fn(),
  onModuleDestroy: jest.fn(),
};

// Default return values for common scenarios
export const setupPostgresMockDefaults = () => {
  mockPostgresService.healthCheck.mockResolvedValue(true);
  mockPostgresService.isDatabaseEmpty.mockResolvedValue(true);
  mockPostgresService.clearDatabase.mockResolvedValue(undefined);
  mockPostgresService.getEntityCount.mockResolvedValue(0);
  mockPostgresService.getFactCount.mockResolvedValue(0);
  mockPostgresService.query.mockResolvedValue({ rows: [], rowCount: 0 });
  mockPostgresService.getClient.mockResolvedValue({
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn(),
  });
};

// Scenario-specific setups
export const setupPostgresForEmptyDatabase = () => {
  mockPostgresService.isDatabaseEmpty.mockResolvedValue(true);
  mockPostgresService.getEntityCount.mockResolvedValue(0);
  mockPostgresService.getFactCount.mockResolvedValue(0);
};

export const setupPostgresForPopulatedDatabase = () => {
  mockPostgresService.isDatabaseEmpty.mockResolvedValue(false);
  mockPostgresService.getEntityCount.mockResolvedValue(2652);
  mockPostgresService.getFactCount.mockResolvedValue(5811);
};

export const setupPostgresForHealthy = () => {
  mockPostgresService.healthCheck.mockResolvedValue(true);
};

export const setupPostgresForUnhealthy = () => {
  mockPostgresService.healthCheck.mockResolvedValue(false);
};

export const setupPostgresForClearError = () => {
  mockPostgresService.clearDatabase.mockRejectedValue(
    new Error("Failed to clear database"),
  );
};

export const setupPostgresForQueryError = () => {
  mockPostgresService.query.mockRejectedValue(
    new Error("Query execution failed"),
  );
};

export const setupPostgresForConnectionError = () => {
  mockPostgresService.healthCheck.mockRejectedValue(
    new Error("Connection failed"),
  );
  mockPostgresService.isDatabaseEmpty.mockRejectedValue(
    new Error("Connection failed"),
  );
};
