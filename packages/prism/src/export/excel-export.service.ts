import { Injectable, Logger } from "@nestjs/common";
import type { Uid } from "@relica/types";
import * as ExcelJS from "exceljs";
import { ExportCriteria, FactExportData } from "./export.interfaces";

@Injectable()
export class ExcelExportService {
  private readonly logger = new Logger(ExcelExportService.name);

  async generateExcelExport(
    facts: FactExportData[],
    criteria: ExportCriteria,
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();

    // Set workbook properties
    workbook.creator = "Relica Viewfinder";
    workbook.created = new Date();
    workbook.modified = new Date();
    workbook.calcProperties.fullCalcOnLoad = true;

    // Create sheets
    await this.createFactsSheet(workbook, facts);
    await this.createEntitiesSheet(workbook, facts);
    await this.createCollectionsSheet(workbook, facts);
    await this.createSummarySheet(workbook, facts, criteria);

    // Generate buffer
    return (await workbook.xlsx.writeBuffer()) as Buffer;
  }

  private async createFactsSheet(
    workbook: ExcelJS.Workbook,
    facts: FactExportData[],
  ): Promise<void> {
    const worksheet = workbook.addWorksheet("Facts", {
      headerFooter: {
        firstHeader: "Fact Export - Relica Viewfinder",
      },
      views: [{ state: "frozen", ySplit: 1 }],
    });

    // Define columns with styling
    worksheet.columns = [
      { header: "Fact UID", key: "fact_uid", width: 12 },
      { header: "Left Entity UID", key: "lh_object_uid", width: 15 },
      { header: "Left Entity Name", key: "lh_object_name", width: 25 },
      { header: "Relationship Type UID", key: "rel_type_uid", width: 20 },
      { header: "Relationship Name", key: "rel_type_name", width: 25 },
      { header: "Right Entity UID", key: "rh_object_uid", width: 15 },
      { header: "Right Entity Name", key: "rh_object_name", width: 25 },
      { header: "Created At", key: "created_at", width: 18 },
      { header: "Created By", key: "created_by", width: 20 },
      { header: "Collection", key: "collection_name", width: 20 },
    ];

    // Style header row
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "366092" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 20;

    // Add data with formatting
    facts.forEach((fact, index) => {
      const row = worksheet.addRow(fact);

      // Alternate row colors for better readability
      if (index % 2 === 0) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "F8F9FA" },
        };
      }

