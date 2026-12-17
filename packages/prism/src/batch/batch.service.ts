import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PostgresService } from "../database/postgres.service";
import * as XLSX from "xlsx";
import * as fs from "fs";
import * as path from "path";
import {
  SEED_ESSENTIAL_UID_COLUMNS,
  SEED_REQUIRED_COLUMNS,
} from "./seed-columns";
import { classifySeedUidCell, SeedUidCellError } from "./seed-uid";

export interface UidConfig {
  minFreeUid: number;
  minFreeFactUid: number;
  maxTempUid: number;
}

export interface UidMap {
  entityMappings: Record<string, number>;
  factMappings: Record<string, number>;
  nextFreeUid: number;
  nextFreeFactUid: number;
}

export interface UidCounters {
  nextFreeUid: number;
  nextFreeFactUid: number;
}

export interface ProcessResult {
  success: boolean;
  csvPath?: string;
  error?: string;
  status?: "success" | "error" | "no-data";
  endUidCounters?: UidCounters;
  problems?: SeedProblem[];
  report?: SeedFileReport;
  sheetRows?: number[];
}

export interface SeedProblem {
  file: string;
  row?: number;
  column?: string;
  reason: string;
}

export interface SeedFileReport {
  file: string;
  rowsRead: number;
  blankRows: number;
  rowsAfterBlankRun10: number;
  refused: number;
  facts: { loaded: number };
  entities: { loaded: number; alreadyPresent: number };
}

export interface SeedStatistics {
  files: SeedFileReport[];
  totals: Omit<SeedFileReport, "file"> & { files: number };
}

export interface CsvSource {
  file: string;
  rows: number[];
}

export interface PreparedSeedFile {
  file: string;
  csvPath: string;
  sheetRows: number[];
  report: SeedFileReport;
}

export function describeSeedProblem(problem: SeedProblem): string {
  const where = [
    `Seed file ${problem.file}`,
    problem.row === undefined ? null : `row ${problem.row}`,
    problem.column === undefined ? null : `column ${problem.column}`,
  ]
    .filter(Boolean)
    .join(", ");
  return `${where}: ${problem.reason}`;
}

export const SEED_PROBLEMS_SHOWN = 10;

export class SeedLoadError extends Error {
  constructor(
    readonly problems: SeedProblem[],
    readonly files: SeedFileReport[] = [],
  ) {
    super(SeedLoadError.messageFor(problems));
    this.name = "SeedLoadError";
  }

  private static messageFor(problems: SeedProblem[]): string {
    if (problems.length === 1) return describeSeedProblem(problems[0]);
    const shown = problems
      .slice(0, SEED_PROBLEMS_SHOWN)
      .map(describeSeedProblem);
    const more = problems.length - shown.length;
    return [
      `The seed files have ${problems.length} problems, so nothing was loaded:`,
      ...shown.map((line) => `- ${line}`),
      ...(more > 0
        ? [`- and ${more} more (the Prism log lists them all)`]
        : []),
    ].join("\n");
  }
}

function emptyReport(file: string): SeedFileReport {
  return {
    file,
    rowsRead: 0,
    blankRows: 0,
    rowsAfterBlankRun10: 0,
    refused: 0,
    facts: { loaded: 0 },
    entities: { loaded: 0, alreadyPresent: 0 },
  };
}

export class TokenSubstitutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenSubstitutionError";
  }
}

