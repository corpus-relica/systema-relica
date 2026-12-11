import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { BatchService, SeedLoadError, UidMap } from "../batch.service";
import { SEED_REQUIRED_COLUMNS } from "../seed-columns";
import { PostgresService } from "../../database/postgres.service";
import * as fs from "fs";
import * as XLSX from "xlsx";

// Mock fs and XLSX modules
jest.mock("fs");
jest.mock("xlsx");

const mockedFs = fs as jest.Mocked<typeof fs>;
const mockedXLSX = {
  readFile: jest.fn(),
  utils: {
    sheet_to_json: jest.fn(),
  },
} as any;

// Assign mocked functions to the module
Object.assign(XLSX, mockedXLSX);

/**
 * A mocked sheet as sheet_to_json gives it: a header row, the column IDs
 * (every column a seed file needs, #15), a description row, then one row
 * per object of cells by column ID.
 */
function seedSheet(rows: Record<string, string>[]): string[][] {
  const header = SEED_REQUIRED_COLUMNS.map((c) => `column ${c}`);
  return [
    header,
    [...SEED_REQUIRED_COLUMNS],
    header,
    ...rows.map((row) => SEED_REQUIRED_COLUMNS.map((c) => row[c] ?? "")),
  ];
}

/** A fact row's cells: fact, left object, relation and right object */
const factCells = (fact: string, lh: string): Record<string, string> => ({
  "1": fact,
  "2": lh,
  "60": "1146",
  "15": "730044",
});

