import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { BatchService } from "../batch.service";
import { SEED_REQUIRED_COLUMNS } from "../seed-columns";

/**
 * #15: a broken seed file or row fails the seed run, naming the file and
 * the row or column, and never passes silently. The run reads real
 * workbooks on disk through the real loader (`seedDatabase`), against a
 * stub of Postgres that answers an INSERT the way the table would: one row
 * written, or none when `ON CONFLICT … DO NOTHING` found the UID taken.
 *
 * Row numbers are the spreadsheet's own: two header rows and the
 * description row, so the first data row is row 4.
 */

type Row = Record<string, string | number>;

/** A row with nothing in it, as a seed author leaves one */
const BLANK: Row = {};

let rowSeq = 0;
/** A fact row with its fact, left, relation and right UIDs, all permanent */
function factRow(cells: Row = {}): Row {
  rowSeq += 1;
  return {
    "1": 1900000 + rowSeq,
    "2": 1200000 + rowSeq,
    "101": `thing ${rowSeq}`,
    "60": 1146,
    "3": "is a specialization of",
    "15": 730044,
    "201": "physical object",
    "8": "accepted",
    "50": 1000000000,
    "68": "test collection",
    ...cells,
  };
}

function writeWorkbook(
  dir: string,
  name: string,
  rows: Row[],
  columns: string[] = SEED_REQUIRED_COLUMNS,
): string {
  const header = columns.map((c) => `column ${c}`);
  const ids = columns.map((c) => Number(c));
  const described = columns.map((c) => `what column ${c} holds`);
  const data = rows.map((r) => columns.map((c) => (c in r ? r[c] : "")));
  const sheet = XLSX.utils.aoa_to_sheet([header, ids, described, ...data]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "facts");
  const file = path.join(dir, name);
  XLSX.writeFile(book, file);
  return file;
}

function configWith(overrides: Record<string, any> = {}) {
  return {
    get: jest.fn((key: string, fallback: any) =>
      key in overrides ? overrides[key] : fallback,
    ),
  } as any;
}

/**
 * Postgres as the loader meets it: an entity or fact UID inserted twice
 * writes nothing the second time (rowCount 0). `failing` makes the insert
 * of that fact throw; `taken` holds fact UIDs the table already has.
 */
