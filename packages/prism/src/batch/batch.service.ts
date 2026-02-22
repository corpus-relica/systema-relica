import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PostgresService } from "../database/postgres.service";
import * as XLSX from "xlsx";
import * as fs from "fs";
import * as path from "path";

export interface UidConfig {
  minFreeUid: number;
  minFreeFactUid: number;
  maxTempUid: number;
}

export interface UidMap {
  entityMappings: Record<number, number>;
  factMappings: Record<number, number>;
  nextFreeUid: number;
  nextFreeFactUid: number;
}

export interface ProcessResult {
  success: boolean;
  csvPath?: string;
  error?: string;
  status?: "success" | "error" | "no-data";
}

@Injectable()
export class BatchService {
  private readonly uidConfig: UidConfig;

  constructor(
    private configService: ConfigService,
    private postgresService: PostgresService,
  ) {
    this.uidConfig = {
      minFreeUid: this.configService.get<number>(
        "PRISM_MIN_FREE_UID",
        1000000000,
      ),
      minFreeFactUid: this.configService.get<number>(
        "PRISM_MIN_FREE_FACT_UID",
        2000000000,
      ),
      maxTempUid: this.configService.get<number>("PRISM_MAX_TEMP_UID", 1000),
    };
  }

  private removeCommas(value: string): string {
    return value ? value.replace(/,/g, "") : "";
  }

  private formatDate(value: any): string {
    if (value instanceof Date) {
      return value.toISOString().split("T")[0]; // YYYY-MM-DD format
    }

    // Handle Excel numeric dates
    if (typeof value === "number" && value > 1) {
      try {
        // Excel date conversion (days since 1900-01-01)
        const excelEpoch = new Date(1900, 0, 1);
        const date = new Date(
          excelEpoch.getTime() + (value - 2) * 24 * 60 * 60 * 1000,
        );
        return date.toISOString().split("T")[0];
      } catch (error) {
        return String(value);
      }
    }

    // Handle string date formats
    if (typeof value === "string" && value.trim()) {
      try {
        // Try to parse common date string formats
        const trimmedValue = value.trim();

        // Handle formats like "21-Mar-01", "21-Mar-2001", "01-Jan-99"
        const shortDateMatch = trimmedValue.match(
          /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/,
        );
        if (shortDateMatch) {
          const [, day, monthAbbr, year] = shortDateMatch;

          // Month abbreviation mapping
          const monthMap: Record<string, string> = {
            Jan: "01",
            Feb: "02",
            Mar: "03",
            Apr: "04",
            May: "05",
            Jun: "06",
            Jul: "07",
            Aug: "08",
            Sep: "09",
            Oct: "10",
            Nov: "11",
            Dec: "12",
          };

          const monthNum =
            monthMap[monthAbbr] ||
            monthMap[monthAbbr.toLowerCase()] ||
            monthMap[monthAbbr.toUpperCase()];
          if (monthNum) {
            // Handle 2-digit years (assume 1900s for years 00-99)
            let fullYear = year;
            if (year.length === 2) {
              const yearNum = parseInt(year, 10);
              fullYear = yearNum < 50 ? `20${year}` : `19${year}`;
            }

            const paddedDay = day.padStart(2, "0");
            return `${fullYear}-${monthNum}-${paddedDay}`;
          }
        }

        // Try standard JavaScript Date parsing as fallback
        const parsedDate = new Date(trimmedValue);
        if (!isNaN(parsedDate.getTime())) {
          return parsedDate.toISOString().split("T")[0];
        }
      } catch (error) {
        // If parsing fails, return original string
        console.warn(`Failed to parse date string: ${value}`, error);
      }
    }

    return String(value);
  }

  private normalizeValue(colIdx: number, value: any): string {
    // Columns 9 and 10 are date columns (effective_from and latest_update)
    if (colIdx === 9 || colIdx === 10) {
      return this.formatDate(value);
    }

    // Don't remove commas from cardinality columns (44 and 45)
    // or object name columns (101 and 201) which may contain comma-delimited triples
    if (colIdx === 44 || colIdx === 45 || colIdx === 101 || colIdx === 201) {
      // Just convert to string without removing commas
      if (typeof value === "string") {
        return value;
      }
      return String(value || "");
    }

    // Comma removal for other string values
    if (typeof value === "string") {
      return this.removeCommas(value);
    }

    // Default: convert to string safely
    try {
      return String(value || "");
    } catch (error) {
      // If toString() throws an error, return empty string
      return "";
    }
  }

