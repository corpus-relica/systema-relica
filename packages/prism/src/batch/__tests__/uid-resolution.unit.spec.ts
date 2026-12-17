import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { BatchService, SeedRowRefusedError, UidMap } from "../batch.service";
import { PostgresService } from "../../database/postgres.service";

describe("UID Resolution Unit Tests", () => {
  let service: BatchService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BatchService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue: any) => {
              const config = {
                PRISM_MIN_FREE_UID: 1000000000,
                PRISM_MIN_FREE_FACT_UID: 2000000000,
                PRISM_MAX_TEMP_UID: 1000,
              };
              return config[key] || defaultValue;
            }),
          },
        },
        {
          provide: PostgresService,
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<BatchService>(BatchService);

    jest.clearAllMocks();
  });

  describe("Temporary UID Detection", () => {
    it("should identify temporary UIDs below maxTempUid threshold", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Row with temp UID in fact_uid position (index 1)
      const row = ["value0", "123", ""];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.factMappings[123]).toBe(2000000000); // Fact UID mapped
      expect(resultRow[1]).toBe("2000000000");
      expect(resultMap.nextFreeFactUid).toBe(2000000001);
    });

    it("should not modify UIDs above maxTempUid threshold", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Row with permanent UID (above threshold)
      const row = ["value0", "1000000500", ""];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.factMappings[1000000500]).toBeUndefined();
      expect(resultRow[1]).toBe("1000000500"); // Unchanged
      expect(resultMap.nextFreeUid).toBe(1000000000); // Unchanged
      expect(resultMap.nextFreeFactUid).toBe(2000000000); // Unchanged
    });
  });

  describe("UID Column Mapping", () => {
    it("should map fact UIDs to nextFreeFactUid range", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Fact UID is at index 1
      const row = ["value0", "100", ""];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.factMappings[100]).toBe(2000000000);
      expect(resultRow[1]).toBe("2000000000");
      expect(resultMap.nextFreeFactUid).toBe(2000000001);
      expect(resultMap.nextFreeUid).toBe(1000000000); // Unchanged
    });

    it("should map object UIDs to nextFreeUid range", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Object UID is at index 2 (lh_obj_uid)
      const row = ["value0", "", "200", Array(13).fill(""), ""];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.entityMappings[200]).toBe(1000000000);
      expect(resultRow[2]).toBe("1000000000");
      expect(resultMap.nextFreeUid).toBe(1000000001);
      expect(resultMap.nextFreeFactUid).toBe(2000000000); // Unchanged
    });

    it("should handle rh_obj_uid column (index 15)", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Create row with temp UID at index 15 (rh_obj_uid)
      const row = Array(16).fill("");
      row[15] = "300";

      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.entityMappings[300]).toBe(1000000000);
      expect(resultRow[15]).toBe("1000000000");
      expect(resultMap.nextFreeUid).toBe(1000000001);
    });

    it("should handle rel_type_uid column (index 60)", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Create row with temp UID at index 60 (rel_type_uid)
      const row = Array(61).fill("");
      row[60] = "400";

      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.entityMappings[400]).toBe(1000000000);
      expect(resultRow[60]).toBe("1000000000");
      expect(resultMap.nextFreeUid).toBe(1000000001);
    });

    it("should handle collection_uid column (index 50)", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row = Array(51).fill("");
      row[50] = "500";

      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.entityMappings[500]).toBe(1000000000);
      expect(resultRow[50]).toBe("1000000000");
      expect(resultMap.nextFreeUid).toBe(1000000001);
    });
  });

  describe("UID Mapping Reuse", () => {
    it("should reuse existing UID mappings", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: { 123: 1000000005 },
        factMappings: {},
        nextFreeUid: 1000000010,
        nextFreeFactUid: 2000000010,
      };

      // Row with already-mapped temp UID in entity column
      const row = ["value0", "", "123"];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.entityMappings[123]).toBe(1000000005); // Unchanged
      expect(resultRow[2]).toBe("1000000005");
      expect(resultMap.nextFreeUid).toBe(1000000010); // Unchanged
      expect(resultMap.nextFreeFactUid).toBe(2000000010); // Unchanged
    });

    it("should handle multiple temp UIDs in same row", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Row with multiple temp UIDs
      const row = Array(61).fill("");
      row[1] = "100"; // fact_uid
      row[2] = "200"; // lh_obj_uid
      row[15] = "300"; // rh_obj_uid
      row[60] = "400"; // rel_type_uid

      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      // Fact UID gets fact UID range
      expect(resultMap.factMappings[100]).toBe(2000000000);
      expect(resultRow[1]).toBe("2000000000");

      // Object UIDs get object UID range
      expect(resultMap.entityMappings[200]).toBe(1000000000);
      expect(resultRow[2]).toBe("1000000000");
      expect(resultMap.entityMappings[300]).toBe(1000000001);
      expect(resultRow[15]).toBe("1000000001");
      expect(resultMap.entityMappings[400]).toBe(1000000002);
      expect(resultRow[60]).toBe("1000000002");

      // Counters incremented correctly
      expect(resultMap.nextFreeFactUid).toBe(2000000001);
      expect(resultMap.nextFreeUid).toBe(1000000003);
    });

    it("should mix new and existing mappings", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: { 200: 1000000005 },
        factMappings: { 100: 2000000005 },
        nextFreeUid: 1000000010,
        nextFreeFactUid: 2000000010,
      };

      const row = Array(61).fill("");
      row[1] = "100"; // existing fact mapping
      row[2] = "200"; // existing object mapping
      row[15] = "300"; // new object UID

      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      // Existing mappings reused
      expect(resultRow[1]).toBe("2000000005");
      expect(resultRow[2]).toBe("1000000005");

      // New mapping created
      expect(resultMap.entityMappings[300]).toBe(1000000010);
      expect(resultRow[15]).toBe("1000000010");

      // Only object UID counter incremented
      expect(resultMap.nextFreeUid).toBe(1000000011);
      expect(resultMap.nextFreeFactUid).toBe(2000000010); // Unchanged
    });
  });

  describe("UID Parsing and Validation", () => {
    it("refuses a UID cell that is neither a temp, a UID nor a # number (#34)", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      for (const cell of ["not-a-number", "12abc", "1.5", "007", "+5"]) {
        expect(() => resolveTempUids(uidMap, ["value0", cell, ""], 7)).toThrow(
          SeedRowRefusedError,
        );
      }
      expect(() => resolveTempUids(uidMap, ["value0", "abc", ""], 7)).toThrow(
        /row 7, column 1: "abc" is not a UID/,
      );
    });

    it("checks the validity context, language and left context columns without mapping them (#34)", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const [, row] = resolveTempUids(uidMap, { "69": "910036", "19": "" });
      expect(row["69"]).toBe("910036");
      for (const col of ["19", "69", "71"]) {
        expect(() => resolveTempUids(uidMap, { [col]: "English" })).toThrow(
          new RegExp(`column ${col}: "English" is not a UID`),
        );
        expect(() => resolveTempUids(uidMap, { [col]: "0" })).toThrow(
          SeedRowRefusedError,
        );
      }
    });

    it("should handle numeric strings with commas", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Row with comma-formatted temp UID
      const row = ["value0", "1,23", ""]; // "123" with comma
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap.factMappings[123]).toBe(2000000000);
      expect(resultRow[1]).toBe("2000000000");
    });

    it("refuses 0 in every UID column and maps negative temps", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // 0 is no UID and no temp (#34): Gellish gives it no meaning, and
      // no collection is an empty cell
      for (const col of ["1", "2", "15", "50", "60", "66", "67"]) {
        expect(() => resolveTempUids(uidMap, { [col]: "0" })).toThrow(
          new RegExp(`column ${col}: "0" is not a UID: leave the cell empty`),
        );
      }
      expect(() => resolveTempUids(uidMap, { "50": "-0" })).toThrow(
        SeedRowRefusedError,
      );
      const [resultMap, emptyRow] = resolveTempUids(uidMap, { "50": "" });
      expect(emptyRow["50"]).toBe("");
      expect(Object.keys(resultMap.entityMappings)).toHaveLength(0);

      // Negative UID is a temp too (sign = collision-proof temp marker, #939)
      const row2 = ["value0", "-939001", ""];
      const [resultMap2, resultRow2] = resolveTempUids(resultMap, row2);

      expect(resultMap2.factMappings[-939001]).toBe(2000000000);
      expect(resultRow2[1]).toBe("2000000000");
    });

    it("should handle boundary values at maxTempUid", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Test exactly at maxTempUid boundary (999 < 1000, 1000 >= 1000)
      const row1 = ["value0", "999", ""];
      const [resultMap1, resultRow1] = resolveTempUids(uidMap, row1);
      expect(resultMap1.factMappings[999]).toBe(2000000000);
      expect(resultRow1[1]).toBe("2000000000");

      const row2 = ["value0", "1000", ""];
      const [resultMap2, resultRow2] = resolveTempUids(resultMap1, row2);
      expect(resultMap2.factMappings[1000]).toBeUndefined();
      expect(resultRow2[1]).toBe("1000"); // Unchanged
    });
  });

  describe("Negative Temp UIDs (#939)", () => {
    const freshMap = (): UidMap => ({
      entityMappings: {},
      factMappings: {},
      nextFreeUid: 1000000000,
      nextFreeFactUid: 2000000000,
    });

    it("should map negative temps in entity and fact UID columns", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      // col 1 = fact uid, col 2 = lh entity uid
      const row = ["value0", "-939001", "-939002"];
      const [resultMap, resultRow] = resolveTempUids(freshMap(), row);

      expect(resultMap.factMappings[-939001]).toBe(2000000000);
      expect(resultRow[1]).toBe("2000000000");
      expect(resultMap.entityMappings[-939002]).toBe(1000000000);
      expect(resultRow[2]).toBe("1000000000");
    });

    it("should reuse a negative temp's mapping across rows", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const row1 = ["value0", "", "-939005"];
      const [map1] = resolveTempUids(freshMap(), row1);
      expect(map1.entityMappings[-939005]).toBe(1000000000);

      // Same temp in the rh entity column (15) of a later row
      const row2: Record<string, string> = { "15": "-939005" };
      const [map2, resultRow2] = resolveTempUids(map1, row2);
      expect(map2.entityMappings[-939005]).toBe(1000000000);
      expect(resultRow2["15"]).toBe("1000000000");
      expect(map2.nextFreeUid).toBe(1000000001); // no extra allocation
    });

    it("should let positive and negative temps coexist without key collision", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      // 42 and -42 in entity columns of one row (lh=2, rh=15)
      const row: Record<string, string> = { "2": "42", "15": "-42" };
      const [resultMap, resultRow] = resolveTempUids(freshMap(), row);

      expect(resultMap.entityMappings[42]).toBe(1000000000);
      expect(resultMap.entityMappings[-42]).toBe(1000000001);
      expect(resultRow["2"]).toBe("1000000000");
      expect(resultRow["15"]).toBe("1000000001");
    });
  });

  describe("Row Bounds Handling", () => {
    it("should handle rows shorter than UID column indices", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Short row that doesn't reach rel_type_uid column (60)
      const row = ["value0", "123", "456"];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      // Should still process available columns
      expect(resultMap.factMappings[123]).toBe(2000000000);
      expect(resultMap.entityMappings[456]).toBe(1000000000);
      expect(resultRow[1]).toBe("2000000000");
      expect(resultRow[2]).toBe("1000000000");
    });

    it("should handle empty rows gracefully", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row: string[] = [];
      const [resultMap, resultRow] = resolveTempUids(uidMap, row);

      expect(resultMap).toEqual(uidMap); // Unchanged
      expect(resultRow).toEqual({}); // Empty array spreads to empty object
    });
  });

  describe("UID Map State Management", () => {
    it("should not mutate original UID map", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const originalUidMap: UidMap = {
        entityMappings: { 50: 1000000050 },
        factMappings: {},
        nextFreeUid: 1000000100,
        nextFreeFactUid: 2000000100,
      };

      const row = ["value0", "123", ""];
      const [resultMap, _resultRow] = resolveTempUids(originalUidMap, row);

      // Original map should be unchanged
      expect(originalUidMap.entityMappings).toEqual({ 50: 1000000050 });
      expect(originalUidMap.nextFreeUid).toBe(1000000100);
      expect(originalUidMap.nextFreeFactUid).toBe(2000000100);

      // Result map should have new mappings
      expect(resultMap.factMappings[123]).toBe(2000000100);
      expect(resultMap.nextFreeFactUid).toBe(2000000101);
    });

    it("should preserve existing mappings in result", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);

      const uidMap: UidMap = {
        entityMappings: { 50: 1000000050 },
        factMappings: { 75: 2000000075 },
        nextFreeUid: 1000000100,
        nextFreeFactUid: 2000000100,
      };

      const row = ["value0", "123", ""];
      const [resultMap, _resultRow] = resolveTempUids(uidMap, row);

      // Existing mappings preserved
      expect(resultMap.entityMappings[50]).toBe(1000000050);
      expect(resultMap.factMappings[75]).toBe(2000000075);

      // New mapping added
      expect(resultMap.factMappings[123]).toBe(2000000100);
    });
  });

  describe("Logging and Debug Information", () => {
    it("should log UID mappings for debugging", () => {
      const resolveTempUids = (service as any).resolveTempUids.bind(service);
      const consoleSpy = jest.spyOn(console, "log").mockImplementation();

      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row = ["value0", "123", ""];
      resolveTempUids(uidMap, row);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Mapping temp UID 123"),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("to permanent UID 2000000000"),
      );

      consoleSpy.mockRestore();
    });
  });
});
