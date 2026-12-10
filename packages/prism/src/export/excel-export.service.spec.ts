import { Test, TestingModule } from "@nestjs/testing";
import { ExcelExportService } from "./excel-export.service";
import { FactExportData, ExportCriteria } from "./export.interfaces";
import * as ExcelJS from "exceljs";

describe("ExcelExportService", () => {
  let service: ExcelExportService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ExcelExportService],
    }).compile();

    service = module.get<ExcelExportService>(ExcelExportService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("should generate Excel buffer with all sheets", async () => {
    const mockFacts: FactExportData[] = [
      {
        fact_uid: "1001",
        lh_object_uid: "123",
        lh_object_name: "Car",
        rel_type_uid: "1146",
        rel_type_name: "is a kind of",
        rh_object_uid: "456",
        rh_object_name: "Vehicle",
        created_at: "2024-01-15T10:30:00Z",
        created_by: "test.user@example.com",
        collection_name: "Transportation",
      },
      {
        fact_uid: "1002",
        lh_object_uid: "789",
        lh_object_name: "Bicycle",
        rel_type_uid: "1146",
        rel_type_name: "is a kind of",
        rh_object_uid: "456",
        rh_object_name: "Vehicle",
        created_at: "2024-01-15T11:00:00Z",
        created_by: "test.user@example.com",
        collection_name: "Transportation",
      },
    ];

    const mockCriteria: ExportCriteria = {
      userId: 1,
      collections: ["500001"],
      format: "excel",
      includeMetadata: true,
      maxRecords: 10000,
      excelOptions: {
        includeCharts: true,
        includeConditionalFormatting: true,
        includeHyperlinks: true,
      },
    };

    const buffer = await service.generateExcelExport(mockFacts, mockCriteria);

    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);

    // Verify the buffer can be read as Excel
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    expect(workbook.worksheets.length).toBe(4);
    expect(workbook.getWorksheet("Facts")).toBeDefined();
    expect(workbook.getWorksheet("Entities")).toBeDefined();
    expect(workbook.getWorksheet("Collections")).toBeDefined();
    expect(workbook.getWorksheet("Summary")).toBeDefined();

    // Verify Facts sheet has correct data
    const factsSheet = workbook.getWorksheet("Facts");
    expect(factsSheet?.rowCount).toBe(3); // Header + 2 data rows
    expect(factsSheet?.getRow(2).getCell(1).value).toBe("1001"); // First fact UID, as text (#34)
    expect(factsSheet?.getRow(3).getCell(1).value).toBe("1002"); // Second fact UID

    // Verify Entities sheet has unique entities
    const entitiesSheet = workbook.getWorksheet("Entities");
    expect(entitiesSheet?.rowCount).toBeGreaterThan(1); // At least header + some entities

    // Verify Collections sheet
    const collectionsSheet = workbook.getWorksheet("Collections");
    expect(collectionsSheet?.rowCount).toBeGreaterThan(1); // At least header + collection data

    // Verify Summary sheet
    const summarySheet = workbook.getWorksheet("Summary");
    expect(summarySheet?.getCell("A1").value).toBe("Export Summary Report");
  });
});