  private tryParseLong(value: string): number | null {
    try {
      const parsed = parseInt(this.removeCommas(value), 10);
      // Check if the result is a valid number (not NaN)
      return isNaN(parsed) ? null : parsed;
    } catch {
      return null;
    }
  }

  private resolveTempUids(
    uidMap: UidMap,
    rowObject: Record<string, string>,
  ): [UidMap, Record<string, string>] {
    const { maxTempUid } = this.uidConfig;

    // Column names for UID columns (matching Clojure implementation)
    const factUidIdx = "1";
    const lhObjUidIdx = "2";
    const rhObjUidIdx = "15";
    const relTypeUidIdx = "60";
    const collectionUidIdx = "50";
    const uidIndices = [
      factUidIdx,
      lhObjUidIdx,
      rhObjUidIdx,
      relTypeUidIdx,
      collectionUidIdx,
    ];

    let currentRow = { ...rowObject };
    let currentMap = {
      ...uidMap,
      entityMappings: { ...uidMap.entityMappings },
      factMappings: { ...uidMap.factMappings }
    };

    for (const idx of uidIndices) {
      if (idx in currentRow) {
        const rawValue = currentRow[idx];
        const tempUid = this.tryParseLong(rawValue);

        if (tempUid !== null && tempUid < maxTempUid) {
          const isFactUid = idx === factUidIdx;
          const mappings = isFactUid ? currentMap.factMappings : currentMap.entityMappings;

          if (mappings[tempUid]) {
            // Temp UID already mapped
            currentRow[idx] = String(mappings[tempUid]);
          } else {
            // New temp UID found
            const nextPermUid = isFactUid
              ? currentMap.nextFreeFactUid
              : currentMap.nextFreeUid;

            mappings[tempUid] = nextPermUid;

            if (isFactUid) {
              currentMap.nextFreeFactUid++;
            } else {
              currentMap.nextFreeUid++;
            }

            currentRow[idx] = String(nextPermUid);
            console.log(
              `Mapping temp UID ${tempUid} (col ${idx}, ${isFactUid ? 'fact' : 'entity'}) to permanent UID ${nextPermUid}`,
            );
          }
        }
      }
    }

    return [currentMap, currentRow];
  }

  private processRow(
    uidMap: UidMap,
    rowData: any[],
    rowIdx: number,
    columnIds: string[],
  ): [UidMap, string[] | null] {
    try {
      console.log(`Processing row ${rowIdx} with ${rowData.length} cells`);

      // Skip empty rows
      if (!rowData || rowData.length === 0) {
        console.log(`Skipping empty row ${rowIdx}`);
        return [uidMap, null];
      }

      // Check if row is completely blank
      const isBlank = rowData.every(
        (cell) =>
          cell === null ||
          cell === undefined ||
          (typeof cell === "string" && cell.trim() === ""),
      );

      if (isBlank) {
        console.log(`Skipping blank row ${rowIdx}`);
        return [uidMap, null];
      }

      // 1. Normalize basic values
      const normalizedRow = rowData.map((value, idx) =>
        this.normalizeValue(parseInt(columnIds[idx]), value),
      );

      // 2. Convert array to object with column names as keys
      const rowObject: Record<string, string> = {};
      columnIds.forEach((colId, index) => {
        rowObject[colId] = normalizedRow[index] || "";
      });

      // 3. Resolve temporary UIDs on object
      const [updatedMap, resolvedObject] = this.resolveTempUids(
        uidMap,
        rowObject,
      );

      // 4. Convert resolved object back to array for CSV output
      const resolvedRow = columnIds.map((colId) => resolvedObject[colId]);

      return [updatedMap, resolvedRow];
    } catch (error) {
      console.error(`Error processing row ${rowIdx}:`, error);
      return [uidMap, null];
    }
  }