      // Format dates
      const dateCell = row.getCell("created_at");
      if (dateCell.value) {
        dateCell.numFmt = "yyyy-mm-dd hh:mm:ss";
      }
    });

    // Add auto filter
    worksheet.autoFilter = {
      from: "A1",
      to: `J${facts.length + 1}`,
    };

    // Apply borders to all cells
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
      });
    });
  }

  private async createEntitiesSheet(
    workbook: ExcelJS.Workbook,
    facts: FactExportData[],
  ): Promise<void> {
    const worksheet = workbook.addWorksheet("Entities", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    // Extract unique entities from facts
    const entitiesMap = new Map<
      Uid,
      { uid: Uid; name: string; occurrences: number }
    >();

    facts.forEach((fact) => {
      // Process left entities
      if (!entitiesMap.has(fact.lh_object_uid)) {
        entitiesMap.set(fact.lh_object_uid, {
          uid: fact.lh_object_uid,
          name: fact.lh_object_name,
          occurrences: 1,
        });
      } else {
        entitiesMap.get(fact.lh_object_uid)!.occurrences++;
      }

      // Process right entities
      if (!entitiesMap.has(fact.rh_object_uid)) {
        entitiesMap.set(fact.rh_object_uid, {
          uid: fact.rh_object_uid,
          name: fact.rh_object_name,
          occurrences: 1,
        });
      } else {
        entitiesMap.get(fact.rh_object_uid)!.occurrences++;
      }
    });

    // Define columns
    worksheet.columns = [
      { header: "Entity UID", key: "uid", width: 15 },
      { header: "Entity Name", key: "name", width: 35 },
      { header: "Occurrences in Facts", key: "occurrences", width: 20 },
    ];

    // Style header row
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "366092" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 20;

    // Add entity data
    const entities = Array.from(entitiesMap.values()).sort(
      (a, b) => b.occurrences - a.occurrences,
    );
    entities.forEach((entity, index) => {
      const row = worksheet.addRow(entity);

      // Alternate row colors
      if (index % 2 === 0) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "F8F9FA" },
        };
      }
    });

    // Add auto filter
    worksheet.autoFilter = {
      from: "A1",
      to: `C${entities.length + 1}`,
    };
  }

  private async createCollectionsSheet(
    workbook: ExcelJS.Workbook,
    facts: FactExportData[],
  ): Promise<void> {
    const worksheet = workbook.addWorksheet("Collections", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    // Extract collection statistics
    const collectionsMap = new Map<string, number>();
    facts.forEach((fact) => {
      const collection = fact.collection_name || "No Collection";
      collectionsMap.set(collection, (collectionsMap.get(collection) || 0) + 1);
    });

    // Define columns
    worksheet.columns = [
      { header: "Collection Name", key: "name", width: 35 },
      { header: "Fact Count", key: "count", width: 15 },
      { header: "Percentage", key: "percentage", width: 15 },
    ];

    // Style header row
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "366092" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 20;

    // Add collection data
    const totalFacts = facts.length;
    const collections = Array.from(collectionsMap.entries())
      .map(([name, count]) => ({
        name,
        count,
        percentage: ((count / totalFacts) * 100).toFixed(2) + "%",
      }))
      .sort((a, b) => b.count - a.count);

    collections.forEach((collection, index) => {
      const row = worksheet.addRow(collection);

      // Alternate row colors
      if (index % 2 === 0) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "F8F9FA" },
        };
      }
    });
  }

  private async createSummarySheet(
    workbook: ExcelJS.Workbook,
    facts: FactExportData[],
    criteria: ExportCriteria,
  ): Promise<void> {
    const worksheet = workbook.addWorksheet("Summary", {
      properties: { tabColor: { argb: "FF0000" } },
    });

    // Add title
    worksheet.mergeCells("A1:D1");
    const titleCell = worksheet.getCell("A1");
    titleCell.value = "Export Summary Report";
    titleCell.font = { size: 18, bold: true };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "E6E6E6" },
    };

    // Add export details
    worksheet.getCell("A3").value = "Export Details";
    worksheet.getCell("A3").font = { bold: true, size: 14 };

    const exportDetails = [
      ["Export Date:", new Date().toLocaleString()],
      ["Total Facts:", facts.length],
      ["Collections Included:", criteria.collections.length || "All"],
      [
        "Date Range:",
        criteria.dateRange
          ? `${criteria.dateRange.start || "Any"} to ${criteria.dateRange.end || "Any"}`
          : "All Dates",
      ],
      ["Created By:", "Relica Viewfinder"],
    ];

    let currentRow = 4;
    exportDetails.forEach(([label, value]) => {
      worksheet.getCell(`A${currentRow}`).value = label;
      worksheet.getCell(`A${currentRow}`).font = { bold: true };
      worksheet.getCell(`B${currentRow}`).value = value;
      currentRow++;
    });

    // Add statistics section
    currentRow += 2;
    worksheet.getCell(`A${currentRow}`).value = "Statistics";
    worksheet.getCell(`A${currentRow}`).font = { bold: true, size: 14 };

    // Calculate statistics
    const uniqueRelTypes = new Set(facts.map((f) => f.rel_type_uid)).size;
    const uniqueCreators = new Set(facts.map((f) => f.created_by)).size;
    const uniqueCollections = new Set(facts.map((f) => f.collection_name)).size;

    const statistics = [
      ["Unique Relationship Types:", uniqueRelTypes],
      ["Unique Creators:", uniqueCreators],
      ["Unique Collections:", uniqueCollections],
    ];

    currentRow++;
    statistics.forEach(([label, value]) => {
      worksheet.getCell(`A${currentRow}`).value = label;
      worksheet.getCell(`A${currentRow}`).font = { bold: true };
      worksheet.getCell(`B${currentRow}`).value = value;
      currentRow++;
    });

    // Style columns
    worksheet.getColumn("A").width = 25;
    worksheet.getColumn("B").width = 30;
  }

  private getEntityRowNumber(entityUid: Uid): number {
    // This would need to be calculated based on the actual entity sheet data
    // For now, return a placeholder
    return 2;
  }
}
