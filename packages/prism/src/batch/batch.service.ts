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

// Temp mappings are keyed by the temp cell's text ("523", "-943001"); the
// counters stay numbers inside the loader and become UID text only when
// written into a cell (#34).
export interface UidMap {
  entityMappings: Record<string, number>;
  factMappings: Record<string, number>;
  nextFreeUid: number;
  nextFreeFactUid: number;
}

// Allocation counters threaded across files in a seed run. Temp UIDs are
// file-local identifiers (entityMappings/factMappings reset per file), but
// the counters must be monotonic across the whole corpus or two files would
// allocate the same permanent UIDs (#790).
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
  // What the file alone shows is wrong: a missing column, an empty fact,
  // left, right or relation UID, a fact UID already taken. The CSV is still
  // written; the seed run collects these from every file and refuses before
  // anything is inserted (#15).
  problems?: SeedProblem[];
  report?: SeedFileReport;
  // The spreadsheet row of each CSV record, in order (#15)
  sheetRows?: number[];
}

/**
 * Something in a seed file that stops the run (#15). `row` is the
 * spreadsheet's own row number (the first data row is row 4) and `column`
 * the Gellish column ID; a problem with the file as a whole has neither.
 */
export interface SeedProblem {
  file: string;
  row?: number;
  column?: string;
  reason: string;
}

/**
 * What a seed run did with one file (#15). Every data row read is loaded or
 * refused; a blank row inside the data is skipped under the named rule
 * "blank row" and counted here, and an entity some earlier row already
 * inserted is counted as already present.
 */
export interface SeedFileReport {
  file: string;
  // Data rows that aren't blank
  rowsRead: number;
  // Blank rows inside the data, skipped (rule "blank row")
  blankRows: number;
  // Rows read after a run of 10 or more blank rows, where the loader used
  // to stop reading the sheet (#21's lore); counted, not refused
  rowsAfterBlankRun10: number;
  refused: number;
  facts: { loaded: number };
  entities: { loaded: number; alreadyPresent: number };
}

/** A seed run's report: one entry per file, and their totals (#15). */
export interface SeedStatistics {
  files: SeedFileReport[];
  totals: Omit<SeedFileReport, "file"> & { files: number };
}

/** A seed file's name and the spreadsheet row of each CSV record (#15). */
export interface CsvSource {
  file: string;
  rows: number[];
}

/** A converted seed file, ready to load (#15). */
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

/** How many problems a seed refusal's message lists; the log has them all. */
export const SEED_PROBLEMS_SHOWN = 10;

/**
 * A seed run refused (#15): one or more problems, each naming its file and,
 * when it has one, its row and column. `files` is the report of every file
 * so far, with the rows each refused.
 */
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

// An unresolvable @{N} token in a method-definition full_definition is a
// seed-authoring error and must fail the file load, never silently pass
// through into the graph (#790).
export class TokenSubstitutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenSubstitutionError";
  }
}

/**
 * A loaded date for a timestamptz column (#1453): the day as UTC midnight
 * text, so the stored instant doesn't depend on the database session's time
 * zone (a bare date would be read in it). Empty is NULL.
 */