function stubPostgres(options: { failing?: string; taken?: string[] } = {}) {
  const facts: string[] = [];
  const factUids = new Set<string>(options.taken ?? []);
  const entities = new Set<string>();
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    const uid = String(params[0]);
    if (sql.includes("INSERT INTO entities")) {
      const had = entities.has(uid);
      entities.add(uid);
      return { rows: [], rowCount: had ? 0 : 1 };
    }
    if (sql.includes("INSERT INTO facts")) {
      if (uid === options.failing) {
        throw new Error(
          'null value in column "rel_type_uid" violates not-null constraint',
        );
      }
      if (factUids.has(uid)) return { rows: [], rowCount: 0 };
      factUids.add(uid);
      facts.push(uid);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  return { query, facts, isDatabaseEmpty: jest.fn(async () => true) };
}

describe("Seed loader refusals (#15)", () => {
  let tmp: string;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seed-refusals-"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  /** A seed directory: each entry writes one file into it */
  const seedRun = async (
    write: Array<(dir: string) => void>,
    pg = stubPostgres(),
  ) => {
    const seedDir = fs.mkdtempSync(path.join(tmp, "seed-"));
    const csvDir = fs.mkdtempSync(path.join(tmp, "csv-"));
    for (const writeFile of write) writeFile(seedDir);
    const service = new BatchService(
      configWith({ PRISM_SEED_XLS_DIR: seedDir, PRISM_CSV_OUTPUT_DIR: csvDir }),
      pg as any,
    );
    const result = await service.seedDatabase();
    return { result, pg };
  };

  const file =
    (name: string, rows: Row[], columns?: string[]) => (dir: string) =>
      writeWorkbook(dir, name, rows, columns);

  it("fails the run naming the file and the column when a required column is missing", async () => {
    const without54 = SEED_REQUIRED_COLUMNS.filter((c) => c !== "54");
    const { result, pg } = await seedRun([
      file("099_no language.xlsx", [factRow()], without54),
    ]);

    expect(result.success).toBe(false);
    expect(result.error).toContain("Seed file 099_no language.xlsx, column 54");
    expect(pg.query).not.toHaveBeenCalled();
  });

  it("fails the run naming the file when a workbook can't be read", async () => {
    const { result, pg } = await seedRun([
      file("010_fine.xlsx", [factRow()]),
      (dir) =>
        fs.writeFileSync(
          path.join(dir, "020_broken.xlsx"),
          Buffer.concat([
            Buffer.from([0x50, 0x4b, 0x03, 0x04]),
            Buffer.from("not the rest of a workbook"),
          ]),
        ),
    ]);

    expect(result.success).toBe(false);
    expect(result.error).toContain(
      "Seed file 020_broken.xlsx: the file can't be read",
    );
    expect(pg.query).not.toHaveBeenCalled();
  });

  it("fails the run naming the file when a workbook has no data rows", async () => {
    const { result, pg } = await seedRun([
      file("010_fine.xlsx", [factRow()]),
      file("020_headers only.xlsx", []),
    ]);

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      "Seed file 020_headers only.xlsx: the file has no data rows (only its header rows)",
    );
    expect(pg.query).not.toHaveBeenCalled();
  });

  it("fails the run naming file, row and column when a fact, left, right or relation UID is empty", async () => {
    for (const column of ["1", "2", "15", "60"]) {
      const { result, pg } = await seedRun([
        file("099_facts.xlsx", [factRow(), factRow({ [column]: "" })]),
      ]);

      expect([column, result.success]).toEqual([column, false]);
      expect(result.error).toContain(
        `Seed file 099_facts.xlsx, row 5, column ${column}: the `,
      );
      expect(result.error).toContain("is empty");
      expect(pg.query).not.toHaveBeenCalled();
    }
  });

  it("fails the run naming file and row when an insert fails", async () => {
    const rows = [factRow(), factRow(), factRow()];
    const pg = stubPostgres({ failing: String(rows[1]["1"]) });
    const { result } = await seedRun([file("099_facts.xlsx", rows)], pg);

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      `Seed file 099_facts.xlsx, row 5: fact ${rows[1]["1"]} can't be inserted: null value in column "rel_type_uid" violates not-null constraint`,
    );
    // The run stops there: the row after it isn't loaded
    expect(pg.facts).toEqual([String(rows[0]["1"])]);
  });

  it("fails the run naming both rows when two rows carry the same fact UID", async () => {
    const cases = [
      {
        files: [
          file("099_facts.xlsx", [
            factRow({ "1": 1950001 }),
            factRow(),
            factRow({ "1": 1950001 }),
          ]),
        ],
        expected:
          "Seed file 099_facts.xlsx, row 6, column 1: fact UID 1950001 is already taken by 099_facts.xlsx, row 4",
      },
      {
        files: [
          file("010_first.xlsx", [factRow(), factRow({ "1": 1950002 })]),
          file("020_second.xlsx", [factRow({ "1": 1950002 })]),
        ],
        expected:
          "Seed file 020_second.xlsx, row 4, column 1: fact UID 1950002 is already taken by 010_first.xlsx, row 5",
      },
    ];
    for (const { files, expected } of cases) {
      const { result, pg } = await seedRun(files);
      expect(result.success).toBe(false);
      expect(result.error).toBe(expected);
      expect(pg.query).not.toHaveBeenCalled();
    }
  });

  it("fails the run when an insert reports a taken fact UID, never counting it as loaded", async () => {
    const rows = [factRow(), factRow({ "1": 1960001 })];
    const pg = stubPostgres({ taken: ["1960001"] });
    const { result } = await seedRun([file("099_facts.xlsx", rows)], pg);

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      "Seed file 099_facts.xlsx, row 5, column 1: fact UID 1960001 is already taken in the database, so the fact wasn't loaded",
    );
    const [report] = result.statistics!.files;
    expect(report.facts.loaded).toBe(1);
    expect(report.refused).toBe(1);
  });

  it("reports every problem the files show in one error before anything is inserted", async () => {
    const without54 = SEED_REQUIRED_COLUMNS.filter((c) => c !== "54");
    const { result, pg } = await seedRun([
      file("010_first.xlsx", [factRow({ "1": 1970001 }), factRow({ "2": "" })]),
      file("020_second.xlsx", [factRow({ "1": 1970001 })], without54),
      file("030_empty.xlsx", []),
    ]);

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      [
        "The seed files have 4 problems, so nothing was loaded:",
        "- Seed file 010_first.xlsx, row 5, column 2: the left object UID is empty: every fact needs its fact, left object, relation and right object UIDs",
        "- Seed file 020_second.xlsx, column 54: the file has no column 54, which every seed file needs (its column IDs are in the second row)",
        "- Seed file 020_second.xlsx, row 4, column 1: fact UID 1970001 is already taken by 010_first.xlsx, row 4",
        "- Seed file 030_empty.xlsx: the file has no data rows (only its header rows)",
      ].join("\n"),
    );
    expect(pg.query).not.toHaveBeenCalled();
  });

  it("reports rows read, loaded and refused for every file", async () => {
    const { result } = await seedRun([
      file("010_first.xlsx", [
        factRow({ "2": 1210001 }),
        factRow({ "2": 1210002 }),
      ]),
      file("020_second.xlsx", [factRow({ "2": 1210003 })]),
    ]);

    expect(result.success).toBe(true);
    const report = (name: string, rowsRead: number) => ({
      file: name,
      rowsRead,
      blankRows: 0,
      rowsAfterBlankRun10: 0,
      refused: 0,
      facts: { loaded: rowsRead },
      // Each row's own left object, and the shared right object once
      entities: {
        loaded: rowsRead + (name === "010_first.xlsx" ? 1 : 0),
        alreadyPresent: name === "010_first.xlsx" ? 0 : 1,
      },
    });
    expect(result.statistics!.files).toEqual([
      report("010_first.xlsx", 2),
      report("020_second.xlsx", 1),
    ]);
    expect(result.statistics!.totals).toMatchObject({
      files: 2,
      rowsRead: 3,
      refused: 0,
      facts: { loaded: 3 },
    });
  });

  it("reports the refused rows of a failed run", async () => {
    const { result } = await seedRun([
      file("010_first.xlsx", [factRow()]),
      file("020_second.xlsx", [
        factRow({ "15": "" }),
        factRow(),
        factRow({ "60": "" }),
      ]),
    ]);

    expect(result.success).toBe(false);
    expect(result.statistics!.files).toEqual([
      expect.objectContaining({
        file: "010_first.xlsx",
        rowsRead: 1,
        refused: 0,
        facts: { loaded: 0 },
      }),
      expect.objectContaining({
        file: "020_second.xlsx",
        rowsRead: 3,
        refused: 2,
        facts: { loaded: 0 },
      }),
    ]);
  });

  it("counts a blank row inside the data as a named rule and loads the rows after it", async () => {
    const before = factRow();
    const after = factRow();
    const twelveBlank = Array.from({ length: 12 }, () => BLANK);
    const { result, pg } = await seedRun([
      file("099_gap.xlsx", [before, ...twelveBlank, after, BLANK, BLANK]),
    ]);

    expect(result.success).toBe(true);
    expect(pg.facts).toEqual([String(before["1"]), String(after["1"])]);
    expect(result.statistics!.files[0]).toMatchObject({
      rowsRead: 2,
      // The 12 inside the data; the 2 after the last row end the sheet
      blankRows: 12,
      rowsAfterBlankRun10: 1,
      refused: 0,
      facts: { loaded: 2 },
    });
  });

  it("counts an entity that is already present as a named rule and not a refusal", async () => {
    const shared = 1220001;
    const { result } = await seedRun([
      file("010_first.xlsx", [factRow({ "2": shared })]),
      file("020_second.xlsx", [factRow({ "2": shared })]),
    ]);

    expect(result.success).toBe(true);
    const second = result.statistics!.files[1];
    // Its left object and the shared right object, both inserted by 010
    expect(second.entities).toEqual({ loaded: 0, alreadyPresent: 2 });
    expect(second.refused).toBe(0);
    expect(second.facts.loaded).toBe(1);
  });
});
