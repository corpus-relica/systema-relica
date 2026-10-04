import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";

describe("FactService UPSERT functionality", () => {
  let factService: FactService;
  let mockGraphService: jest.Mocked<GraphServicePg>;

  beforeEach(async () => {
    mockGraphService = {
      execQuery: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: mockGraphService },
        // Mock other dependencies
        {
          provide: "UIDService",
          useValue: { generateUID: jest.fn() },
        },
        {
          provide: "QueryService",
          useValue: {},
        },
        {
          provide: "ConceptService",
          useValue: {},
        },
        {
          provide: "GellishBaseService",
          useValue: {},
        },
        {
          provide: "CacheService",
          useValue: {
            allDescendantsOf: jest.fn().mockResolvedValue([]),
          },
        },
        {
          provide: "ValidationService",
          useValue: {},
        },
      ],
    }).compile();

    factService = module.get<FactService>(FactService);
  });

  describe("upsertFact", () => {
    it("should update an existing fact with partial fields", async () => {
      const mockFact = {
        fact_uid: 12345,
        lh_object_uid: 100,
        lh_object_name: "Original Name",
        rel_type_uid: 1146,
        rel_type_name: "is a",
        rh_object_uid: 200,
        rh_object_name: "Type",
        partial_definition: "Old definition",
      };

      mockGraphService.execQuery.mockResolvedValue([mockFact]);

      const result = await factService.upsertFact(12345, {
        lh_object_name: "Updated Name",
        partial_definition: "New definition",
      });

      expect(mockGraphService.execQuery).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE facts"),
        [12345, "Updated Name", "New definition"],
      );
      expect(result).toEqual(mockFact);
    });

    it("should throw error when fact does not exist", async () => {
      mockGraphService.execQuery.mockResolvedValue([]);

      await expect(
        factService.upsertFact(99999, {
          lh_object_name: "Some Name",
        }),
      ).rejects.toThrow("Fact 99999 not found");
    });

    it("should throw error when no fields to update", async () => {
      await expect(factService.upsertFact(12345, {})).rejects.toThrow(
        "No fields to update",
      );
    });
  });

  describe("upsertFactsBatch", () => {
    it("should handle mixed success and failure updates", async () => {
      const updates = [
        { fact_uid: 111, lh_object_name: "Name 1" },
        { fact_uid: 222, lh_object_name: "Name 2" },
        { fact_uid: 333, lh_object_name: "Name 3" },
      ];

      // First update succeeds
      mockGraphService.execQuery.mockResolvedValueOnce([
        { fact_uid: 111, lh_object_name: "Name 1" },
      ]);

      // Second update fails (fact not found)
      mockGraphService.execQuery.mockResolvedValueOnce([]);

      // Third update succeeds
      mockGraphService.execQuery.mockResolvedValueOnce([
        { fact_uid: 333, lh_object_name: "Name 3" },
      ]);

      const result = await factService.upsertFactsBatch(updates);

      expect(result.successful).toHaveLength(2);
      expect(result.failed).toHaveLength(1);
      expect(result.failed[0]).toEqual({
        fact_uid: 222,
        error: "Fact 222 not found",
      });
    });

    it("should handle all successful updates", async () => {
      const updates = [
        { fact_uid: 111, partial_definition: "Def 1" },
        { fact_uid: 222, partial_definition: "Def 2" },
      ];

      mockGraphService.execQuery
        .mockResolvedValueOnce([{ fact_uid: 111, partial_definition: "Def 1" }])
        .mockResolvedValueOnce([
          { fact_uid: 222, partial_definition: "Def 2" },
        ]);

      const result = await factService.upsertFactsBatch(updates);

      expect(result.successful).toHaveLength(2);
      expect(result.failed).toHaveLength(0);
    });
  });
});
