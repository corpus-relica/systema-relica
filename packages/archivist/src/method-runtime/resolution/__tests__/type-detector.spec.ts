import { TypeDetectorService } from "../type-detector";
import { QuintessentialType, EntityNature } from "../resolution.types";
import { Uid } from "@relica/types";

describe("TypeDetectorService", () => {
  let detector: TypeDetectorService;
  let mockGraphService: any;
  let mockCacheService: any;

  beforeEach(() => {
    mockGraphService = {
      execQuery: jest.fn().mockResolvedValue([]),
    };
    mockCacheService = {
      lineageOf: jest.fn().mockResolvedValue([]),
    };
    detector = new TypeDetectorService(mockGraphService, mockCacheService);
  });

  describe("fact detection (fact_uid lookup)", () => {
    it("should detect a fact UID and return the row", async () => {
      mockGraphService.execQuery.mockResolvedValueOnce([
        {
          fact_uid: "928371",
          lh_object_uid: "50012",
          lh_object_name: "Pump A",
          rel_type_uid: "1487",
          rel_type_name: "is connected to",
          rh_object_uid: "50045",
          rh_object_name: "Valve B",
        },
      ]);

      const result = await detector.detect("928371");
      expect(result.kind).toBe("fact");
      if (result.kind !== "fact") return;
      expect(result.row.fact_uid).toBe("928371");
      expect(result.row.lh_object_uid).toBe("50012");
      expect(result.row.lh_object_name).toBe("Pump A");
      expect(result.row.rel_type_uid).toBe("1487");
      expect(result.row.rh_object_uid).toBe("50045");
    });
  });

  describe("individual detection (classification 1225)", () => {
    it("should detect individual Physical Object from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([]) // no supertype (1146)
        .mockResolvedValueOnce([{ rh_object_uid: "999" }]); // classification (1225) → kind 999
      mockCacheService.lineageOf.mockResolvedValue(["999", "730044", "1"]);

      const result = await detector.detect("42");
      expect(result).toEqual({
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.PHYSICAL_OBJECT,
      });
    });

    it("should detect individual Aspect from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([]) // no supertype
        .mockResolvedValueOnce([{ rh_object_uid: "888" }]);
      mockCacheService.lineageOf.mockResolvedValue(["888", "790229"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.ASPECT);
      expect(result.nature).toBe(EntityNature.INDIVIDUAL);
    });

    it("should detect individual Occurrence from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rh_object_uid: "777" }]);
      mockCacheService.lineageOf.mockResolvedValue(["777", "193671"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.OCCURRENCE);
    });

    it("should detect individual Role from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rh_object_uid: "666" }]);
      mockCacheService.lineageOf.mockResolvedValue(["666", "160170"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.ROLE);
    });

    it("should detect individual Relation from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rh_object_uid: "555" }]);
      mockCacheService.lineageOf.mockResolvedValue(["555", "2850"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.RELATION);
    });

    it("should detect individual State from classification lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rh_object_uid: "444" }]);
      mockCacheService.lineageOf.mockResolvedValue(["444", "790123"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.STATE);
    });

    it("should include direct kindUid in lineage check (not just ancestors)", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rh_object_uid: "730044" }]);
      mockCacheService.lineageOf.mockResolvedValue([]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);
    });
  });

  describe("kind detection (supertype 1146)", () => {
    it("should detect kind of Physical Object from its own lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([{ "?column?": 1 }]); // has a supertype
      mockCacheService.lineageOf.mockResolvedValue([
        "42",
        "111",
        "730044",
        "1",
      ]);

      const result = await detector.detect("42");
      expect(result).toEqual({
        kind: "entity",
        nature: EntityNature.KIND,
        quintType: QuintessentialType.PHYSICAL_OBJECT,
      });
    });

    it("should detect kind of Occurrence from its own lineage", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([{ "?column?": 1 }]);
      mockCacheService.lineageOf.mockResolvedValue(["42", "222", "193671"]);

      const result = await detector.detect("42");
      expect(result.kind).toBe("entity");
      if (result.kind !== "entity") return;
      expect(result.nature).toBe(EntityNature.KIND);
      expect(result.quintType).toBe(QuintessentialType.OCCURRENCE);
    });

    it("types a multi-parent kind by its own ordered lineage, not by one parent (#1059)", async () => {
      // 42 ⊂ 111 (occurrence side) and 42 ⊂ 333 (aspect side); its lineage
      // reaches aspect first. The occurrence parent's lineage must not decide.
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([{ "?column?": 1 }]);
      mockCacheService.lineageOf.mockImplementation(async (uid: Uid) =>
        uid === "42"
          ? ["42", "333", "790229", "111", "193671", "790123", "2850"]
          : [uid, "193671", "790123", "2850"],
      );

      const result = await detector.detect("42");
      expect(mockCacheService.lineageOf).toHaveBeenCalledWith("42");
      if (result.kind !== "entity") throw new Error("expected an entity");
      expect(result.quintType).toBe(QuintessentialType.ASPECT);
    });

    it("types a quintessential root kind as itself", async () => {
      // role ⊂ aspect: the role root itself is a role, not an aspect
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([{ "?column?": 1 }]);
      mockCacheService.lineageOf.mockResolvedValue([
        "160170",
        "790229",
        "730000",
      ]);

      const result = await detector.detect("160170");
      if (result.kind !== "entity") throw new Error("expected an entity");
      expect(result.quintType).toBe(QuintessentialType.ROLE);
    });
  });

  describe("qualification fallback (1726)", () => {
    it("should detect individual aspect from qualification fact", async () => {
      mockGraphService.execQuery
        .mockResolvedValueOnce([]) // not a fact
        .mockResolvedValueOnce([]) // no supertype
        .mockResolvedValueOnce([]) // no classification
        .mockResolvedValueOnce([{ "1": 1 }]); // has qualification (1726)

      const result = await detector.detect("42");
      expect(result).toEqual({
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.ASPECT,
      });
    });
  });

  describe("# numbers (#28)", () => {
    it.each(["#34E-1", "#340E-2", "#12000", "#0", "#-101E-1"])(
      "detects %s as a value, like a stored 1726 value, with no query",
      async (uid) => {
        expect(await detector.detect(uid)).toEqual({
          kind: "entity",
          nature: EntityNature.INDIVIDUAL,
          quintType: QuintessentialType.ASPECT,
        });
        expect(mockGraphService.execQuery).not.toHaveBeenCalled();
        expect(mockCacheService.lineageOf).not.toHaveBeenCalled();
      },
    );

    it("natureOf answers a number as it answers a stored value, with no query", async () => {
      expect(await detector.natureOf("#34E-1")).toBe(EntityNature.INDIVIDUAL);
      expect(mockGraphService.execQuery).not.toHaveBeenCalled();
    });

    it("a # UID that isn't in the canonical form is no number", async () => {
      await expect(detector.detect("#007")).rejects.toThrow(
        "Cannot determine quintessential type for UID #007",
      );
      expect(await detector.natureOf("#1E+6")).toBeUndefined();
    });
  });

  describe("error case", () => {
    it("should throw when no fact, supertype, classification, or qualification found", async () => {
      mockGraphService.execQuery.mockResolvedValue([]);

      await expect(detector.detect("42")).rejects.toThrow(
        "Cannot determine quintessential type for UID 42",
      );
    });
  });
});
