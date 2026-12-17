import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { CacheService } from "../../cache/cache.service";
import { EntityService } from "../../entity/entity.service";
import { UIDService } from "../../uid/uid.service";
import { ValidationService } from "../../validation/validation.service";
import { QueryService } from "../../query/query.service";
import { Uid } from "@relica/types";

describe("FactService.getFactInstancesOfRelation", () => {
  let factService: FactService;
  let mockGraphService: jest.Mocked<GraphServicePg>;
  let mockCacheService: { allDescendantsOf: jest.Mock };

  const makeFact = (fact_uid: Uid, rel_type_uid: Uid) => ({
    fact_uid,
    lh_object_uid: "100",
    lh_object_name: "lh",
    rel_type_uid,
    rel_type_name: "rel",
    rh_object_uid: "200",
    rh_object_name: "rh",
  });

  beforeEach(async () => {
    mockGraphService = {
      execQuery: jest.fn(),
    } as any;
    mockCacheService = {
      allDescendantsOf: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: mockGraphService },
        { provide: GellishBaseService, useValue: {} },
        { provide: CacheService, useValue: mockCacheService },
        { provide: EntityService, useValue: {} },
        { provide: UIDService, useValue: {} },
        { provide: ValidationService, useValue: {} },
        { provide: QueryService, useValue: {} },
      ],
    }).compile();

    factService = module.get<FactService>(FactService);
  });

  it("returns empty result without querying when visibleCollections is empty (default-deny)", async () => {
    const result = await factService.getFactInstancesOfRelation("1190", []);

    expect(result).toEqual({ facts: [], totalCount: 0 });
    expect(mockGraphService.execQuery).not.toHaveBeenCalled();
    expect(mockCacheService.allDescendantsOf).not.toHaveBeenCalled();
  });

  it("expands the subtype cone and prepends the root uid by default", async () => {
    mockCacheService.allDescendantsOf.mockResolvedValue(["4872", "4871"]);
    mockGraphService.execQuery
      .mockResolvedValueOnce([makeFact("1", "4872")])
      .mockResolvedValueOnce([{ total: "1" }]);

    const result = await factService.getFactInstancesOfRelation("4800", [
      "500001",
    ]);

    expect(mockCacheService.allDescendantsOf).toHaveBeenCalledWith("4800");
    expect(mockGraphService.execQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("rel_type_uid = ANY($1::text[])"),
      [["4872", "4871", "4800"], ["500001"], 0, 25],
    );
    expect(result.facts).toHaveLength(1);
    expect(result.totalCount).toBe(1);
  });

  it("skips cone expansion when includeCone is false", async () => {
    mockGraphService.execQuery
      .mockResolvedValueOnce([makeFact("1", "1190")])
      .mockResolvedValueOnce([{ total: "1" }]);

    await factService.getFactInstancesOfRelation("1190", ["500001"], {
      includeCone: false,
    });

    expect(mockCacheService.allDescendantsOf).not.toHaveBeenCalled();
    expect(mockGraphService.execQuery).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      [["1190"], ["500001"], 0, 25],
    );
  });

  it("computes offset/limit from page and pageSize", async () => {
    mockGraphService.execQuery
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: "120" }]);

    const result = await factService.getFactInstancesOfRelation(
      "1190",
      ["500001"],
      { includeCone: false, page: 3, pageSize: 50 },
    );

    expect(mockGraphService.execQuery).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      [["1190"], ["500001"], 100, 50],
    );
    expect(result.totalCount).toBe(120);
  });

  it("clamps page below 1 to the first page", async () => {
    mockGraphService.execQuery
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: "0" }]);

    await factService.getFactInstancesOfRelation("1190", ["500001"], {
      includeCone: false,
      page: 0,
    });

    expect(mockGraphService.execQuery).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      [["1190"], ["500001"], 0, 25],
    );
  });

  it("passes visibleCollections through to both data and count queries", async () => {
    mockGraphService.execQuery
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: "0" }]);

    await factService.getFactInstancesOfRelation("1190", ["500001", "500002"], {
      includeCone: false,
    });

    expect(mockGraphService.execQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("COUNT(*)"),
      [["1190"], ["500001", "500002"]],
    );
  });
});