  private xlsToCsv(xlsFilePath: string, csvOutputPath: string): ProcessResult {
    console.log(`Processing XLS file: ${xlsFilePath} -> ${csvOutputPath}`);

    try {
      const headerRowsToSkip = 3;

      // Read the workbook with formula support
      const workbook = XLSX.readFile(xlsFilePath);
      const sheetNames = workbook.SheetNames;

      console.log(`Available sheets in ${xlsFilePath}:`, sheetNames);

      if (sheetNames.length === 0) {
        throw new Error(`No sheets found in workbook ${xlsFilePath}`);
      }

      // Use the first sheet
      const firstSheetName = sheetNames[0];
      console.log(`Using first sheet: ${firstSheetName}`);
      const worksheet = workbook.Sheets[firstSheetName];

      function resolveSimpleFormulas(sheet) {
        // First pass: resolve simple cell references
        Object.keys(sheet).forEach((addr) => {
          if (addr[0] === "!") return; // Skip metadata

          const cell = sheet[addr];
          if (cell && cell.f && !cell.v) {
            // Check if it's a simple reference like "=H26", "=$H$26", etc.
            const formula = cell.f.trim();
            // Match both relative (H26) and absolute ($H$26) references
            const match = formula.match(/^\$?([A-Z]+)\$?([0-9]+)$/);
            if (match) {
              // Construct the cell address without $ symbols for lookup
              const cellAddr = match[1] + match[2]; // e.g., "H401"
              const refCell = sheet[cellAddr];
              if (refCell && refCell.v !== undefined) {
                cell.v = refCell.v;
                cell.w = refCell.w || String(refCell.v);
                cell.t = refCell.t || "n";
              }
            }
          }
        });
      }

      // Use it before converting to JSON
      resolveSimpleFormulas(worksheet);

      // Convert to array of arrays, handling formulas properly
      const allRows: any[][] = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        raw: false,
      });

      if (allRows.length <= headerRowsToSkip) {
        console.warn(
          `Not enough rows in ${xlsFilePath}. Found ${allRows.length}, need more than ${headerRowsToSkip}`,
        );
        return {
          success: false,
          status: "no-data",
          error: "Insufficient rows",
        };
      }

      // Extract header rows for column IDs (row index 1, 0-based)
      const columnIdRow = allRows[1];
      if (!columnIdRow) {
        throw new Error("Missing column ID row (expected at row index 1)");
      }

      // Convert column IDs to strings, handling numbers properly
      const columnIds = columnIdRow.map((val) => {
        if (typeof val === "number" && Number.isInteger(val)) {
          return String(val); // Format integers without decimals
        }
        return String(val || "");
      });

      console.log(`Using column IDs as CSV headers: ${columnIds.join(", ")}`);

      // Skip header rows and get data rows
      const dataRows = allRows.slice(headerRowsToSkip);

      // Initialize UID map
      let uidMap: UidMap = {
        entityMappings: {},
        factMappings: {},
        nextFreeUid: this.uidConfig.minFreeUid,
        nextFreeFactUid: this.uidConfig.minFreeFactUid,
      };

      const MAX_CONSECUTIVE_EMPTY = 10; // Stop after 100 consecutive empty rows
      let consecutiveEmptyCount = 0;
      // Process data rows
      const processedRows: string[][] = [];
      for (let i = 0; i < dataRows.length; i++) {
        const [updatedMap, processedRow] = this.processRow(
          uidMap,
          dataRows[i],
          i + headerRowsToSkip,
          columnIds,
        );
        uidMap = updatedMap;

        if (processedRow) {
          processedRows.push(processedRow);
          consecutiveEmptyCount = 0; // Reset counter on valid row
        } else {
          consecutiveEmptyCount++;

          // Early termination: stop if we hit too many consecutive empty rows
          if (consecutiveEmptyCount >= MAX_CONSECUTIVE_EMPTY) {
            console.log(
              `Stopping processing at row ${i + headerRowsToSkip}: found ${consecutiveEmptyCount} consecutive empty rows`,
            );
            break;
          }
        }
      }

      if (processedRows.length === 0) {
        console.warn(
          `No data rows found or processed in ${xlsFilePath} after skipping ${headerRowsToSkip} headers`,
        );
        return {
          success: false,
          status: "no-data",
          error: "No processable data rows",
        };
      }

