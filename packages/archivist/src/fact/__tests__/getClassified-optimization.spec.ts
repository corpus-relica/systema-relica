import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";

describe("FactService.getClassified optimization", () => {
  let factService: FactService;
  let graphService: GraphServicePg;
  let cacheService: CacheService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        {
          provide: GraphServicePg,
          useValue: {
            execQuery: jest.fn(),
            transformResults: jest.fn((results) => results),
          },
        },
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn(),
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

  describe("recursive mode optimization", () => {
    it("should make single query for multiple subtypes instead of N queries", async () => {
      const parentTypeUid = "730044"; // Physical object
      const subtypeUids = ["730045", "730046", "730047"]; // Mock subtypes

      const mockFacts = [
        {
          lh_object_uid: "1001",
          rel_type_uid: "1225",
          rh_object_uid: "730045",
        },
        {
          lh_object_uid: "1002",
          rel_type_uid: "1225",
          rh_object_uid: "730046",
        },
        {
          lh_object_uid: "1003",
          rel_type_uid: "1225",
          rh_object_uid: "730047",
        },
      ];

      // Mock cache service to return subtypes
      (cacheService.allDescendantsOf as jest.Mock).mockResolvedValue(
        subtypeUids,
      );

      // Mock graph service to return facts
      (graphService.execQuery as jest.Mock).mockResolvedValue(mockFacts);

      // Call getClassified in recursive mode
      await factService.getClassified(parentTypeUid, true, ["500001"]);

      // Verify only ONE query was made (not N queries)
      expect(graphService.execQuery).toHaveBeenCalledTimes(1);

      // Verify the query was called with an array of all type UIDs + visibleCollections
      expect(graphService.execQuery).toHaveBeenCalledWith(
        expect.stringContaining("ANY($1::text[])"), // The optimized query uses ANY
        expect.arrayContaining([[parentTypeUid, ...subtypeUids]]),
      );
    });

    it("should return empty array when no classified entities found", async () => {
      const parentTypeUid = "730044";
      const subtypeUids = ["730045", "730046"];

      (cacheService.allDescendantsOf as jest.Mock).mockResolvedValue(
        subtypeUids,
      );
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);

      const result = await factService.getClassified(parentTypeUid, true, [
        "500001",
      ]);

      expect(result).toEqual([]);
      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
    });

    it("should work correctly in non-recursive mode", async () => {
      const typeUid = "730044";
      const mockFacts = [
        { lh_object_uid: "1001", rel_type_uid: "1225", rh_object_uid: typeUid },
      ];

      (graphService.execQuery as jest.Mock).mockResolvedValue(mockFacts);

      await factService.getClassified(typeUid, false, ["500001"]);

      // Should use the single UID query, not the array query
      expect(graphService.execQuery).toHaveBeenCalledWith(
        expect.stringContaining("rh_object_uid = $1"), // Single UID query
        expect.arrayContaining([typeUid]),
      );

      // Cache service should NOT be called in non-recursive mode
      expect(cacheService.allDescendantsOf).not.toHaveBeenCalled();
    });
  });
});
