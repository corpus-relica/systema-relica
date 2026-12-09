import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";

/**
 * Tests for collection-scoping default-deny behavior (issue #517).
 *
 * Verifies that:
 * 1. Empty visibleCollections returns zero results (default-deny)
 * 2. Populated visibleCollections passes the array to SQL queries
 * 3. The visibleCollections parameter is required at compile-time
 */
describe("Collection scoping — default-deny behavior", () => {
  let factService: FactService;
  let graphService: GraphServicePg;
  let cacheService: CacheService;

  const mockFacts = [
    {
      fact_uid: "1",
      lh_object_uid: "1001",
      rel_type_uid: "1146",
      rh_object_uid: "730044",
      collection_uid: "500001",
    },
    {
      fact_uid: "2",
      lh_object_uid: "1002",
      rel_type_uid: "1146",
      rh_object_uid: "730044",
      collection_uid: "500002",
    },
  ];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        {
          provide: GraphServicePg,
          useValue: {
            execQuery: jest.fn().mockResolvedValue(mockFacts),
            transformResults: jest.fn((results) => results),
          },
        },
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn().mockResolvedValue([]),
          },
        },
        {
          provide: UIDService,
          useValue: {},
        },
        {
          provide: QueryService,
          useValue: {},
        },
        {
          provide: EntityService,
          useValue: {},
        },
        {
          provide: GellishBaseService,
          useValue: {},
        },
        {
          provide: ValidationService,
          useValue: {},
        },
      ],
    }).compile();

    factService = module.get<FactService>(FactService);
    graphService = module.get<GraphServicePg>(GraphServicePg);
    cacheService = module.get<CacheService>(CacheService);
  });

  describe("getSubtypes", () => {
    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await factService.getSubtypes("730044", []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should pass visibleCollections to SQL query when populated", async () => {
      await factService.getSubtypes("730044", ["500001", "500002"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      expect(graphService.execQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([["500001", "500002"]]),
      );
    });
  });

  describe("getSubtypesCone", () => {
    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await factService.getSubtypesCone("730044", []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
      expect(cacheService.allDescendantsOf).not.toHaveBeenCalled();
    });
  });

  describe("getClassified", () => {
    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await factService.getClassified("730044", false, []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should return empty array in recursive mode when visibleCollections is empty", async () => {
      const result = await factService.getClassified("730044", true, []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should execute query with visibleCollections when populated", async () => {
      await factService.getClassified("730044", false, ["500001"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      // Query params: [uid, visibleCollections]
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[0]).toContain("collection_uid");
      expect(callArgs[1]).toEqual(["730044", ["500001"]]);
    });
  });
});