      // Write CSV file
      const csvContent = [
        columnIds, // Header row with column IDs
        ...processedRows,
      ]
        .map((row) =>
          row
            .map((cell) => {
              const cellStr = String(cell || ""); // Ensure cell is a string, handle null/undefined
              return `"${cellStr.replace(/"/g, '""')}"`;
            })
            .join(","),
        )
        .join("\n");

      fs.writeFileSync(csvOutputPath, csvContent, "utf8");

      console.log(
        `Successfully generated CSV: ${csvOutputPath} (${processedRows.length} data rows)`,
      );
      return { success: true, status: "success", csvPath: csvOutputPath };
    } catch (error) {
      console.error(`Failed to process XLS file: ${xlsFilePath}`, error);
      return { success: false, status: "error", error: error.message };
    }
  }

  public processSeedDirectory(): string[] {
    const seedDir = this.configService.get<string>(
      "PRISM_SEED_XLS_DIR",
      "../../seed_xls",
    );
    const csvDir = this.configService.get<string>(
      "PRISM_CSV_OUTPUT_DIR",
      "../../seed_csv",
    );

    console.log(`Searching for XLS(X) files in: ${seedDir}`);
    console.log(`CSV output directory: ${csvDir}`);

    // Check if seed directory exists
    if (!fs.existsSync(seedDir)) {
      console.error(`Seed directory not found: ${seedDir}`);
      return [];
    }

    // Find XLS files
    const files = fs.readdirSync(seedDir);
    const xlsFiles = files.filter((file) => /\.xlsx?$/i.test(file));

    if (xlsFiles.length === 0) {
      console.warn(`No XLS(X) files found in seed directory: ${seedDir}`);
      return [];
    }

    console.log(`Found ${xlsFiles.length} XLS(X) files. Processing...`);
    console.log(`XLS files:`, xlsFiles);

    // Ensure CSV output directory exists
    if (!fs.existsSync(csvDir)) {
      console.log(`Creating CSV output directory: ${csvDir}`);
      fs.mkdirSync(csvDir, { recursive: true });
    }

    // Process files
    const validResults: string[] = [];
    xlsFiles.forEach((xlsFile, idx) => {
      const csvFileName = `${idx}.csv`; // Sequential numbering (0.csv, 1.csv, etc.)
      const xlsPath = path.join(seedDir, xlsFile);
      const csvPath = path.join(csvDir, csvFileName);

      console.log(`Processing ${xlsPath} to ${csvPath}`);
      const result = this.xlsToCsv(xlsPath, csvPath);

      if (result.success && result.csvPath) {
        validResults.push(result.csvPath);
      }
    });

    console.log(
      `Successfully processed ${validResults.length} of ${xlsFiles.length} XLS files`,
    );
    return validResults;
  }

  /**
   * Load entities from CSV data into PostgreSQL
   */
  private async loadEntitiesToPostgres(
    csvPath: string,
  ): Promise<{ loaded: number; skipped: number }> {
    try {
      const { parse } = require("csv-parse/sync");
      const data = fs.readFileSync(csvPath, "utf8");
      console.log(`Loading entities from CSV: ${csvPath}`);
      console.log(`CSV data size: ${data.length} characters`);

      // Parse CSV with proper handling of quoted fields
      const records = parse(data, {
        delimiter: ",",
        quote: '"',
        escape: '"',
        relax_quotes: true,
        skip_empty_lines: true,
        trim: true,
      });

      if (records.length < 2) {
        return { loaded: 0, skipped: 0 };
      }

      const headers = records[0];
      const idx2 = headers.indexOf("2");
      const idx15 = headers.indexOf("15");

      if (idx2 === -1 || idx15 === -1) {
        console.error("Missing required columns in CSV headers");
        return { loaded: 0, skipped: 0 };
      }

      let loaded = 0;
      let skipped = 0;
      const entityUids = new Set<string>();

      // Parse CSV and extract unique entity UIDs (skip header row)
      for (let i = 1; i < records.length; i++) {
        const values = records[i];

        // Remove commas from UID values (they shouldn't have commas)
        const lhUid = values[idx2]?.replace(/,/g, "").trim();
        const rhUid = values[idx15]?.replace(/,/g, "").trim();

        if (lhUid && lhUid !== "" && lhUid !== "null") {
          entityUids.add(lhUid);
        }
        if (rhUid && rhUid !== "" && rhUid !== "null") {
          entityUids.add(rhUid);
        }
      }

      // Insert entities into PostgreSQL
      for (const uid of entityUids) {
        try {
          await this.postgresService.query(
            `INSERT INTO entities (uid, name, created_at, updated_at) 
             VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) 
             ON CONFLICT (uid) DO NOTHING`,
            [uid, `Entity_${uid}`],
          );
          loaded++;
        } catch (error) {
          console.warn(`Failed to insert entity ${uid}:`, error.message);
          skipped++;
        }
      }

      return { loaded, skipped };
    } catch (error) {
      console.error("Error loading entities to PostgreSQL:", error);
      return { loaded: 0, skipped: 0 };
    }
  }

  /**
   * Parse a CSV line properly handling quoted values that may contain commas
   */
  private parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          // Escaped quote
          current += '"';
          i++; // Skip next quote
        } else {
          // Toggle quote state
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        // End of field
        result.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }

    // Add last field
    result.push(current.trim());

    return result;
  }

  /**
   * Load facts from CSV data into PostgreSQL
   */
  private async loadFactsToPostgres(
    csvPath: string,
  ): Promise<{ loaded: number; skipped: number }> {
    try {
      const { parse } = require("csv-parse/sync");
      const data = fs.readFileSync(csvPath, "utf8");
      console.log(`Loading facts from CSV: ${csvPath}`);
      console.log(`CSV data size: ${data.length} characters`);

      // Parse CSV with proper handling of quoted fields
      const records = parse(data, {
        delimiter: ",",
        quote: '"',
        escape: '"',
        relax_quotes: true,
        skip_empty_lines: true,
        trim: true,
      });

      console.log(`Total rows in CSV: ${records.length}`);

      if (records.length < 1) {
        return { loaded: 0, skipped: 0 };
      }

      const headers = records[0];
      console.log(`CSV headers: ${headers.length} columns`);
      console.log("headers:", headers);

      if (!headers || records.length < 2) {
        return { loaded: 0, skipped: 0 };
      }

      const idx0 = headers.indexOf("0");
      const idx69 = headers.indexOf("69");
      const idx54 = headers.indexOf("54");
      const idx71 = headers.indexOf("71"); // *
      const idx16 = headers.indexOf("16"); // *
      const idx2 = headers.indexOf("2");
      const idx44 = headers.indexOf("44"); // *
      const idx101 = headers.indexOf("101");
      const idx1 = headers.indexOf("1");
      const idx60 = headers.indexOf("60");
      const idx3 = headers.indexOf("3");
      const idx15 = headers.indexOf("15");
      const idx45 = headers.indexOf("45"); // *
      const idx201 = headers.indexOf("201");
      const idx65 = headers.indexOf("65");
      const idx4 = headers.indexOf("4");
      const idx66 = headers.indexOf("66"); // *
      const idx7 = headers.indexOf("7"); // *
      const idx14 = headers.indexOf("14"); // *
      const idx8 = headers.indexOf("8");
      const idx67 = headers.indexOf("67"); // *
      const idx9 = headers.indexOf("9"); // *
      const idx10 = headers.indexOf("10"); // *
      const idx12 = headers.indexOf("12"); // *
      const idx13 = headers.indexOf("13"); // *
      const idx50 = headers.indexOf("50");
      const idx68 = headers.indexOf("68");
      const idx19 = headers.indexOf("19"); // *
      const idx18 = headers.indexOf("18"); // *
      const idx62 = headers.indexOf("62"); // *
      const idx63 = headers.indexOf("63"); // *
      const idx64 = headers.indexOf("64"); // *

      if (
        idx0 === -1 ||
        idx69 === -1 ||
        idx54 === -1 ||
        idx71 === -1 ||
        idx16 === -1 ||
        idx2 === -1 ||
        idx44 === -1 ||
        idx101 === -1 ||
        idx1 === -1 ||
        idx60 === -1 ||
        idx3 === -1 ||
        idx15 === -1 ||
        idx45 === -1 ||
        idx201 === -1 ||
        idx65 === -1 ||
        idx4 === -1 ||
        idx66 === -1 ||
        idx7 === -1 ||
        idx14 === -1 ||
        idx8 === -1 ||
        idx67 === -1 ||
        idx9 === -1 ||
        idx10 === -1 ||
        idx12 === -1 ||
        idx13 === -1 ||
        idx50 === -1 ||
        idx68 === -1 //||
        // idx19 === -1 ||
        // idx18 === -1 ||
        // idx62 === -1 ||
        // idx63 === -1 ||
        // idx64 === -1
      ) {
        console.error("Missing required columns in CSV headers");
        return { loaded: 0, skipped: 0 };
      }

      let loaded = 0;
      let skipped = 0;

      // Process data rows (skip header row)
      for (let i = 1; i < records.length; i++) {
        const values = records[i];

        // Extract fact data from CSV columns
        const factUid = values[idx1]?.replace(/,/g, "") || null;
        const lhObjectUid = values[idx2]?.replace(/,/g, "") || null;
        const rhObjectUid = values[idx15]?.replace(/,/g, "") || null;
        const relTypeUid = values[idx60]?.replace(/,/g, "") || null;

        // Skip if essential UIDs are missing
        if (!factUid || !lhObjectUid || !rhObjectUid || !relTypeUid) {
          skipped++;
          console.log("skipping");
          continue;
        }

        try {
          await this.postgresService.query(
            `INSERT INTO facts (
              fact_uid, sequence, language_uid, language, lh_context_uid, lh_context_name,
              lh_object_uid, lh_cardinalities, lh_object_name, lh_role_uid, lh_role_name,
              rel_type_uid, rel_type_name,
              rh_object_uid, rh_cardinalities, rh_object_name, rh_role_uid, rh_role_name,
              partial_definition, full_definition,
              uom_uid, uom_name,
              remarks, approval_status, successor_uid, effective_from, latest_update, author, reference,
              collection_uid, collection_name, validity_context_uid, validity_context_name, intention,
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
              $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28,
              $29, $30, $31, $32, $33, $34,
              CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            ) ON CONFLICT (fact_uid) DO NOTHING`,
            [
              factUid,
              values[idx0]?.replace(/,/g, "") || null, // sequence
              values[idx69]?.replace(/,/g, "") || null, // language_uid
              values[idx54] || null, // language
              values[idx71]?.replace(/,/g, "") || null, // lh_context_uid
              values[idx16] || null, // lh_context_name
              lhObjectUid,
              values[idx44] || null, // lh_cardinalities - Keep as-is, don't remove commas!
              values[idx101] || null, // lh_object_name
              null, // values[idx66] || null, // lh_role_uid
              null, // values[idx7] || null, // lh_role_name
              relTypeUid,
              values[idx3] || null, // rel_type_name
              rhObjectUid,
              values[idx45] || null, // rh_cardinalities - Keep as-is, don't remove commas!
              values[idx201] || null, // rh_object_name
              null, // values[idx14] || null, // rh_role_uid
              null,
              values[idx65] || null, // partial_definition
              values[idx4] || null, // full_definition
              values[idx66]?.replace(/,/g, "") || null, // uom_uid
              values[idx7] || null, // uom_name
              values[idx14] || null, // remarks
              values[idx8] || "pending", // approval_status
              values[idx67]?.replace(/,/g, "") || null, // successor_uid
              values[idx9] || null, // effective_from
              values[idx10] || null, // latest_update
              values[idx12] || null, // author
              values[idx13] || null, // reference
              values[idx50]?.replace(/,/g, "") || null, // collection_uid
              values[idx68] || null, // collection_name
              values[idx19]?.replace(/,/g, "") || null, // validity_context_uid
              values[idx18] || null, // validity_context_name
              values[idx62] || null, // intention
            ],
          );
          loaded++;
        } catch (error) {
          console.warn(`Failed to insert fact ${factUid}:`, error.message);
          skipped++;
        }
      }

      return { loaded, skipped };
    } catch (error) {
      console.error("Error loading facts to PostgreSQL:", error);
      return { loaded: 0, skipped: 0 };
    }
  }

  public async seedDatabase(): Promise<{
    success: boolean;
    error?: string;
    statistics?: any;
  }> {
    try {
      console.log("Starting database seeding process...");

      // First check if PostgreSQL database is empty
      const isEmpty = await this.postgresService.isDatabaseEmpty();
      if (!isEmpty) {
        console.log("PostgreSQL database already contains data. Skipping seeding.");
        return { success: true };
      }

      // Process XLS files to CSV
      const csvFiles = this.processSeedDirectory();
      if (csvFiles.length === 0) {
        console.log("No CSV files generated. Skipping database loading.");
        return { success: false, error: "No CSV files to process" };
      }

      console.log(`Generated ${csvFiles.length} CSV files for import.`);

      // Track overall statistics
      const overallStats = {
        totalFiles: csvFiles.length,
        processedFiles: 0,
        failedFiles: 0,
        entities: { loaded: 0, skipped: 0 },
        facts: { loaded: 0, skipped: 0 },
      };

      // Load each CSV file into PostgreSQL
      for (const csvPath of csvFiles) {
        const fileName = path.basename(csvPath);
        console.log(`\n--- Processing CSV: ${fileName} ---`);

        try {
          // Load to PostgreSQL
          console.log("Loading to PostgreSQL...");

          const pgEntitiesResult = await this.loadEntitiesToPostgres(csvPath);
          const pgFactsResult = await this.loadFactsToPostgres(csvPath);

          // Process PostgreSQL entities result
          if (pgEntitiesResult) {
            overallStats.entities.loaded += pgEntitiesResult.loaded;
            overallStats.entities.skipped += pgEntitiesResult.skipped;
            console.log(
              `PostgreSQL entities: ${pgEntitiesResult.loaded} loaded, ${pgEntitiesResult.skipped} skipped`,
            );
          } else {
            console.error(
              `⚠️  Failed to load entities to PostgreSQL from ${fileName}`,
            );
            overallStats.failedFiles++;
          }

          // Process PostgreSQL facts result
          if (pgFactsResult) {
            overallStats.facts.loaded += pgFactsResult.loaded;
            overallStats.facts.skipped += pgFactsResult.skipped;
            console.log(
              `PostgreSQL facts: ${pgFactsResult.loaded} loaded, ${pgFactsResult.skipped} skipped`,
            );
          } else {
            console.error(
              `⚠️  Failed to load facts to PostgreSQL from ${fileName}`,
            );
          }

          overallStats.processedFiles++;
          console.log(`✅ Finished processing CSV: ${fileName}`);
        } catch (fileError) {
          console.error(`❌ Error processing ${fileName}:`, fileError);
          overallStats.failedFiles++;
          // Continue with next file
        }
      }

      // Summary report
      console.log("\n=== Database Seeding Summary ===");
      console.log(
        `Files: ${overallStats.processedFiles}/${overallStats.totalFiles} successfully processed`,
      );
      if (overallStats.failedFiles > 0) {
        console.log(`⚠️  Failed files: ${overallStats.failedFiles}`);
      }
      console.log(`\n--- PostgreSQL ---`);
      console.log(`Entities:`);
      console.log(
        `  - Successfully loaded: ${overallStats.entities.loaded}`,
      );
      console.log(`  - Skipped: ${overallStats.entities.skipped}`);
      console.log(`Facts:`);
      console.log(
        `  - Successfully loaded: ${overallStats.facts.loaded}`,
      );
      console.log(`  - Skipped: ${overallStats.facts.skipped}`);

      // Determine overall success
      const hasLoadedData =
        overallStats.entities.loaded > 0 || overallStats.facts.loaded > 0;
      const partialSuccess =
        hasLoadedData &&
        (overallStats.entities.skipped > 0 ||
          overallStats.facts.skipped > 0);

      if (!hasLoadedData) {
        return {
          success: false,
          error: "No data was successfully loaded into the database",
          statistics: overallStats,
        };
      }

      if (partialSuccess) {
        console.log(
          "\n⚠️  Database seeding completed with warnings. Some data was skipped.",
        );
      } else {
        console.log("\n✅ Database seeding completed successfully.");
      }

      return {
        success: true,
        statistics: overallStats,
      };
    } catch (error) {
      console.error("Error during database seeding:", error);
      return { success: false, error: error.message };
    }
  }
}