export function utcMidnight(day: string | null | undefined): string | null {
  if (!day) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00Z` : day;
}

// A seed row whose status says the fact has ended (replaced, history,
// deleted) is an authoring error: a seed loads current facts, and a fact's
// history is written by the platform when it ends. It fails the seed run
// before anything loads (#1452).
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
      // An environment value arrives as text: these are counters, not UIDs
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

  // The UID and number columns: sequence (0), fact (1), left object (2),
  // right object (15), validity context (19), collection (50), relation (60),
  // unit (66), successor (67), language (69) and left context (71). The
  // same columns loadFactsToPostgres reads as numbers (#38).
  private static readonly NUMERIC_COLUMNS = new Set([
    0, 1, 2, 15, 19, 50, 60, 66, 67, 69, 71,
  ]);

  private removeCommas(value: string): string {
    return value ? value.replace(/,/g, "") : "";
  }

  private formatDate(value: any): string {
    // Empty date cells must stay empty — String(null/undefined) would
    // produce literal "null"/"undefined" in the CSV
    if (value === null || value === undefined) {
      return "";
    }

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

  /**
   * A start of validity (column 9) or date of latest change (column 10) as
   * `YYYY-MM-DD`, or "" when the cell isn't a calendar day (#1452). Text
   * is matched against the shapes the library files use and its day is
   * checked against its month, never handed to `new Date`, which rolls an
   * impossible day over (2023-02-31 becomes 2023-03-03) and reads local
   * time. A Date object or an Excel number goes to formatDate as before.
   */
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
      // formatDate's rule for two-digit years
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
    if (year < 1) return ""; // no year 0 (#1453; migration 036 agrees)
    if (month < 1 || month > 12 || day < 1 || day > daysIn[month - 1]) {
      return "";
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${year}-${pad(month)}-${pad(day)}`;
  }

  private normalizeValue(colIdx: number, value: any): string {
    // Columns 9 and 10 are date columns (effective_from and latest_update);
    // a cell that isn't a date is blanked (#1452)
    if (colIdx === 9 || colIdx === 10) {
      return this.dateOrBlank(value);
    }

    // A number cell is read as formatted text (raw: false), so a UID or a
    // number can arrive with thousands separators ("1,005,738"): those
    // columns lose their commas. Every other column is text (definitions,
    // names, remarks …) and is kept as written (#38).
    if (typeof value === "string") {
      return BatchService.NUMERIC_COLUMNS.has(colIdx)
        ? this.removeCommas(value)
        : value;
    }

    // Default: convert to string safely. Null/undefined become "" but
    // numeric 0 must survive as "0" (value || "" would swallow it).
    try {
      return value == null ? "" : String(value);
    } catch (error) {
      // If toString() throws an error, return empty string
      return "";
    }
  }

  // UID columns read by shape but never mapped: validity context (19),
  // language (69) and left context (71) always name existing things (#34).
  private static readonly CHECKED_UID_COLUMNS = ["19", "69", "71"];

  /**
   * Map file-local temp UIDs in a row's UID columns to permanent UIDs.
   * Every UID cell is read by its shape, as text (`classifySeedUidCell`,
   * #34): a temp is 1 to maxTempUid - 1, or any negative number (real UIDs
   * are always positive). Negative temps give seed authors an unbounded,
   * collision-proof namespace; the convention for new blocks is
   * -(issue# * 1000 + n), e.g. #943 uses -943001, -943002, ... Positive
   * temps stay below maxTempUid (the ceiling can never rise: library UID
   * 1146 appears in UID cells). A `#` number passes through as written;
   * 0, a leading zero, a non-canonical `#` number or other text refuses
   * the whole run. An empty cell stays empty (no collection = global).
   */
  private resolveTempUids(
    uidMap: UidMap,
    rowObject: Record<string, string>,
    rowIdx?: number,
  ): [UidMap, Record<string, string>] {
    const { maxTempUid } = this.uidConfig;

    // Column names for UID columns (matching Clojure implementation)
    const factUidIdx = "1";
    const lhObjUidIdx = "2";
    const rhObjUidIdx = "15";
    const relTypeUidIdx = "60";
    const collectionUidIdx = "50";
    // UoM UID participates in temp mapping too: seed-minted units of measure
    // (e.g. #928 "persons") appear as temps in quantification rows. Library
    // UoM UIDs are all >= 570000 and no seed row carries a uom literal < 1000,
    // so mapping this column is inert for every pre-existing file.
    const uomUidIdx = "66";
    // The successor (column 67) names a FACT, so a temp there maps through
    // the fact mappings, to the fact that has that temp in column 1 (#1452).
    // Only 030 has a successor today, a permanent UID, so this is inert for
    // every present file.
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
              `Mapping temp UID ${tempUid} (col ${idx}, ${isFactUid ? "fact" : "entity"}) to permanent UID ${nextPermUid}`,
            );
          }
        }
      }
    }

    return [currentMap, currentRow];
  }

  // Column IDs (Gellish layout) used by the method-definition gate and
  // token substitution
  private static readonly FULL_DEFINITION_COL = "4";
  private static readonly REL_TYPE_UID_COL = "60";
  private static readonly RH_OBJECT_NAME_COL = "201";
  private static readonly METHOD_DEF_KIND_NAME = "Relica method definition";

  // @{N} — seed-file token referencing temp UID N, substituted with the
  // allocated permanent UID. Reserved for full_definition DSL on
  // method-definition rows; must not appear in prose definitions.
  // N may be negative (see the temp-UID convention on resolveTempUids).
  private static readonly FULL_DEFINITION_TOKEN = /@\{(-?\d+)\}/g;

  /**
   * True when the row classifies an entity as a Relica method definition
   * (rel 1225 against the method-def kind). Gated by rh_object_name string
   * match — the method-def kind itself is a temp UID in seed space, so the
   * resolved rh UID is not knowable without a lookahead pass.
   */
  private isMethodDefinitionRow(rowObject: Record<string, string>): boolean {
    return (
      rowObject[BatchService.REL_TYPE_UID_COL] === "1225" &&
      rowObject[BatchService.RH_OBJECT_NAME_COL] ===
        BatchService.METHOD_DEF_KIND_NAME
    );
  }

  /**
   * Substitute @{N} temp-UID tokens in a method-definition full_definition
   * with the permanent UIDs allocated for this file. Temp UIDs are
   * file-local, so a token can only reference a temp already introduced by
   * an earlier row of the SAME file. Unknown token -> hard load error.
   * Token-free input is returned byte-identical.
   */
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
        // Looked up by the token's text, the same key as the temp cell's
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
      // A blank row inside the data is skipped; the caller counts it under
      // the rule "blank row" (#15). `rowIdx` is the spreadsheet's own row.
      if (!rowData || rowData.length === 0) {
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

      // 2b. Refuse a row whose status says the fact has ended (#1452)
      const status = (rowObject["8"] || "").trim();
      if (HISTORY_STATUSES.includes(status.toLowerCase())) {
        throw new SeedRowRefusedError(
          `row ${rowIdx} has status "${status}": a seed loads current facts only (replaced, history and deleted are written by the platform when a fact ends)`,
        );
      }

      // 3. Resolve temporary UIDs on object
      const [updatedMap, resolvedObject] = this.resolveTempUids(
        uidMap,
        rowObject,
        rowIdx,
      );

      // 3b. Method-definition rows may embed @{N} temp-UID tokens in their
      // full_definition DSL — substitute from this file's mappings (#790).
      // All other rows pass through untouched (prose definitions).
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

      // 4. Convert resolved object back to array for CSV output
      const resolvedRow = columnIds.map((colId) => resolvedObject[colId]);

      return [updatedMap, resolvedRow];
    } catch (error) {
      if (
        error instanceof TokenSubstitutionError ||
        error instanceof SeedRowRefusedError
      ) {
        // Seed-authoring error: fail the file load, don't drop the row
        throw error;
      }
      // Anything else that goes wrong with a row refuses the run too: only a
      // blank row returns null (#15)
      throw new SeedRowRefusedError(
        `row ${rowIdx}: the row can't be read (${error.message})`,
      );
    }
  }

  /**
   * Convert one seed workbook to the CSV the loaders read, mapping temp UIDs.
   * A refused row (#34's UID cells, #1452's statuses, an unresolvable token)
   * throws at once. What else the file alone shows is wrong comes back in
   * `problems`, beside `success`, so the run can list every problem of
   * every file before it inserts anything (#15): a missing required column,
   * an empty fact, left, right or relation UID, and a fact UID that an
   * earlier row of the run (in `seenFactUids`) already has.
   */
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

    // Fresh temp-UID namespace per file, but allocation counters continue
    // from where the previous file left off (#790).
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
          error: "the file has no data rows (only its header rows)",
          endUidCounters: endUidCounters(),
          report,
        };
      }

      // Extract header rows for column IDs (row index 1, 0-based)
      const columnIdRow = allRows[1];
      if (!columnIdRow) {
        throw new Error("Missing column ID row (expected at row index 1)");
      }

      // Convert column IDs to strings, handling numbers properly
      const columnIds = Array.from(columnIdRow, (val) => {
        if (typeof val === "number" && Number.isInteger(val)) {
          return String(val); // Format integers without decimals
        }
        return String(val || "");
      });

      console.log(`Using column IDs as CSV headers: ${columnIds.join(", ")}`);

      // A required column the file doesn't have (#15)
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

      // Data rows, without the blank rows that end the sheet's range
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

      // Every data row is read: a blank row inside the data is skipped and
      // counted (rule "blank row"), however many follow one another (#15;
      // the loader used to stop at 10 in a row, dropping what came after)
      const processedRows: string[][] = [];
      const sheetRows: number[] = [];
      let blankRun = 0;
      let afterLongBlankRun = false;
      for (let i = 0; i < end; i++) {
        // The spreadsheet's own row number: the first data row is row 4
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

        // A fact needs its fact, left, right and relation UIDs (#15)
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

        // A fact UID is one fact's, in the whole run (#15)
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
        // Abort the whole seed run — loading the corpus minus this file
        // would silently produce a broken graph
        console.error(
          `Token substitution failed in ${xlsFilePath}: ${error.message}`,
        );
        throw error;
      }
      if (error instanceof SeedRowRefusedError) {
        // Abort the whole seed run, naming the file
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

  /**
   * Convert every seed file to CSV, in name order, and check them all before
   * anything is inserted (#15): a file that can't be read or has no data
   * rows, and every problem `xlsToCsv` finds, refuse the run together, in
   * one SeedLoadError. A seed directory that is missing or has no workbooks
   * gives no files.
   */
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

    // Check if seed directory exists
    if (!fs.existsSync(seedDir)) {
      console.error(`Seed directory not found: ${seedDir}`);
      return [];
    }

    // Find XLS files — sorted so UID allocation order is deterministic
    // across runs (counters thread across files, see #790)
    const files = fs.readdirSync(seedDir);
    const xlsFiles = files.filter((file) => /\.xlsx?$/i.test(file)).sort();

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

    // Process files, threading one monotonic counter pair across the whole
    // corpus so no two files allocate overlapping permanent UIDs (#790).
    // Temp-UID *mappings* stay per-file: the same temp number in two files
    // names two different entities.
    let uidCounters: UidCounters = {
      nextFreeUid: this.uidConfig.minFreeUid,
      nextFreeFactUid: this.uidConfig.minFreeFactUid,
    };
    const seenFactUids = new Map<string, string>();
    const prepared: PreparedSeedFile[] = [];
    const reports: SeedFileReport[] = [];
    const problems: SeedProblem[] = [];
    xlsFiles.forEach((xlsFile, idx) => {
      const csvFileName = `${idx}.csv`; // Sequential numbering (0.csv, 1.csv, etc.)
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

  /** The CSV of every seed file, after `prepareSeedFiles`' checks. */
  public processSeedDirectory(): string[] {
    return this.prepareSeedFiles().map((file) => file.csvPath);
  }

  /**
   * Where a CSV's records came from, for refusal messages (#15): the seed
   * file's name and the spreadsheet row of each record.
   */
  private sourceOf(csvPath: string, source?: CsvSource): CsvSource {
    return source ?? { file: path.basename(csvPath), rows: [] };
  }

  /** The spreadsheet row of CSV record `i` (1 is the first data record). */
  private rowOf(source: CsvSource, i: number): number | undefined {
    return source.rows[i - 1];
  }

  private parseSeedCsv(csvPath: string): string[][] {
    const { parse } = require("csv-parse/sync");
    const data = fs.readFileSync(csvPath, "utf8");
    // Parse CSV with proper handling of quoted fields
    return parse(data, {
      delimiter: ",",
      quote: '"',
      escape: '"',
      relax_quotes: true,
      skip_empty_lines: true,
      trim: true,
    });
  }

  /**
   * Load a seed CSV's entities (the distinct left and right objects) into
   * PostgreSQL. An entity some earlier file already inserted is counted
   * as already present (the rule "entity already present"), never as
   * loaded; an insert that fails refuses the run, naming the file, the
   * first row that names the entity, and the database's reason (#15).
   */
  private async loadEntitiesToPostgres(
    csvPath: string,
    source?: CsvSource,
    // Counted as the rows go in, so a refused run reports what loaded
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

    // Each entity once, with the first row that names it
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
        // Rule "entity already present": an earlier file has it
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
   * Load a seed CSV's facts into PostgreSQL. Every record is a fact: a
   * missing column, a record with an empty fact, left, right or relation
   * UID, an insert that fails, and a fact UID the table already has (the
   * insert's row count is 0, never counted as loaded) each refuse the run,
   * naming the file, the row and the reason (#15). The file checks in
   * `prepareSeedFiles` find all but a failed insert before anything is
   * inserted; these are the last guard.
   */
  private async loadFactsToPostgres(
    csvPath: string,
    source?: CsvSource,
    // Counted as the rows go in, so a refused run reports what loaded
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
    // Every row the sheet gave is a record here, no more and no fewer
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

    // Process data rows (skip header row)
    for (let i = 1; i < records.length; i++) {
      const values = records[i];
      const row = this.rowOf(from, i);

      // Extract fact data from CSV columns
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
            utcMidnight(values[idx9]), // effective_from
            utcMidnight(values[idx10]), // latest_update
            values[idx12] || null, // author
            values[idx13] || null, // reference
            values[idx50]?.replace(/,/g, "") || null, // collection_uid
            values[idx68] || null, // collection_name
            values[idx19]?.replace(/,/g, "") || null, // validity_context_uid
            values[idx18] || null, // validity_context_name
            // Source column 62 is TOPini's "facts inherited to subtypes of
            // related concepts" flag, not an intention (#1452)
            null, // intention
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

  /**
   * Seed an empty database from the seed files. The run succeeds only when
   * every data row of every file loads: a refused file or row fails it,
   * naming the file and the row or column (#15). `statistics.files`
   * reports, per file, rows read, loaded and refused, the blank rows
   * skipped and the entities inserted or already present, for a failed
   * run too (as far as it got).
   */
  public async seedDatabase(): Promise<{
    success: boolean;
    error?: string;
    statistics?: SeedStatistics;
  }> {
    try {
      console.log("Starting database seeding process...");

      // First check if PostgreSQL database is empty
      const isEmpty = await this.postgresService.isDatabaseEmpty();
      if (!isEmpty) {
        console.log(
          "PostgreSQL database already contains data. Skipping seeding.",
        );
        return { success: true };
      }

      // Convert and check every seed file before inserting anything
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

  /** One line per file: rows read, loaded and refused (#15) */
  private logSeedReport({ files, totals }: SeedStatistics) {
    console.log("\n=== Database Seeding Report ===");
    const line = (r: SeedFileReport | (typeof totals & { file: string })) =>
      `${r.file}: ${r.rowsRead} rows read, ${r.facts.loaded} loaded, ${r.refused} refused` +
      ` (${r.blankRows} blank rows skipped; entities ${r.entities.loaded} inserted, ${r.entities.alreadyPresent} already present)`;
    for (const report of files) console.log(`  ${line(report)}`);
    console.log(`  ${line({ ...totals, file: `All ${totals.files} files` })}`);
  }
}
