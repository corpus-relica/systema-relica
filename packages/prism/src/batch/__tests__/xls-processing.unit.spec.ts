import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { BatchService, UidMap } from "../batch.service";
import { PostgresService } from "../../database/postgres.service";
import * as XLSX from "xlsx";

// Mock external dependencies
jest.mock("xlsx");
jest.mock("fs");
jest.mock("path");

describe("XLS Processing Unit Tests", () => {
  let service: BatchService;
  let configService: ConfigService;

  // Test data fixtures
  const mockUidMap: UidMap = {
    entityMappings: {},
    factMappings: {},
    nextFreeUid: 1000000000,
    nextFreeFactUid: 2000000000,
  };

  beforeEach(async () => {
    // Clear BEFORE module compile — the Configuration tests assert on
    // configService.get calls made in the BatchService constructor
    jest.clearAllMocks();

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
    configService = module.get<ConfigService>(ConfigService);
  });

  describe("Value Normalization", () => {
    it("should remove commas from UID and number columns", () => {
      // Use reflection to access private method for testing
      const normalizeValue = (service as any).normalizeValue.bind(service);

      expect(normalizeValue(0, "1,234")).toBe("1234");
      expect(normalizeValue(1, "1,234,567")).toBe("1234567");
      expect(normalizeValue(60, "1,146")).toBe("1146");
    });

    it("should keep commas in text columns", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      // Text columns are kept as written (#38)
      expect(normalizeValue(5, "Test, with, many, commas")).toBe(
        "Test, with, many, commas",
      );
      expect(normalizeValue(65, "Hello, World")).toBe("Hello, World");
    });

    it("should preserve commas in cardinality columns (44 and 45)", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      // Cardinality values like "1:1" or "1:n" should keep commas
      expect(normalizeValue(44, "1,n")).toBe("1,n");
      expect(normalizeValue(45, "1,1")).toBe("1,1");
      expect(normalizeValue(44, "0,n")).toBe("0,n");
    });

    it("should preserve commas in object name columns (101 and 201)", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      // Object names may contain comma-delimited triples
      expect(normalizeValue(101, "10,0,5")).toBe("10,0,5");
      expect(normalizeValue(201, "10,0,5")).toBe("10,0,5");
      expect(normalizeValue(101, "value1,value2,value3")).toBe(
        "value1,value2,value3",
      );
      expect(normalizeValue(201, "a,b,c,d")).toBe("a,b,c,d");
    });

    it("should format dates properly for date columns (9 and 10)", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      // Test JavaScript Date objects
      const testDate = new Date("2023-12-25T10:30:00Z");
      expect(normalizeValue(9, testDate)).toBe("2023-12-25");
      expect(normalizeValue(10, testDate)).toBe("2023-12-25");

      // Test Excel numeric dates (days since 1900-01-01)
      // Excel date 44927 = 2023-01-01
      expect(normalizeValue(9, 44927)).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(normalizeValue(10, 44927)).toMatch(/\d{4}-\d{2}-\d{2}/);
    });

    it("should not format dates for non-date columns", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      const testDate = new Date("2023-12-25T10:30:00Z");
      expect(normalizeValue(0, testDate)).toBe(testDate.toString());
      expect(normalizeValue(7, testDate)).toBe(testDate.toString());
      expect(normalizeValue(11, testDate)).toBe(testDate.toString());
    });

    it("should handle null and undefined values", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      expect(normalizeValue(0, null)).toBe("");
      expect(normalizeValue(0, undefined)).toBe("");
      // Date columns: empty cells must NOT become "null"/"undefined" strings
      expect(normalizeValue(9, null)).toBe("");
      expect(normalizeValue(10, undefined)).toBe("");
    });

    it("should convert numeric values to strings", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      expect(normalizeValue(0, 123)).toBe("123");
      expect(normalizeValue(0, 45.67)).toBe("45.67");
      expect(normalizeValue(0, 0)).toBe("0");
    });

    it("should handle Excel numeric date edge cases", () => {
      const normalizeValue = (service as any).normalizeValue.bind(service);

      // Small numbers should not be treated as dates
      expect(normalizeValue(9, 0)).toBe("0");
      expect(normalizeValue(9, 1)).toBe("1");

      // Large Excel dates
      expect(normalizeValue(9, 50000)).toMatch(/\d{4}-\d{2}-\d{2}/);
    });
  });

  describe("Date Formatting", () => {
    it("should format JavaScript Date objects correctly", () => {
      const formatDate = (service as any).formatDate.bind(service);

      const testDate = new Date("2023-12-25T15:30:00Z");
      expect(formatDate(testDate)).toBe("2023-12-25");

      const newYearDate = new Date("2024-01-01T00:00:00Z");
      expect(formatDate(newYearDate)).toBe("2024-01-01");
    });

    it("should convert Excel numeric dates", () => {
      const formatDate = (service as any).formatDate.bind(service);

      // Test known Excel date values
      // Note: Excel dates start from 1900-01-01 with some quirks
      const excelDate = 44927; // Should be around 2023-01-01
      const result = formatDate(excelDate);
      expect(result).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(result.length).toBe(10);
    });

    it("should handle non-date numeric values", () => {
      const formatDate = (service as any).formatDate.bind(service);

      expect(formatDate(0)).toBe("0");
      expect(formatDate(1)).toBe("1");
      expect(formatDate(-1)).toBe("-1");
    });

    it("should convert other types to strings", () => {
      const formatDate = (service as any).formatDate.bind(service);

      expect(formatDate("2023-01-01")).toBe("2023-01-01");
      expect(formatDate("")).toBe("");
      // Empty cells stay empty — not literal "null"/"undefined" strings
      expect(formatDate(null)).toBe("");
      expect(formatDate(undefined)).toBe("");
    });

    it("should handle Excel date conversion errors gracefully", () => {
      const formatDate = (service as any).formatDate.bind(service);

      // Mock a scenario where date conversion fails
      const originalDateConstructor = global.Date;
      global.Date = jest.fn(() => {
        throw new Error("Invalid date");
      }) as any;

      expect(formatDate(44927)).toBe("44927");

      // Restore original Date constructor
      global.Date = originalDateConstructor;
    });
  });

  describe("Comma Removal", () => {
    it("should remove all commas from strings", () => {
      const removeCommas = (service as any).removeCommas.bind(service);

      expect(removeCommas("Hello, World")).toBe("Hello World");
      expect(removeCommas("1,234,567.89")).toBe("1234567.89");
      expect(removeCommas(",,,")).toBe("");
      expect(removeCommas("No commas here")).toBe("No commas here");
    });

    it("should handle empty and null values", () => {
      const removeCommas = (service as any).removeCommas.bind(service);

      expect(removeCommas("")).toBe("");
      expect(removeCommas(null)).toBe("");
      expect(removeCommas(undefined)).toBe("");
    });
  });

  describe("Long Parsing", () => {
    it("should parse valid numeric strings", () => {
      const tryParseLong = (service as any).tryParseLong.bind(service);

      expect(tryParseLong("123")).toBe(123);
      expect(tryParseLong("0")).toBe(0);
      expect(tryParseLong("-456")).toBe(-456);
      expect(tryParseLong("1234567890")).toBe(1234567890);
    });

    it("should parse numeric strings with commas", () => {
      const tryParseLong = (service as any).tryParseLong.bind(service);

      expect(tryParseLong("1,234")).toBe(1234);
      expect(tryParseLong("1,234,567")).toBe(1234567);
      expect(tryParseLong("999,999,999")).toBe(999999999);
    });

    it("should return null for invalid numeric strings", () => {
      const tryParseLong = (service as any).tryParseLong.bind(service);

      expect(tryParseLong("abc")).toBeNull();
      expect(tryParseLong("12.34")).toBe(12); // parseInt behavior
      expect(tryParseLong("")).toBeNull();
      expect(tryParseLong("not a number")).toBeNull();
    });

    it("should handle edge cases", () => {
      const tryParseLong = (service as any).tryParseLong.bind(service);

      expect(tryParseLong("000123")).toBe(123);
      expect(tryParseLong("+456")).toBe(456);
      expect(tryParseLong("  789  ")).toBe(789); // parseInt trims whitespace
    });
  });

  describe("Row Processing", () => {
    it("should skip empty rows", () => {
      const processRow = (service as any).processRow.bind(service);

      const [resultMap, resultRow] = processRow(mockUidMap, [], 1);
      expect(resultMap).toEqual(mockUidMap);
      expect(resultRow).toBeNull();
    });

    it("should skip blank rows", () => {
      const processRow = (service as any).processRow.bind(service);

      const blankRow = ["", null, undefined, "  ", ""];
      const [resultMap, resultRow] = processRow(mockUidMap, blankRow, 1);
      expect(resultMap).toEqual(mockUidMap);
      expect(resultRow).toBeNull();
    });

    it("should process valid rows with normalization", () => {
      const processRow = (service as any).processRow.bind(service);

      const columnIds = Array.from({ length: 11 }, (_, i) => String(i));
      const testRow = [
        "Value1",
        "1234", // fact_uid
        "5678", // lh_obj_uid
        "Value3",
        "Value4",
        "Value5",
        "Value6",
        "Value7",
        "Value8",
        new Date("2023-01-01"), // date column 9 (effective_from)
        new Date("2023-12-31"), // date column 10 (latest_update)
      ];

      const [_resultMap, resultRow] = processRow(
        mockUidMap,
        testRow,
        1,
        columnIds,
      );

      expect(resultRow).not.toBeNull();
      expect(resultRow[0]).toBe("Value1");
      expect(resultRow[9]).toBe("2023-01-01");
      expect(resultRow[10]).toBe("2023-12-31");
    });

    it("should normalize values with commas", () => {
      const processRow = (service as any).processRow.bind(service);

      const columnIds = ["0", "1", "2", "3"];
      const testRow = ["Hello, World", "1,234", "5,678", "Test, Value"];

      const [_resultMap, resultRow] = processRow(
        mockUidMap,
        testRow,
        1,
        columnIds,
      );

      expect(resultRow).not.toBeNull();
      // Column 0 (sequence) is a number column, so it loses its commas;
      // column 3 (relation name) is text and keeps them (#38)
      expect(resultRow[0]).toBe("Hello World");
      expect(resultRow[1]).toBe("1234");
      expect(resultRow[2]).toBe("5678");
      expect(resultRow[3]).toBe("Test, Value");
    });
  });

  describe("Error Handling", () => {
    it("should handle row processing errors gracefully", () => {
      const processRow = (service as any).processRow.bind(service);

      // Mock normalizeValue to throw an error
      const originalNormalizeValue = (service as any).normalizeValue;
      (service as any).normalizeValue = jest.fn(() => {
        throw new Error("Normalization error");
      });

      const testRow = ["test", "data"];
      expect(() => {
        processRow(mockUidMap, testRow, 1);
      }).not.toThrow(); // Should handle errors gracefully

      // Restore original method
      (service as any).normalizeValue = originalNormalizeValue;
    });
  });

  describe("Configuration", () => {
    it("should use correct default UID configuration", () => {
      expect(configService.get).toHaveBeenCalledWith(
        "PRISM_MIN_FREE_UID",
        1000000000,
      );
      expect(configService.get).toHaveBeenCalledWith(
        "PRISM_MIN_FREE_FACT_UID",
        2000000000,
      );
      expect(configService.get).toHaveBeenCalledWith(
        "PRISM_MAX_TEMP_UID",
        1000,
      );
    });

    it("should initialize with correct UID configuration", () => {
      const uidConfig = (service as any).uidConfig;

      expect(uidConfig.minFreeUid).toBe(1000000000);
      expect(uidConfig.minFreeFactUid).toBe(2000000000);
      expect(uidConfig.maxTempUid).toBe(1000);
    });
  });

  describe("Integration with External Libraries", () => {
    it("should handle XLSX parsing errors gracefully", () => {
      const mockedXLSX = XLSX as jest.Mocked<typeof XLSX>;

      // Test that service can handle XLSX errors if they occur
      // This is more of a contract test to ensure the service structure
      expect(mockedXLSX).toBeDefined();
    });
  });

  describe("Formula Resolution", () => {
    it("should resolve absolute cell references like =$H$401", () => {
      // This tests the regex pattern matching for absolute references
      const pattern = /^\$?([A-Z]+)\$?([0-9]+)$/;

      // Test absolute references
      expect("$H$401".match(pattern)).toBeTruthy();
      expect("$H$401".match(pattern)?.[1]).toBe("H");
      expect("$H$401".match(pattern)?.[2]).toBe("401");

      // Test mixed references
      expect("$H401".match(pattern)).toBeTruthy();
      expect("H$401".match(pattern)).toBeTruthy();

      // Test relative references (should still work)
      expect("H401".match(pattern)).toBeTruthy();
      expect("H401".match(pattern)?.[1]).toBe("H");
      expect("H401".match(pattern)?.[2]).toBe("401");

      // Test multi-letter columns
      expect("$AB$100".match(pattern)).toBeTruthy();
      expect("$AB$100".match(pattern)?.[1]).toBe("AB");
      expect("$AB$100".match(pattern)?.[2]).toBe("100");
    });

    it("should not match complex formulas", () => {
      const pattern = /^\$?([A-Z]+)\$?([0-9]+)$/;

      // These should NOT match (they're not simple cell references)
      expect("SUM(A1:A10)".match(pattern)).toBeNull();
      expect("A1+B1".match(pattern)).toBeNull();
      expect("IF(A1>0,A1,0)".match(pattern)).toBeNull();
    });

    it("should correctly construct cell address from absolute references", () => {
      const formula = "$H$401";
      const match = formula.match(/^\$?([A-Z]+)\$?([0-9]+)$/);

      expect(match).toBeTruthy();
      if (match) {
        const cellAddr = match[1] + match[2];
        expect(cellAddr).toBe("H401");
      }
    });
  });
});
