import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  ExportCriteria,
  ExportResult,
  FactExportData,
  GelQueryValidationResult,
} from "./export.interfaces";
import { ExcelExportService } from "./excel-export.service";
import { GelQueryService } from "./gel-query.service";

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    private readonly archivistClient: ArchivistSocketClient,
    private readonly excelExportService: ExcelExportService,
    private readonly gelQueryService: GelQueryService,
  ) {}

  async startBulkExport(criteria: ExportCriteria): Promise<ExportResult> {
    this.logger.log("Starting synchronous bulk export", {
      format: criteria.format,
      maxRecords: criteria.maxRecords,
    });

    try {
      // Validate export size first
      const estimatedCount = await this.getEstimatedRecordCount(criteria);
      if (estimatedCount > criteria.maxRecords) {
        throw new Error(
          `Export would exceed maximum record limit (${criteria.maxRecords}). Estimated: ${estimatedCount} records.`,
        );
      }

      this.logger.log(`Estimated record count: ${estimatedCount}`);

      // Fetch facts from database
      const facts = await this.fetchFactsForExport(criteria);

      this.logger.log(`Fetched ${facts.length} facts for export`);

      // Generate export data based on format
      let csvData: string | undefined;
      let excelData: Buffer | undefined;
      let contentType: string;

      if (criteria.format === "excel") {
        this.logger.log(
          `Generating Excel workbook for ${facts.length} records`,
        );
        excelData = await this.excelExportService.generateExcelExport(
          facts,
          criteria,
        );
        contentType =
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      } else {
        this.logger.log(`Generating CSV for ${facts.length} records`);
        csvData = this.generateCSV(facts);
        contentType = "text/csv";
      }

      const filename = this.generateFilename(criteria);

      return {
        recordCount: facts.length,
        csvData,
        excelData,
        filename,
        contentType,
        message: `Export completed successfully with ${facts.length} records`,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error occurred";
      this.logger.error(`Bulk export failed: ${errorMessage}`, error.stack);
      throw error;
    }
  }

  async validateGelQuery(query: string): Promise<GelQueryValidationResult> {
    return await this.gelQueryService.validateGelQuery(query);
  }

  private async getEstimatedRecordCount(
    criteria: ExportCriteria,
  ): Promise<number> {
    const filterCriteria = {
      collections: criteria.collections,
      dateRange: criteria.dateRange,
      creators: criteria.creators,
      factTypes: criteria.factTypes,
      maxRecords: criteria.maxRecords,
    };

    const result = await this.archivistClient.getExportPreview(filterCriteria);

    // BaseWebSocketClient returns the data part directly, so result = { recordCount }
    if (!result || typeof result.recordCount !== "number") {
      throw new Error("Failed to get record count from Archivist");
    }

    return result.recordCount;
  }

  private async fetchFactsForExport(
    criteria: ExportCriteria,
  ): Promise<FactExportData[]> {
    const visibleCollections = Array.isArray(criteria.collections)
      ? criteria.collections
      : [];

    // Prepare filter options for the unified query approach
    const filterOptions = {
      collections: criteria.collections,
      dateRange: criteria.dateRange,
      creators: criteria.creators,
      factTypes: criteria.factTypes,
      maxRecords: criteria.maxRecords,
    };

    // Check if we have a custom GEL query
    if (criteria.customGelQuery && criteria.customGelQuery.trim()) {
      this.logger.log("Using unified GEL query with filters for export");

      // Validate the GEL query first
      const validation = await this.gelQueryService.validateGelQuery(
        criteria.customGelQuery,
      );
      this.logger.debug("GEL query validation result:", validation);
      if (!validation.isValid) {
        throw new Error(`Invalid GEL query: ${validation.errors?.join(", ")}`);
      }

      // Execute the GEL query with filters using the unified approach
      try {
        const result = await this.archivistClient.executeQuery(
          criteria.customGelQuery,
          visibleCollections,
          {
            filterOptions,
            pageSize: filterOptions.maxRecords || 10000,
          },
        );

        if (!result || !result.facts || !Array.isArray(result.facts)) {
          throw new Error("Invalid query result structure from Archivist");
        }

        // Transform the facts to the expected format
        const transformedFacts = result.facts.map((fact: any) => ({
          fact_uid: fact.fact_uid || 0,
          lh_object_uid: fact.lh_object_uid || 0,
          lh_object_name: fact.lh_object_name || "Unknown",
          rel_type_uid: fact.rel_type_uid || 0,
          rel_type_name: fact.rel_type_name || "Unknown",
          rh_object_uid: fact.rh_object_uid || 0,
          rh_object_name: fact.rh_object_name || "Unknown",
          created_at:
            fact.effective_from || fact.created_at || new Date().toISOString(),
          created_by: fact.author || fact.created_by || "Unknown",
          collection_uid: fact.collection_uid || 0,
          collection_name: fact.collection_name || "Unknown",
        }));

        this.logger.log(
          `Unified GEL query returned ${transformedFacts.length} facts`,
        );
        return transformedFacts;
      } catch (error) {
        this.logger.warn(
          "Unified GEL query execution failed, falling back to standard export:",
          error instanceof Error ? error.message : "Unknown error",
        );
        // Fall through to regular export logic
      }
    }

    // Fall back to traditional filtering (no GEL query or GEL query failed)
    this.logger.log("Using traditional filtering for export", filterOptions);

    // Use the unified query approach with an empty GEL query
    // This will apply only the filter criteria
    const result = await this.archivistClient.executeQuery(
      "",
      visibleCollections,
      {
        filterOptions,
        pageSize: filterOptions.maxRecords || 10000,
      },
    );

    if (!result || !result.facts || !Array.isArray(result.facts)) {
      throw new Error("Failed to fetch facts from Archivist");
    }

    // Transform the facts to the expected format
    const transformedFacts = result.facts.map((fact: any) => ({
      fact_uid: fact.fact_uid || 0,
      lh_object_uid: fact.lh_object_uid || 0,
      lh_object_name: fact.lh_object_name || "Unknown",
      rel_type_uid: fact.rel_type_uid || 0,
      rel_type_name: fact.rel_type_name || "Unknown",
      rh_object_uid: fact.rh_object_uid || 0,
      rh_object_name: fact.rh_object_name || "Unknown",
      created_at:
        fact.effective_from || fact.created_at || new Date().toISOString(),
      created_by: fact.author || fact.created_by || "Unknown",
      collection_uid: fact.collection_uid || 0,
      collection_name: fact.collection_name || "Unknown",
    }));

    this.logger.log(
      `Traditional export query returned ${transformedFacts.length} facts`,
    );

    return transformedFacts;
  }

  // Query building is now handled by Archivist service

  private generateCSV(facts: FactExportData[]): string {
    const headers = [
      "fact_uid",
      "lh_object_uid",
      "lh_object_name",
      "rel_type_uid",
      "rel_type_name",
      "rh_object_uid",
      "rh_object_name",
      "created_at",
      "created_by",
      "collection_name",
    ];

    const csvRows = [headers.join(",")];

    facts.forEach((fact) => {
      const row = [
        fact.fact_uid,
        fact.lh_object_uid,
        this.escapeCSVField(fact.lh_object_name),
        fact.rel_type_uid,
        this.escapeCSVField(fact.rel_type_name),
        fact.rh_object_uid,
        this.escapeCSVField(fact.rh_object_name),
        fact.created_at,
        this.escapeCSVField(fact.created_by),
        this.escapeCSVField(fact.collection_name),
      ];
      csvRows.push(row.join(","));
    });

    return csvRows.join("\n");
  }

  private escapeCSVField(field: string): string {
    if (!field) return "";

    // If field contains comma, newline, or quote, wrap in quotes and escape quotes
    if (field.includes(",") || field.includes("\n") || field.includes('"')) {
      return `"${field.replace(/"/g, '""')}"`;
    }

    return field;
  }

  private generateFilename(criteria: ExportCriteria): string {
    const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
    const collectionSuffix =
      criteria.collections.length > 0
        ? `_collections-${criteria.collections.length}`
        : "_all-collections";

    const extension = criteria.format === "excel" ? "xlsx" : "csv";
    return `facts-export${collectionSuffix}_${timestamp}.${extension}`;
  }

  // Data provider methods for filtering options, read from the caller's
  // collections (#1381)
  async getAvailableCreators(
    visibleCollections: number[],
  ): Promise<{ creator: string }[]> {
    const result = await this.archivistClient.getFactMetadataUniqueValues(
      "author",
      visibleCollections,
    );

    return result;
  }

  async getAvailableFactTypes(
    visibleCollections: number[],
  ): Promise<{ uid: number; name: string }[]> {
    const result = await this.archivistClient.getFactMetadataUniqueValues(
      "rel_type",
      visibleCollections,
    );

    return result;
  }

  async getExportPreview(
    criteria: Omit<ExportCriteria, "format" | "includeMetadata" | "maxRecords">,
  ): Promise<{ recordCount: number; message?: string }> {
    const result = await this.archivistClient.getExportPreview(criteria);
    return result;
  }
}