describe("BatchService", () => {
  let service: BatchService;
  let configService: ConfigService;
  let module: TestingModule;

  const mockConfig = {
    PRISM_MIN_FREE_UID: 1000000000,
    PRISM_MIN_FREE_FACT_UID: 2000000000,
    PRISM_MAX_TEMP_UID: 1000,
    PRISM_SEED_XLS_DIR: "/test/seed_xls",
    PRISM_CSV_OUTPUT_DIR: "/test/seed_csv",
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const mockConfigService = {
      get: jest.fn(
        (key: string, defaultValue?: any) => mockConfig[key] || defaultValue,
      ),
    };

    const mockPostgresService = {
      query: jest.fn(),
      getClient: jest.fn(),
      healthCheck: jest.fn().mockResolvedValue(true),
      isDatabaseEmpty: jest.fn().mockResolvedValue(true),
      clearDatabase: jest.fn().mockResolvedValue(undefined),
    };

    module = await Test.createTestingModule({
      providers: [
        BatchService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
        {
          provide: PostgresService,
          useValue: mockPostgresService,
        },
      ],
    }).compile();

    service = module.get<BatchService>(BatchService);
    configService = module.get<ConfigService>(ConfigService);
  });

  afterEach(async () => {
    if (module) {
      await module.close();
    }
  });

  describe("Initialization", () => {
    it("should be defined", () => {
      expect(service).toBeDefined();
    });

    it("should load UID configuration from config service", () => {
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
  });

  describe("UID Resolution", () => {
    it("should resolve temporary UIDs correctly", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Create a test row with temporary UIDs
      const row: Record<string, string> = {
        "0": "column0", // regular column
        "1": "500", // fact UID (temporary)
        "2": "250", // left object UID (temporary)
        "3": "column3", // regular column
        "4": "column4", // regular column
        "5": "column5", // regular column
        "6": "column6", // regular column
        "7": "column7", // regular column
        "8": "column8", // regular column
        "9": "column9", // regular column
        "10": "column10", // regular column
        "11": "column11", // regular column
        "12": "column12", // regular column
        "13": "column13", // regular column
        "14": "column14", // regular column
        "15": "300", // right object UID (temporary)
        "60": "150", // relation type UID (temporary)
      };

      const [updatedMap, resolvedRow] = service["resolveTempUids"](uidMap, row);

      // Check that temporary UIDs were mapped
      expect(updatedMap.factMappings[500]).toBe(2000000000); // fact UID
      expect(updatedMap.entityMappings[250]).toBe(1000000000); // left object UID
      expect(updatedMap.entityMappings[300]).toBe(1000000001); // right object UID
      expect(updatedMap.entityMappings[150]).toBe(1000000002); // relation type UID

      // Check that row was updated with permanent UIDs
      expect(resolvedRow["1"]).toBe("2000000000"); // fact UID
      expect(resolvedRow["2"]).toBe("1000000000"); // left object UID
      expect(resolvedRow["15"]).toBe("1000000001"); // right object UID
      expect(resolvedRow["60"]).toBe("1000000002"); // relation type UID

      // Check that non-UID columns remain unchanged
      expect(resolvedRow["0"]).toBe("column0");
      expect(resolvedRow["3"]).toBe("column3");
    });

    it("should reuse existing UID mappings", () => {
      const uidMap: UidMap = {
        entityMappings: { 500: 1000000500 },
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row: Record<string, string> = {
        "0": "column0",
        "1": "600", // new temp UID
        "2": "500", // already mapped
      };

      const [updatedMap, resolvedRow] = service["resolveTempUids"](uidMap, row);

      expect(resolvedRow["2"]).toBe("1000000500"); // reused mapping
      expect(updatedMap.factMappings[600]).toBe(2000000000); // new fact UID mapping
      expect(resolvedRow["1"]).toBe("2000000000");
    });

    it("should not modify non-temporary UIDs", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row: Record<string, string> = {
        "0": "column0",
        "1": "2000000001", // permanent UID
        "2": "1000000001", // permanent UID
      };

      const [updatedMap, resolvedRow] = service["resolveTempUids"](uidMap, row);

      expect(resolvedRow["1"]).toBe("2000000001"); // unchanged
      expect(resolvedRow["2"]).toBe("1000000001"); // unchanged
      expect(Object.keys(updatedMap.entityMappings)).toHaveLength(0);
      expect(Object.keys(updatedMap.factMappings)).toHaveLength(0);
    });

    it("should remap temporary collection_uid values using entity UID mapping", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const row: Record<string, string> = {
        "1": "123", // temp fact_uid
        "50": "500", // temp collection_uid
      };

      const [updatedMap, resolvedRow] = service["resolveTempUids"](uidMap, row);

      expect(updatedMap.factMappings[123]).toBe(2000000000);
      expect(updatedMap.entityMappings[500]).toBe(1000000000);
      expect(resolvedRow["1"]).toBe("2000000000");
      expect(resolvedRow["50"]).toBe("1000000000");
    });
  });

  describe("Value Normalization", () => {
    it("should remove commas from UID and number columns", () => {
      // A number cell read with raw: false arrives with its thousands
      // separators; the UID and number columns drop them (#38)
      for (const col of [0, 1, 2, 15, 19, 50, 60, 66, 67, 69, 71]) {
        expect(service["normalizeValue"](col, "1,005,738")).toBe("1005738");
      }
    });

    it("should keep commas in every text column", () => {
      // partial definition, relation name, unit name, author, reference,
      // remarks, context names, language, collection name (#38)
      const text = "A physical object designed to mix, puree, or emulsify food";
      for (const col of [3, 7, 12, 13, 14, 16, 18, 54, 65, 68]) {
        expect(service["normalizeValue"](col, text)).toBe(text);
      }
      // a number-like value in a text column is text too
      expect(service["normalizeValue"](65, "1,005,738")).toBe("1,005,738");
    });

    it("should keep commas in the full definition and object name columns", () => {
      expect(service["normalizeValue"](4, "a, b")).toBe("a, b");
      expect(service["normalizeValue"](4, '{"dsl":"x, y"}')).toBe(
        '{"dsl":"x, y"}',
      );
      expect(service["normalizeValue"](101, "a, b")).toBe("a, b");
      expect(service["normalizeValue"](201, "a, b")).toBe("a, b");
    });

    it("should format dates in columns 9 and 10", () => {
      const testDate = new Date("2023-01-15T10:30:00Z");

      const result9 = service["normalizeValue"](9, testDate);
      const result10 = service["normalizeValue"](10, testDate);

      expect(result9).toBe("2023-01-15");
      expect(result10).toBe("2023-01-15");
    });

    it("should handle Excel numeric dates", () => {
      // Excel date number for 2023-01-15
      const excelDate = 44941; // Days since 1900-01-01

      const result = service["normalizeValue"](9, excelDate);
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/); // Should be YYYY-MM-DD format
    });

    it("should preserve commas in cardinality columns 44 and 45", () => {
      // Cardinality values should keep their commas
      expect(service["normalizeValue"](44, "1,1")).toBe("1,1");
      expect(service["normalizeValue"](45, "0,n")).toBe("0,n");
      expect(service["normalizeValue"](44, "1,n")).toBe("1,n");
      expect(service["normalizeValue"](45, "0,1")).toBe("0,1");
    });

    it("should convert other values to strings", () => {
      expect(service["normalizeValue"](0, 123)).toBe("123");
      expect(service["normalizeValue"](0, null)).toBe("");
      expect(service["normalizeValue"](0, undefined)).toBe("");
    });
  });

  describe("Row Processing", () => {
    it("should process valid rows correctly", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const rowData = ["col1", "500", "250", "col4"]; // Contains temp UIDs
      const columnIds = ["0", "1", "2", "3"];

      const [_updatedMap, processedRow] = service["processRow"](
        uidMap,
        rowData,
        1,
        columnIds,
      );

      expect(processedRow).not.toBeNull();
      expect(processedRow[0]).toBe("col1");
      expect(processedRow[1]).toBe("2000000000"); // fact UID resolved
      expect(processedRow[2]).toBe("1000000000"); // object UID resolved
    });

    it("should skip empty rows", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const columnIds: string[] = [];
      const [updatedMap, processedRow] = service["processRow"](
        uidMap,
        [],
        1,
        columnIds,
      );

      expect(processedRow).toBeNull();
      expect(updatedMap).toEqual(uidMap); // unchanged
    });

    it("should skip blank rows", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      const blankRows = [
        ["", "", ""],
        [null, null, null],
        [undefined, undefined, undefined],
        ["  ", "  ", "  "],
      ];

      const columnIds = ["0", "1", "2"];
      blankRows.forEach((rowData, index) => {
        const [, processedRow] = service["processRow"](
          uidMap,
          rowData,
          index,
          columnIds,
        );
        expect(processedRow).toBeNull();
      });
    });

    it("should handle row processing errors gracefully", () => {
      const uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: 1000000000,
        nextFreeFactUid: 2000000000,
      };

      // Mock an error in normalization by providing problematic data
      const problematicRow = [
        {
          toString: () => {
            throw new Error("Cannot convert");
          },
        },
      ];
      const columnIds = ["0"];

      const [updatedMap, processedRow] = service["processRow"](
        uidMap,
        problematicRow,
        1,
        columnIds,
      );

      // The error is handled gracefully, returning empty string for the problematic value
      expect(processedRow).toEqual([""]);
      expect(updatedMap).toEqual(uidMap); // unchanged
    });
  });

  describe("Seed Directory Processing", () => {
    beforeEach(() => {
      // Setup default fs mocks
      mockedFs.existsSync.mockReturnValue(true);
      mockedFs.readdirSync.mockReturnValue([
        "test1.xls",
        "test2.xlsx",
        "ignore.txt",
      ] as any);
      mockedFs.mkdirSync.mockReturnValue(undefined);
      mockedFs.writeFileSync.mockReturnValue(undefined);

      // Setup default XLSX mocks
      const mockWorkbook = {
        SheetNames: ["Sheet1"],
        Sheets: {
          Sheet1: {},
        },
      };
      mockedXLSX.readFile.mockReturnValue(mockWorkbook);
      // UID cells (columns 1 and 2) hold temps or UIDs (#34)
      mockedXLSX.utils.sheet_to_json.mockReturnValue(
        seedSheet([factCells("101", "730000"), factCells("102", "730044")]),
      );
    });

    it("should find and process XLS files", () => {
      const result = service.processSeedDirectory();

      expect(mockedFs.existsSync).toHaveBeenCalledWith("/test/seed_xls");
      expect(mockedFs.readdirSync).toHaveBeenCalledWith("/test/seed_xls");
      expect(result).toHaveLength(2); // Only .xls and .xlsx files
      expect(result[0]).toContain("0.csv");
      expect(result[1]).toContain("1.csv");
    });

    it("should create CSV output directory if it does not exist", () => {
      mockedFs.existsSync
        .mockReturnValueOnce(true) // seed dir exists
        .mockReturnValueOnce(false); // csv dir does not exist

      service.processSeedDirectory();

      expect(mockedFs.mkdirSync).toHaveBeenCalledWith("/test/seed_csv", {
        recursive: true,
      });
    });

    it("should return empty array if seed directory does not exist", () => {
      mockedFs.existsSync.mockReturnValue(false);

      const result = service.processSeedDirectory();

      expect(result).toEqual([]);
      expect(mockedFs.readdirSync).not.toHaveBeenCalled();
    });

    it("should return empty array if no XLS files found", () => {
      mockedFs.readdirSync.mockReturnValue([
        "readme.txt",
        "config.json",
      ] as any);

      const result = service.processSeedDirectory();

      expect(result).toEqual([]);
    });

    it("fails the run naming every file that can't be read (#15)", () => {
      mockedXLSX.readFile.mockImplementation(() => {
        throw new Error("File read error");
      });

      let refusal: unknown;
      try {
        service.processSeedDirectory();
      } catch (error) {
        refusal = error;
      }
      expect(refusal).toBeInstanceOf(SeedLoadError);
      const message = (refusal as Error).message;
      expect(message).toContain(
        "Seed file test1.xls: the file can't be read (File read error)",
      );
      expect(message).toContain("Seed file test2.xlsx");
    });

    it("fails the run naming a file with no data rows (#15)", () => {
      mockedXLSX.utils.sheet_to_json.mockReturnValue([
        ["col1", "col2"], // Only header rows, no data
        ["1", "2"],
      ]);

      expect(() => service.processSeedDirectory()).toThrow(
        /Seed file test1\.xls: the file has no data rows/,
      );
    });

    it("should allocate non-overlapping permanent UIDs when two files use the same temp UID (#790)", () => {
      // Both files use temp fact UID 100 (col "1") and temp entity UID 500
      // (col "2") — file-local identifiers naming DIFFERENT entities.
      const sheetRows = seedSheet([factCells("100", "500")]);
      mockedXLSX.utils.sheet_to_json
        .mockReturnValueOnce(sheetRows)
        .mockReturnValueOnce(sheetRows);

      const writtenCsvs: string[] = [];
      mockedFs.writeFileSync.mockImplementation((_path: any, content: any) => {
        writtenCsvs.push(String(content));
      });

      const result = service.processSeedDirectory();

      expect(result).toHaveLength(2);
      expect(writtenCsvs).toHaveLength(2);

      // The fact (column 1) and left object (column 2) of the data line
      const cells = (csv: string) => {
        const [ids, data] = csv
          .split("\n")
          .map((line) => line.split(",").map((c) => c.replace(/"/g, "")));
        return [data[ids.indexOf("1")], data[ids.indexOf("2")]];
      };

      const [factA, entityA] = cells(writtenCsvs[0]);
      const [factB, entityB] = cells(writtenCsvs[1]);

      // First file allocates from the configured minimums
      expect(entityA).toBe("1000000000");
      expect(factA).toBe("2000000000");

      // Second file continues the counters — no collision with file one
      expect(entityB).toBe("1000000001");
      expect(factB).toBe("2000000001");
      expect(entityB).not.toBe(entityA);
      expect(factB).not.toBe(factA);
    });

    it("should fail the whole seed run on an unresolvable full_definition token", () => {
      // A method-definition row with a token referencing a temp UID that
      // no row of this file introduced
      mockedXLSX.utils.sheet_to_json.mockReturnValue([
        ["header"],
        ["1", "2", "4", "60", "201"], // column IDs
        ["header"],
        [
          "100", // fact_uid (temp)
          "601", // lh_obj_uid (temp, the method entity)
          '{"dsl": "let $x = @{999}"}', // full_definition with unknown token
          "1225",
          "Relica method definition",
        ],
      ]);

      expect(() => service.processSeedDirectory()).toThrow(
        /Unresolvable token @\{999\}/,
      );
    });

    it("should process seed files in sorted order for deterministic allocation", () => {
      mockedFs.readdirSync.mockReturnValue([
        "199_second.xls",
        "099_first.xlsx",
      ] as any);

      service.processSeedDirectory();

      const processedPaths = mockedXLSX.readFile.mock.calls.map(
        (c: any[]) => c[0],
      );
      expect(processedPaths[0]).toContain("099_first.xlsx");
      expect(processedPaths[1]).toContain("199_second.xls");
    });
  });

  describe("Seeding guard (#1374)", () => {
    let error: jest.SpyInstance;
    let log: jest.SpyInstance;

    beforeEach(() => {
      error = jest.spyOn(console, "error").mockImplementation(() => undefined);
      log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
      error.mockRestore();
      log.mockRestore();
    });

    it("fails without seeding when the emptiness check fails", async () => {
      const postgres = module.get(PostgresService) as any;
      postgres.isDatabaseEmpty.mockRejectedValue(new Error("connection reset"));
      const seedFiles = jest.spyOn(service, "processSeedDirectory");

      const result = await service.seedDatabase();

      expect(result).toEqual({ success: false, error: "connection reset" });
      expect(seedFiles).not.toHaveBeenCalled();
    });

    it("skips seeding a database that already holds data", async () => {
      const postgres = module.get(PostgresService) as any;
      postgres.isDatabaseEmpty.mockResolvedValue(false);
      const seedFiles = jest.spyOn(service, "processSeedDirectory");

      const result = await service.seedDatabase();

      expect(result).toEqual({ success: true });
      expect(seedFiles).not.toHaveBeenCalled();
    });
  });

  describe("Full Definition Token Substitution (#790)", () => {
    const uidMapWith = (entityMappings: Record<number, number>): UidMap => ({
      entityMappings,
      factMappings: {},
      nextFreeUid: 1000000100,
      nextFreeFactUid: 2000000100,
    });

    describe("substituteFullDefinitionTokens", () => {
      it("should substitute @{N} tokens from entity mappings", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({ 600: 1000000042, 709: 1000000050 });

        const dsl =
          '{"dsl": "invoke: subjectTo($ref, occurrenceKindUid=@{709}) / let $k = @{600}"}';
        const result = substitute(dsl, uidMap);

        expect(result).toBe(
          '{"dsl": "invoke: subjectTo($ref, occurrenceKindUid=1000000050) / let $k = 1000000042"}',
        );
      });

      it("should return token-free input byte-identical", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({});

        // Prose with numbers, braces, even an email-style @ — none are tokens
        const prose =
          "a vehicle {with wheels} per ISO 1146, contact x@y.org, rel 1225";
        expect(substitute(prose, uidMap)).toBe(prose);
        expect(substitute("", uidMap)).toBe("");
      });

      it("should throw TokenSubstitutionError on unknown token", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({ 600: 1000000042 });

        expect(() => substitute("let $x = @{999}", uidMap)).toThrow(
          /Unresolvable token @\{999\}/,
        );
      });

      it("should substitute negative @{N} tokens (#939)", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({ [-939001]: 1000000060 });

        expect(substitute("occurrenceKindUid=@{-939001}", uidMap)).toBe(
          "occurrenceKindUid=1000000060",
        );
      });

      it("should substitute mixed positive and negative tokens in one body (#939)", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({ 600: 1000000042, [-939002]: 1000000061 });

        expect(
          substitute("let $a = @{600} / let $b = @{-939002}", uidMap),
        ).toBe("let $a = 1000000042 / let $b = 1000000061");
      });

      it("should throw TokenSubstitutionError on unknown negative token (#939)", () => {
        const substitute = (service as any).substituteFullDefinitionTokens.bind(
          service,
        );
        const uidMap = uidMapWith({ [-939001]: 1000000060 });

        expect(() => substitute("let $x = @{-939099}", uidMap)).toThrow(
          /Unresolvable token @\{-939099\}/,
        );
      });
    });

    describe("isMethodDefinitionRow", () => {
      it("should gate on rel 1225 + rh_object_name string match", () => {
        const isMethodDef = (service as any).isMethodDefinitionRow.bind(
          service,
        );

        expect(
          isMethodDef({ "60": "1225", "201": "Relica method definition" }),
        ).toBe(true);
        // Ordinary classification row
        expect(isMethodDef({ "60": "1225", "201": "vehicle" })).toBe(false);
        // Taxonomy row against the method-def kind name (wrong relation)
        expect(
          isMethodDef({ "60": "1146", "201": "Relica method definition" }),
        ).toBe(false);
        expect(isMethodDef({})).toBe(false);
      });
    });

    describe("processRow integration", () => {
      const columnIds = ["1", "2", "4", "60", "201"];

      it("should substitute tokens on method-definition rows using same-file mappings", () => {
        const processRow = (service as any).processRow.bind(service);

        // Seed the map as if an earlier row introduced temp 709
        const uidMap: UidMap = uidMapWith({ 709: 1000000050 });

        const row = [
          "100", // temp fact uid
          "601", // temp entity uid (method entity)
          '{"dsl": "occurrenceKindUid=@{709}"}',
          "1225",
          "Relica method definition",
        ];

        const [, resultRow] = processRow(uidMap, row, 1, columnIds);

        expect(resultRow).not.toBeNull();
        expect(resultRow[2]).toBe('{"dsl": "occurrenceKindUid=1000000050"}');
      });

      it("should leave non-method-definition rows byte-identical even if they contain @{", () => {
        const processRow = (service as any).processRow.bind(service);
        const uidMap: UidMap = uidMapWith({});

        const prose = "looks like a token @{999} but this is prose";
        const row = ["100", "601", prose, "1146", "vehicle"];

        const [, resultRow] = processRow(uidMap, row, 1, columnIds);

        expect(resultRow).not.toBeNull();
        expect(resultRow[2]).toBe(prose);
      });

      it("should propagate TokenSubstitutionError instead of dropping the row", () => {
        const processRow = (service as any).processRow.bind(service);
        const uidMap: UidMap = uidMapWith({});

        const row = [
          "100",
          "601",
          "@{999}",
          "1225",
          "Relica method definition",
        ];

        expect(() => processRow(uidMap, row, 1, columnIds)).toThrow(
          /Unresolvable token/,
        );
      });
    });
  });

  describe("Helper Functions", () => {
    describe("removeCommas", () => {
      it("should remove commas from strings", () => {
        expect(service["removeCommas"]("test,value,here")).toBe(
          "testvaluehere",
        );
        expect(service["removeCommas"]("no-commas")).toBe("no-commas");
        expect(service["removeCommas"]("")).toBe("");
        expect(service["removeCommas"](null)).toBe("");
      });
    });

    describe("formatDate", () => {
      it("should format Date objects correctly", () => {
        const date = new Date("2023-01-15T10:30:00Z");
        expect(service["formatDate"](date)).toBe("2023-01-15");
      });

      it("should handle Excel numeric dates", () => {
        const excelDate = 44941; // Should convert to a valid date
        const result = service["formatDate"](excelDate);
        expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      it("should handle invalid dates", () => {
        expect(service["formatDate"]("invalid")).toBe("invalid");
        // Empty cells stay empty — not literal "null"/"undefined" strings
        expect(service["formatDate"](null)).toBe("");
        expect(service["formatDate"](undefined)).toBe("");
      });
    });
  });
});