export function utcMidnight(day: string | null | undefined): string | null {
  if (!day) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00Z` : day;
}

export const HISTORY_STATUSES = ["replaced", "history", "deleted"];

export class SeedRowRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedRowRefusedError";
  }
}

@Injectable()
export class BatchService {
  private readonly uidConfig: UidConfig;

  constructor(
    private configService: ConfigService,
    private postgresService: PostgresService,
  ) {
    this.uidConfig = {
      minFreeUid: Number(
        this.configService.get<number>("PRISM_MIN_FREE_UID", 1000000000),
      ),
      minFreeFactUid: Number(
        this.configService.get<number>("PRISM_MIN_FREE_FACT_UID", 2000000000),
      ),
      maxTempUid: Number(
        this.configService.get<number>("PRISM_MAX_TEMP_UID", 1000),
      ),
    };
  }

  private static readonly NUMERIC_COLUMNS = new Set([
    0, 1, 2, 15, 19, 50, 60, 66, 67, 69, 71,
  ]);

  private removeCommas(value: string): string {
    return value ? value.replace(/,/g, "") : "";
  }

  private formatDate(value: any): string {
    if (value === null || value === undefined) {
      return "";
    }

    if (value instanceof Date) {
      return value.toISOString().split("T")[0];
    }

    if (typeof value === "number" && value > 1) {
      try {
        const excelEpoch = new Date(1900, 0, 1);
        const date = new Date(
          excelEpoch.getTime() + (value - 2) * 24 * 60 * 60 * 1000,
        );
        return date.toISOString().split("T")[0];
      } catch (error) {
        return String(value);
      }
    }

    if (typeof value === "string" && value.trim()) {
      try {
        const trimmedValue = value.trim();

        const shortDateMatch = trimmedValue.match(
          /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/,
        );
        if (shortDateMatch) {
          const [, day, monthAbbr, year] = shortDateMatch;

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
            let fullYear = year;
            if (year.length === 2) {
              const yearNum = parseInt(year, 10);
              fullYear = yearNum < 50 ? `20${year}` : `19${year}`;
            }

            const paddedDay = day.padStart(2, "0");
            return `${fullYear}-${monthNum}-${paddedDay}`;
          }
        }

        const parsedDate = new Date(trimmedValue);
        if (!isNaN(parsedDate.getTime())) {
          return parsedDate.toISOString().split("T")[0];
        }
      } catch (error) {
        console.warn(`Failed to parse date string: ${value}`, error);
      }
    }

    return String(value);
  }

  private dateOrBlank(value: any): string {
    if (value === null || value === undefined) return "";
    if (typeof value !== "string") return this.formatDate(value);
    const text = value.trim();
    if (text === "") return "";

    const MONTHS = [
      "jan",
      "feb",
      "mar",
      "apr",
      "may",
      "jun",
      "jul",
      "aug",
      "sep",
      "oct",
      "nov",
      "dec",
    ];
    const fullYear = (y: string) => {
      const n = parseInt(y, 10);
      return y.length === 2 ? (n < 50 ? 2000 + n : 1900 + n) : n;
    };
    let year: number;
    let month: number;
    let day: number;
    let m: RegExpMatchArray | null;
    if ((m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/))) {
      [year, month, day] = [+m[1], +m[2], +m[3]];
    } else if ((m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) {
      [year, month, day] = [fullYear(m[3]), +m[1], +m[2]];
    } else if (
      (m = text.match(/^(\d{1,2})[\/-]([A-Za-z]{3})[\/-](\d{2}|\d{4})$/))
    ) {
      const index = MONTHS.indexOf(m[2].toLowerCase());
      if (index === -1) return "";
      [year, month, day] = [fullYear(m[3]), index + 1, +m[1]];
    } else {
      return "";
    }

    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysIn = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1) return "";
    if (month < 1 || month > 12 || day < 1 || day > daysIn[month - 1]) {
      return "";
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${year}-${pad(month)}-${pad(day)}`;
  }

  private normalizeValue(colIdx: number, value: any): string {
    if (colIdx === 9 || colIdx === 10) {
      return this.dateOrBlank(value);
    }

    if (typeof value === "string") {
      return BatchService.NUMERIC_COLUMNS.has(colIdx)
        ? this.removeCommas(value)
        : value;
    }

    try {
      return value == null ? "" : String(value);
    } catch (error) {
      return "";
    }
  }

  private static readonly CHECKED_UID_COLUMNS = ["19", "69", "71"];

  private resolveTempUids(
    uidMap: UidMap,
    rowObject: Record<string, string>,
    rowIdx?: number,
  ): [UidMap, Record<string, string>] {
    const { maxTempUid } = this.uidConfig;

    const factUidIdx = "1";
    const lhObjUidIdx = "2";
    const rhObjUidIdx = "15";
    const relTypeUidIdx = "60";
    const collectionUidIdx = "50";
    const uomUidIdx = "66";
    const successorUidIdx = "67";
    const uidIndices = [
      factUidIdx,
      lhObjUidIdx,
      rhObjUidIdx,
      relTypeUidIdx,
      collectionUidIdx,
      uomUidIdx,
      successorUidIdx,
    ];

    const currentRow = { ...rowObject };
    const currentMap = {
      ...uidMap,
      entityMappings: { ...uidMap.entityMappings },
      factMappings: { ...uidMap.factMappings },
    };

    const classify = (idx: string) => {
      try {
        return classifySeedUidCell(currentRow[idx], maxTempUid);
      } catch (error) {
        if (error instanceof SeedUidCellError) {
          const where = rowIdx === undefined ? "" : `row ${rowIdx}, `;
          throw new SeedRowRefusedError(
            `${where}column ${idx}: ${error.message}`,
          );
        }
        throw error;
      }
    };

    for (const idx of BatchService.CHECKED_UID_COLUMNS) {
      if (idx in currentRow) classify(idx);
    }

    for (const idx of uidIndices) {
      if (idx in currentRow) {
        const cell = classify(idx);

        if (cell.kind === "uid") {
          currentRow[idx] = cell.uid;
        } else if (cell.kind === "empty") {
          currentRow[idx] = "";
        } else {
          const tempUid = cell.key;
          const isFactUid = idx === factUidIdx || idx === successorUidIdx;
          const mappings = isFactUid
            ? currentMap.factMappings
            : currentMap.entityMappings;

          if (mappings[tempUid] !== undefined) {
            currentRow[idx] = String(mappings[tempUid]);
          } else {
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
              `Mapping temp UID ${tempUid} (col ${idx}, ${isFactUid ? "fact" : "entity"}) to permanent UID ${nextPermUid}`,
            );
          }
        }
      }
    }

    return [currentMap, currentRow];
  }

  private static readonly FULL_DEFINITION_COL = "4";
  private static readonly REL_TYPE_UID_COL = "60";
  private static readonly RH_OBJECT_NAME_COL = "201";
  private static readonly METHOD_DEF_KIND_NAME = "Relica method definition";

  private static readonly FULL_DEFINITION_TOKEN = /@\{(-?\d+)\}/g;

  private isMethodDefinitionRow(rowObject: Record<string, string>): boolean {
    return (
      rowObject[BatchService.REL_TYPE_UID_COL] === "1225" &&
      rowObject[BatchService.RH_OBJECT_NAME_COL] ===
        BatchService.METHOD_DEF_KIND_NAME
    );
  }

  private substituteFullDefinitionTokens(
    fullDef: string,
    uidMap: UidMap,
  ): string {
    if (!fullDef || !fullDef.includes("@{")) {
      return fullDef;
    }
    return fullDef.replace(
      BatchService.FULL_DEFINITION_TOKEN,
      (_match, tempUid: string) => {
        const permUid = uidMap.entityMappings[tempUid];
        if (permUid === undefined) {
          throw new TokenSubstitutionError(
            `Unresolvable token @{${tempUid}} in method-definition full_definition: ` +
              `temp UID ${tempUid} has no mapping in this file. Tokens may only ` +
              `reference temp UIDs introduced by earlier rows of the same seed file.`,
          );
        }
        console.log(
          `Substituting full_definition token @{${tempUid}} -> ${permUid}`,
        );
        return String(permUid);
      },
    );
  }

  private processRow(
    uidMap: UidMap,
    rowData: any[],
    rowIdx: number,
    columnIds: string[],
  ): [UidMap, string[] | null] {
    try {
      if (!rowData || rowData.length === 0) {
        return [uidMap, null];
      }

      const isBlank = rowData.every(
        (cell) =>
          cell === null ||
          cell === undefined ||
          (typeof cell === "string" && cell.trim() === ""),
      );

      if (isBlank) {
        return [uidMap, null];
      }

      const normalizedRow = rowData.map((value, idx) =>
        this.normalizeValue(parseInt(columnIds[idx]), value),
      );

      const rowObject: Record<string, string> = {};
      columnIds.forEach((colId, index) => {
        rowObject[colId] = normalizedRow[index] || "";
      });

      const status = (rowObject["8"] || "").trim();
      if (HISTORY_STATUSES.includes(status.toLowerCase())) {
        throw new SeedRowRefusedError(
          `row ${rowIdx} has status "${status}": a seed loads current facts only (replaced, history and deleted are written by the platform when a fact ends)`,
        );
      }

      const [updatedMap, resolvedObject] = this.resolveTempUids(
        uidMap,
        rowObject,
        rowIdx,
      );

      const fullDefCol = BatchService.FULL_DEFINITION_COL;
      if (
        this.isMethodDefinitionRow(resolvedObject) &&
        resolvedObject[fullDefCol]
      ) {
        resolvedObject[fullDefCol] = this.substituteFullDefinitionTokens(
          resolvedObject[fullDefCol],
          updatedMap,
        );
      }

      const resolvedRow = columnIds.map((colId) => resolvedObject[colId]);

      return [updatedMap, resolvedRow];
    } catch (error) {
      if (
        error instanceof TokenSubstitutionError ||
        error instanceof SeedRowRefusedError
      ) {
        throw error;
      }
      throw new SeedRowRefusedError(
        `row ${rowIdx}: the row can't be read (${error.message})`,
      );
    }
  }

  private xlsToCsv(
    xlsFilePath: string,
    csvOutputPath: string,
    startCounters?: UidCounters,
    seenFactUids: Map<string, string> = new Map(),
  ): ProcessResult {
    console.log(`Processing XLS file: ${xlsFilePath} -> ${csvOutputPath}`);
    const file = path.basename(xlsFilePath);
    const report = emptyReport(file);
    const problems: SeedProblem[] = [];

    let uidMap: UidMap = {
      entityMappings: {},
      factMappings: {},
      nextFreeUid: startCounters?.nextFreeUid ?? this.uidConfig.minFreeUid,
      nextFreeFactUid:
        startCounters?.nextFreeFactUid ?? this.uidConfig.minFreeFactUid,
    };
    const endUidCounters = (): UidCounters => ({
      nextFreeUid: uidMap.nextFreeUid,
      nextFreeFactUid: uidMap.nextFreeFactUid,
    });

    try {
      const headerRowsToSkip = 3;

      const workbook = XLSX.readFile(xlsFilePath);
      const sheetNames = workbook.SheetNames;

      console.log(`Available sheets in ${xlsFilePath}:`, sheetNames);

      if (sheetNames.length === 0) {
        throw new Error(`No sheets found in workbook ${xlsFilePath}`);
      }

      const firstSheetName = sheetNames[0];
      console.log(`Using first sheet: ${firstSheetName}`);
      const worksheet = workbook.Sheets[firstSheetName];

      function resolveSimpleFormulas(sheet) {
        Object.keys(sheet).forEach((addr) => {
          if (addr[0] === "!") return;

          const cell = sheet[addr];
          if (cell && cell.f && !cell.v) {
            const formula = cell.f.trim();
            const match = formula.match(/^\$?([A-Z]+)\$?([0-9]+)$/);
            if (match) {
              const cellAddr = match[1] + match[2];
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

      resolveSimpleFormulas(worksheet);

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
          error: "the file has no data rows (only its header rows)",
          endUidCounters: endUidCounters(),
          report,
        };
      }

      const columnIdRow = allRows[1];
      if (!columnIdRow) {
        throw new Error("Missing column ID row (expected at row index 1)");
      }

      const columnIds = Array.from(columnIdRow, (val) => {
        if (typeof val === "number" && Number.isInteger(val)) {
          return String(val);
        }
        return String(val || "");
      });

      console.log(`Using column IDs as CSV headers: ${columnIds.join(", ")}`);

      for (const column of SEED_REQUIRED_COLUMNS) {
        if (!columnIds.includes(column)) {
          problems.push({
            file,
            column,
            reason: `the file has no column ${column}, which every seed file needs (its column IDs are in the second row)`,
          });
        }
      }
      const essentialColumns = Object.keys(SEED_ESSENTIAL_UID_COLUMNS).filter(
        (column) => columnIds.includes(column),
      );

      const dataRows = allRows.slice(headerRowsToSkip);
      const isBlankRow = (row: any[]) =>
        !row ||
        row.every(
          (cell) =>
            cell === null ||
            cell === undefined ||
            (typeof cell === "string" && cell.trim() === ""),
        );
      let end = dataRows.length;
      while (end > 0 && isBlankRow(dataRows[end - 1])) end--;

      const processedRows: string[][] = [];
      const sheetRows: number[] = [];
      let blankRun = 0;
      let afterLongBlankRun = false;
      for (let i = 0; i < end; i++) {
        const sheetRow = i + headerRowsToSkip + 1;
        const [updatedMap, processedRow] = this.processRow(
          uidMap,
          dataRows[i],
          sheetRow,
          columnIds,
        );
        uidMap = updatedMap;

        if (!processedRow) {
          report.blankRows++;
          blankRun++;
          continue;
        }
        if (blankRun >= 10) afterLongBlankRun = true;
        blankRun = 0;
        report.rowsRead++;
        if (afterLongBlankRun) report.rowsAfterBlankRun10++;

        const rowProblems: SeedProblem[] = [];
        for (const column of essentialColumns) {
          if (processedRow[columnIds.indexOf(column)] === "") {
            rowProblems.push({
              file,
              row: sheetRow,
              column,
              reason: `the ${SEED_ESSENTIAL_UID_COLUMNS[column]} is empty: every fact needs its fact, left object, relation and right object UIDs`,
            });
          }
        }

        const factUid = columnIds.includes("1")
          ? processedRow[columnIds.indexOf("1")]
          : "";
        const here = `${file}, row ${sheetRow}`;
        if (factUid !== "") {
          const taken = seenFactUids.get(factUid);
          if (taken !== undefined) {
            rowProblems.push({
              file,
              row: sheetRow,
              column: "1",
              reason: `fact UID ${factUid} is already taken by ${taken}`,
            });
          } else {
            seenFactUids.set(factUid, here);
          }
        }

        if (rowProblems.length > 0) {
          problems.push(...rowProblems);
          report.refused++;
          continue;
        }
        processedRows.push(processedRow);
        sheetRows.push(sheetRow);
      }

      if (report.rowsRead === 0) {
        console.warn(
          `No data rows found in ${xlsFilePath} after skipping ${headerRowsToSkip} headers`,
        );
        return {
          success: false,
          status: "no-data",
          error: "the file has no data rows (only its header rows)",
          endUidCounters: endUidCounters(),
          report,
        };
      }

      const csvContent = [columnIds, ...processedRows]
        .map((row) =>
          row
            .map((cell) => {
              const cellStr = String(cell || "");
              return `"${cellStr.replace(/"/g, '""')}"`;
            })
            .join(","),
        )
        .join("\n");

      fs.writeFileSync(csvOutputPath, csvContent, "utf8");

      console.log(
        `Successfully generated CSV: ${csvOutputPath} (${processedRows.length} data rows, ${report.blankRows} blank rows skipped)`,
      );
      return {
        success: true,
        status: "success",
        csvPath: csvOutputPath,
        endUidCounters: endUidCounters(),
        problems,
        report,
        sheetRows,
      };
    } catch (error) {
      if (error instanceof TokenSubstitutionError) {
        console.error(
          `Token substitution failed in ${xlsFilePath}: ${error.message}`,
        );
        throw error;
      }
      if (error instanceof SeedRowRefusedError) {
        const refused = new SeedRowRefusedError(
          `Seed file ${file}, ${error.message}`,
        );
        console.error(refused.message);
        throw refused;
      }
      console.error(`Failed to process XLS file: ${xlsFilePath}`, error);
      return {
        success: false,
        status: "error",
        error: `the file can't be read (${error.message})`,
        endUidCounters: endUidCounters(),
        report,
      };
    }
  }

  public prepareSeedFiles(): PreparedSeedFile[] {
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

    if (!fs.existsSync(seedDir)) {
      console.error(`Seed directory not found: ${seedDir}`);
      return [];
    }

    const files = fs.readdirSync(seedDir);
    const xlsFiles = files.filter((file) => /\.xlsx?$/i.test(file)).sort();

    if (xlsFiles.length === 0) {
      console.warn(`No XLS(X) files found in seed directory: ${seedDir}`);
      return [];
    }

    console.log(`Found ${xlsFiles.length} XLS(X) files. Processing...`);
    console.log(`XLS files:`, xlsFiles);

    if (!fs.existsSync(csvDir)) {
      console.log(`Creating CSV output directory: ${csvDir}`);
      fs.mkdirSync(csvDir, { recursive: true });
    }

    let uidCounters: UidCounters = {
      nextFreeUid: this.uidConfig.minFreeUid,
      nextFreeFactUid: this.uidConfig.minFreeFactUid,
    };
    const seenFactUids = new Map<string, string>();
    const prepared: PreparedSeedFile[] = [];
    const reports: SeedFileReport[] = [];
    const problems: SeedProblem[] = [];
    xlsFiles.forEach((xlsFile, idx) => {
      const csvFileName = `${idx}.csv`;
      const xlsPath = path.join(seedDir, xlsFile);
      const csvPath = path.join(csvDir, csvFileName);

      console.log(`Processing ${xlsPath} to ${csvPath}`);
      const result = this.xlsToCsv(xlsPath, csvPath, uidCounters, seenFactUids);
      if (result.endUidCounters) {
        uidCounters = result.endUidCounters;
      }
      const report = result.report ?? emptyReport(xlsFile);
      reports.push(report);

      if (!result.success || !result.csvPath) {
        problems.push({
          file: xlsFile,
          reason: result.error ?? "the file can't be read",
        });
        return;
      }
      problems.push(...(result.problems ?? []));
      prepared.push({
        file: xlsFile,
        csvPath: result.csvPath,
        sheetRows: result.sheetRows ?? [],
        report,
      });
    });

    if (problems.length > 0) {
      console.error(
        `The seed files have ${problems.length} problem(s); nothing was loaded:`,
      );
      for (const problem of problems) {
        console.error(`  ${describeSeedProblem(problem)}`);
      }
      throw new SeedLoadError(problems, reports);
    }

    console.log(`Prepared ${prepared.length} of ${xlsFiles.length} XLS files`);
    return prepared;
  }

  public processSeedDirectory(): string[] {
    return this.prepareSeedFiles().map((file) => file.csvPath);
  }

  private sourceOf(csvPath: string, source?: CsvSource): CsvSource {
    return source ?? { file: path.basename(csvPath), rows: [] };
  }

  private rowOf(source: CsvSource, i: number): number | undefined {
    return source.rows[i - 1];
  }

  private parseSeedCsv(csvPath: string): string[][] {
    const { parse } = require("csv-parse/sync");
    const data = fs.readFileSync(csvPath, "utf8");
    return parse(data, {
      delimiter: ",",
      quote: '"',
      escape: '"',
      relax_quotes: true,
      skip_empty_lines: true,
      trim: true,
    });
  }

  private async loadEntitiesToPostgres(
    csvPath: string,
    source?: CsvSource,
    counts = { loaded: 0, alreadyPresent: 0 },
  ): Promise<{ loaded: number; alreadyPresent: number }> {
    const from = this.sourceOf(csvPath, source);
    console.log(`Loading entities from CSV: ${csvPath}`);
    const records = this.parseSeedCsv(csvPath);
    if (records.length < 2) {
      return counts;
    }

    const headers = records[0];
    const idx2 = headers.indexOf("2");
    const idx15 = headers.indexOf("15");
    const missing = [
      ["2", idx2],
      ["15", idx15],
    ].filter(([, idx]) => idx === -1);
    if (missing.length > 0) {
      throw new SeedLoadError(
        missing.map(([column]) => ({
          file: from.file,
          column: String(column),
          reason: `the file has no column ${column}, which every seed file needs`,
        })),
      );
    }

    const firstRow = new Map<string, number | undefined>();
    for (let i = 1; i < records.length; i++) {
      for (const idx of [idx2, idx15]) {
        const uid = records[i][idx]?.replace(/,/g, "").trim();
        if (uid && !firstRow.has(uid)) firstRow.set(uid, this.rowOf(from, i));
      }
    }

    for (const [uid, row] of firstRow) {
      let rowCount: number | null | undefined;
      try {
        const result = await this.postgresService.query(
          `INSERT INTO entities (uid, name, created_at, updated_at) 
           VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) 
           ON CONFLICT (uid) DO NOTHING`,
          [uid, `Entity_${uid}`],
        );
        rowCount = result?.rowCount;
      } catch (error) {
        throw new SeedLoadError([
          {
            file: from.file,
            row,
            reason: `entity ${uid} can't be inserted: ${error.message}`,
          },
        ]);
      }
      if (rowCount === 1) {
        counts.loaded++;
      } else if (rowCount === 0) {
        counts.alreadyPresent++;
      } else {
        throw new SeedLoadError([
          {
            file: from.file,
            row,
            reason: `inserting entity ${uid} reported ${rowCount} rows, not 1`,
          },
        ]);
      }
    }

    return counts;
  }

  private parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        result.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }

    result.push(current.trim());

    return result;
  }

  private async loadFactsToPostgres(
    csvPath: string,
    source?: CsvSource,
    counts = { loaded: 0 },
  ): Promise<{ loaded: number }> {
    const from = this.sourceOf(csvPath, source);
    console.log(`Loading facts from CSV: ${csvPath}`);
    const records = this.parseSeedCsv(csvPath);
    console.log(`Total rows in CSV: ${records.length}`);

    const headers = records[0] ?? [];
    const missing = SEED_REQUIRED_COLUMNS.filter(
      (column) => !headers.includes(column),
    );
    if (missing.length > 0) {
      throw new SeedLoadError(
        missing.map((column) => ({
          file: from.file,
          column,
          reason: `the file has no column ${column}, which every seed file needs`,
        })),
      );
    }
    const recordCount = Math.max(records.length - 1, 0);
    if (source && recordCount !== source.rows.length) {
      throw new SeedLoadError([
        {
          file: from.file,
          reason: `its CSV has ${recordCount} records for ${source.rows.length} rows read`,
        },
      ]);
    }

    const idx0 = headers.indexOf("0");
    const idx69 = headers.indexOf("69");
    const idx54 = headers.indexOf("54");
    const idx71 = headers.indexOf("71");
    const idx16 = headers.indexOf("16");
    const idx2 = headers.indexOf("2");
    const idx44 = headers.indexOf("44");
    const idx101 = headers.indexOf("101");
    const idx1 = headers.indexOf("1");
    const idx60 = headers.indexOf("60");
    const idx3 = headers.indexOf("3");
    const idx15 = headers.indexOf("15");
    const idx45 = headers.indexOf("45");
    const idx201 = headers.indexOf("201");
    const idx65 = headers.indexOf("65");
    const idx4 = headers.indexOf("4");
    const idx66 = headers.indexOf("66");
    const idx7 = headers.indexOf("7");
    const idx14 = headers.indexOf("14");
    const idx8 = headers.indexOf("8");
    const idx67 = headers.indexOf("67");
    const idx9 = headers.indexOf("9");
    const idx10 = headers.indexOf("10");
    const idx12 = headers.indexOf("12");
    const idx13 = headers.indexOf("13");
    const idx50 = headers.indexOf("50");
    const idx68 = headers.indexOf("68");
    const idx19 = headers.indexOf("19");
    const idx18 = headers.indexOf("18");

    for (let i = 1; i < records.length; i++) {
      const values = records[i];
      const row = this.rowOf(from, i);

      const factUid = values[idx1]?.replace(/,/g, "") || null;
      const lhObjectUid = values[idx2]?.replace(/,/g, "") || null;
      const rhObjectUid = values[idx15]?.replace(/,/g, "") || null;
      const relTypeUid = values[idx60]?.replace(/,/g, "") || null;

      const empty = [
        ["1", factUid],
        ["2", lhObjectUid],
        ["60", relTypeUid],
        ["15", rhObjectUid],
      ].filter(([, uid]) => !uid);
      if (empty.length > 0) {
        throw new SeedLoadError(
          empty.map(([column]) => ({
            file: from.file,
            row,
            column,
            reason: `the ${SEED_ESSENTIAL_UID_COLUMNS[column]} is empty: every fact needs its fact, left object, relation and right object UIDs`,
          })),
        );
      }

      let rowCount: number | null | undefined;
      try {
        const result = await this.postgresService.query(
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
            values[idx0]?.replace(/,/g, "") || null,
            values[idx69]?.replace(/,/g, "") || null,
            values[idx54] || null,
            values[idx71]?.replace(/,/g, "") || null,
            values[idx16] || null,
            lhObjectUid,
            values[idx44] || null,
            values[idx101] || null,
            null,
            null,
            relTypeUid,
            values[idx3] || null,
            rhObjectUid,
            values[idx45] || null,
            values[idx201] || null,
            null,
            null,
            values[idx65] || null,
            values[idx4] || null,
            values[idx66]?.replace(/,/g, "") || null,
            values[idx7] || null,
            values[idx14] || null,
            values[idx8] || "pending",
            values[idx67]?.replace(/,/g, "") || null,
            utcMidnight(values[idx9]),
            utcMidnight(values[idx10]),
            values[idx12] || null,
            values[idx13] || null,
            values[idx50]?.replace(/,/g, "") || null,
            values[idx68] || null,
            values[idx19]?.replace(/,/g, "") || null,
            values[idx18] || null,
            null,
          ],
        );
        rowCount = result?.rowCount;
      } catch (error) {
        throw new SeedLoadError([
          {
            file: from.file,
            row,
            reason: `fact ${factUid} can't be inserted: ${error.message}`,
          },
        ]);
      }
      if (rowCount === 0) {
        throw new SeedLoadError([
          {
            file: from.file,
            row,
            column: "1",
            reason: `fact UID ${factUid} is already taken in the database, so the fact wasn't loaded`,
          },
        ]);
      }
      if (rowCount !== 1) {
        throw new SeedLoadError([
          {
            file: from.file,
            row,
            reason: `inserting fact ${factUid} reported ${rowCount} rows, not 1`,
          },
        ]);
      }
      counts.loaded++;
    }

    return counts;
  }

  public async seedDatabase(): Promise<{
    success: boolean;
    error?: string;
    statistics?: SeedStatistics;
  }> {
    try {
      console.log("Starting database seeding process...");

      const isEmpty = await this.postgresService.isDatabaseEmpty();
      if (!isEmpty) {
        console.log(
          "PostgreSQL database already contains data. Skipping seeding.",
        );
        return { success: true };
      }

      let prepared: PreparedSeedFile[];
      try {
        prepared = this.prepareSeedFiles();
      } catch (error) {
        if (error instanceof SeedLoadError) {
          return this.seedFailed(error.message, error.files);
        }
        throw error;
      }
      if (prepared.length === 0) {
        console.log("No CSV files generated. Skipping database loading.");
        return { success: false, error: "No CSV files to process" };
      }

      console.log(`Generated ${prepared.length} CSV files for import.`);
      const reports = prepared.map((file) => file.report);

      for (const file of prepared) {
        console.log(`\n--- Loading ${file.file} ---`);
        const source = { file: file.file, rows: file.sheetRows };
        try {
          await this.loadEntitiesToPostgres(
            file.csvPath,
            source,
            file.report.entities,
          );
          await this.loadFactsToPostgres(
            file.csvPath,
            source,
            file.report.facts,
          );
        } catch (error) {
          if (error instanceof SeedLoadError) {
            file.report.refused += 1;
            return this.seedFailed(error.message, reports);
          }
          throw error;
        }
      }

      const statistics = this.seedStatistics(reports);
      this.logSeedReport(statistics);
      console.log("\n✅ Database seeding completed successfully.");
      return { success: true, statistics };
    } catch (error) {
      console.error("Error during database seeding:", error);
      return { success: false, error: error.message };
    }
  }

  private seedFailed(
    error: string,
    reports: SeedFileReport[],
  ): { success: false; error: string; statistics: SeedStatistics } {
    const statistics = this.seedStatistics(reports);
    this.logSeedReport(statistics);
    console.error(`\n❌ Database seeding refused: ${error}`);
    return { success: false, error, statistics };
  }

  private seedStatistics(files: SeedFileReport[]): SeedStatistics {
    const sum = (pick: (report: SeedFileReport) => number) =>
      files.reduce((total, report) => total + pick(report), 0);
    return {
      files,
      totals: {
        files: files.length,
        rowsRead: sum((r) => r.rowsRead),
        blankRows: sum((r) => r.blankRows),
        rowsAfterBlankRun10: sum((r) => r.rowsAfterBlankRun10),
        refused: sum((r) => r.refused),
        facts: { loaded: sum((r) => r.facts.loaded) },
        entities: {
          loaded: sum((r) => r.entities.loaded),
          alreadyPresent: sum((r) => r.entities.alreadyPresent),
        },
      },
    };
  }

  private logSeedReport({ files, totals }: SeedStatistics) {
    console.log("\n=== Database Seeding Report ===");
    const line = (r: SeedFileReport | (typeof totals & { file: string })) =>
      `${r.file}: ${r.rowsRead} rows read, ${r.facts.loaded} loaded, ${r.refused} refused` +
      ` (${r.blankRows} blank rows skipped; entities ${r.entities.loaded} inserted, ${r.entities.alreadyPresent} already present)`;
    for (const report of files) console.log(`  ${line(report)}`);
    console.log(`  ${line({ ...totals, file: `All ${totals.files} files` })}`);
  }
}
