import { QueryHandlers } from "../query.handlers";

describe("QueryHandlers", () => {
  const mockQueryService = {
    executeWithFiltersOnly: jest.fn(),
    interpretQuery: jest.fn(),
  } as any;

  const handlers = new QueryHandlers(mockQueryService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("injects visibleCollections into filter options for filter-only queries", async () => {
    mockQueryService.executeWithFiltersOnly.mockResolvedValue({
      facts: [],
      groundingFacts: [],
      vars: [],
      totalCount: 0,
    });

    await handlers.handleQueryExecute(
      {
        query: "",
        page: 2,
        pageSize: 25,
        visibleCollections: ["101", "202"],
        filterOptions: { maxRecords: 1000 },
      } as any,
      {} as any,
    );

    expect(mockQueryService.executeWithFiltersOnly).toHaveBeenCalledWith(
      { maxRecords: 1000, collections: ["101", "202"] },
      2,
      25,
    );
  });

  it("returns empty results and does not execute query when visibleCollections is empty", async () => {
    const result = await handlers.handleQueryExecute(
      {
        query: "",
        visibleCollections: [],
      } as any,
      {} as any,
    );

    expect(result).toEqual({
      facts: [],
      groundingFacts: [],
      vars: [],
      totalCount: 0,
    });
    expect(mockQueryService.executeWithFiltersOnly).not.toHaveBeenCalled();
    expect(mockQueryService.interpretQuery).not.toHaveBeenCalled();
  });
});
