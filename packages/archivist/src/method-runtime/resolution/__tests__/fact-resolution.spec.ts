import { MethodResolutionService } from "../method-resolution.service";
import { QuintessentialType, EntityNature } from "../resolution.types";

describe("MethodResolutionService — fact resolution", () => {
  let resolutionService: MethodResolutionService;
  let mockPullService: any;
  let mockTypeDetector: any;

  beforeEach(() => {
    mockPullService = {
      pull: jest.fn().mockResolvedValue({ _uid: "42", name: "test" }),
    };
    mockTypeDetector = {
      detect: jest.fn(),
    };
    const mockCacheService = { lineageOf: jest.fn().mockResolvedValue([]) };
    const mockGraphService = { execQuery: jest.fn().mockResolvedValue([]) };
    resolutionService = new MethodResolutionService(
      mockPullService,
      mockTypeDetector,
      mockCacheService as any,
      mockGraphService as any,
    );
  });

  it("should return fact envelope when returnMap contains a fact UID", async () => {
    mockTypeDetector.detect.mockResolvedValue({
      kind: "fact",
      row: {
        fact_uid: "928371",
        lh_object_uid: "50012",
        lh_object_name: "Pump A",
        rel_type_uid: "1487",
        rel_type_name: "is connected to",
        rh_object_uid: "50045",
        rh_object_name: "Valve B",
      },
    });

    const result = await resolutionService.resolve(
      { createdFacts: ["928371"], returnMap: { connection: "928371" } },
      ["1"],
    );

    expect(result.type).toBe("resolved");
    if (result.type !== "resolved") return;

    expect(result.facts).toHaveLength(1);
    expect(result.entities).toHaveLength(0);
    expect(result.returnMap.connection).toBeDefined();

    const fact = result.facts[0];
    expect(fact._factUid).toBe("928371");
    expect(fact.lh).toEqual({ _uid: "50012", name: "Pump A" });
    expect(fact.rel).toEqual({ _uid: "1487", name: "is connected to" });
    expect(fact.rh).toEqual({ _uid: "50045", name: "Valve B" });

    expect(mockPullService.pull).not.toHaveBeenCalled();
  });

  it("should handle mixed entity + fact returnMap entries", async () => {
    mockTypeDetector.detect
      .mockResolvedValueOnce({
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.PHYSICAL_OBJECT,
      })
      .mockResolvedValueOnce({
        kind: "fact",
        row: {
          fact_uid: "999001",
          lh_object_uid: "42",
          lh_object_name: "Entity A",
          rel_type_uid: "1487",
          rel_type_name: "is connected to",
          rh_object_uid: "43",
          rh_object_name: "Entity B",
        },
      });

    const result = await resolutionService.resolve(
      {
        createdFacts: ["999001"],
        returnMap: { entity: "42", connection: "999001" },
      },
      ["1"],
    );

    expect(result.type).toBe("resolved");
    if (result.type !== "resolved") return;

    expect(result.entities).toHaveLength(1);
    expect(result.entities[0].uid).toBe("42");
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]._factUid).toBe("999001");

    expect(Object.keys(result.returnMap)).toEqual(["entity", "connection"]);

    expect(mockPullService.pull).toHaveBeenCalledTimes(1);
  });

  it("should return passthrough when no returnMap", async () => {
    const result = await resolutionService.resolve(
      { createdFacts: ["123"], deletedFacts: [] },
      ["1"],
    );

    expect(result.type).toBe("passthrough");
    if (result.type !== "passthrough") return;
    expect(result.raw.createdFacts).toEqual(["123"]);
  });

  it("answers a returned fact the run deleted from the row the delete handed back (#1315)", async () => {
    const result = await resolutionService.resolve(
      {
        deletedFacts: ["2000000777"],
        deletedRows: [
          {
            fact_uid: "2000000777", // pg answers bigints as text
            lh_object_uid: "50012",
            lh_object_name: "door",
            rel_type_uid: "1487",
            rel_type_name: "is connected to",
            rh_object_uid: "50045",
            rh_object_name: "room",
          },
        ],
        returnMap: { removed: ["2000000777"] },
      },
      ["1"],
    );

    expect(mockTypeDetector.detect).not.toHaveBeenCalled(); // it's gone
    expect(result.type).toBe("resolved");
    if (result.type !== "resolved") return;
    expect(result.returnMap.removed).toEqual([
      {
        _factUid: "2000000777",
        lh: { _uid: "50012", name: "door" },
        rel: { _uid: "1487", name: "is connected to" },
        rh: { _uid: "50045", name: "room" },
      },
    ]);
  });

  it("answers an empty list when nothing was removed", async () => {
    const result = await resolutionService.resolve(
      { deletedFacts: [], returnMap: { removed: [] } },
      ["1"],
    );

    expect(result.type).toBe("resolved");
    if (result.type !== "resolved") return;
    expect(result.returnMap.removed).toEqual([]);
  });
});
