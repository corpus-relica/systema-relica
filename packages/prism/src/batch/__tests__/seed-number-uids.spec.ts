import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { BatchService } from "../batch.service";

/**
 * #34: a seed row with a Gellish number UID (`#34E-1`, MDR-003) loads with
 * that UID unchanged, through the real loader: a workbook on disk, the
 * loader's CSV, and the parameters of its entity and fact inserts. A `#`
 * number is never a temp (`#5` is the number five), and a cell the loader
 * can't read as a temp or a UID, `0` included, refuses the whole run.
 */

// Parameter positions in the loader's INSERT INTO facts (0-based)
const P = {
  factUid: 0,
  lhObjectUid: 6,
  relTypeUid: 11,
  rhObjectUid: 13,
  fullDefinition: 19,
  collectionUid: 29,
};

// The columns the loader requires
const COLUMNS = [
  "0",
  "69",
  "54",
  "71",
  "16",
  "2",
  "44",
  "101",
  "1",
  "60",
  "3",
  "15",
  "45",
  "201",
  "65",
  "4",
  "66",
  "7",
  "14",
  "8",
  "67",
  "9",
  "10",
  "12",
  "13",
  "50",
  "68",
  "19",
  "18",
];

type Row = Record<string, string | number>;

function writeWorkbook(dir: string, name: string, rows: Row[]): string {
  const header = COLUMNS.map((c) => `column ${c}`);
  const ids = COLUMNS.map((c) => Number(c));
  const described = COLUMNS.map((c) => `what column ${c} holds`);
  const data = rows.map((r) => COLUMNS.map((c) => (c in r ? r[c] : "")));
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

function recordingPostgres() {
  const facts: any[][] = [];
  const entities: any[][] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes("INSERT INTO facts")) facts.push(params);
    if (sql.includes("INSERT INTO entities")) entities.push(params);
    // One row inserted, as Postgres answers an INSERT that wrote it
    return { rows: [], rowCount: 1 };
  });
  return { query, facts, entities, isDatabaseEmpty: jest.fn(async () => true) };
}

const base: Row = {
  "8": "accepted",
  "9": "2026-12-09",
  "10": "2026-12-09",
  "50": 1000000000,
  "68": "test collection",
};

// 3.4 is a value of "rational number with one decimal" (928233), written as
// Gellish writes a number: `#`, the digits, and E- with the decimals
const numberRow: Row = {
  ...base,
  "1": -34001,
  "2": "#34E-1",
  "101": "3.4",
  "60": 1726,
  "3": "is a qualification of",
  "15": 928233,
  "201": "rational number with one decimal",
};

// The number five: `#5`, never temp 5
const fiveRow: Row = {
  ...base,
  "1": -34002,
  "2": "#5",
  "101": "5",
  "60": 1726,
  "3": "is a qualification of",
  "15": 920245,
  "201": "natural number",
};

// A kind made in the file, named by a later method body's @{N} token
const kindRow: Row = {
  ...base,
  "1": -34003,
  "2": -34004,
  "101": "test kind",
  "60": 1146,
  "3": "is a specialization of",
  "15": 730044,
  "201": "physical object",
};

const BODY = JSON.stringify({
  dsl: "let $kind = @{-34004}\nlet $value = #34E-1\n$self > 5025 > $value",
});

const methodRow: Row = {
  ...base,
  "1": -34005,
  "2": -34006,
  "101": "test method",
  "60": 1225,
  "3": "is classified as a",
  "15": -34007,
  "201": "Relica method definition",
  "4": BODY,
};

describe("Seed loader on # number UIDs (#34)", () => {
  let tmp: string;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seed-number-uids-"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const seedRun = async (rows: Row[], file = "050_numbers.xlsx") => {
    const seedDir = fs.mkdtempSync(path.join(tmp, "seed-"));
    const csvDir = fs.mkdtempSync(path.join(tmp, "csv-"));
    writeWorkbook(seedDir, file, rows);
    const pg = recordingPostgres();
    const service = new BatchService(
      configWith({ PRISM_SEED_XLS_DIR: seedDir, PRISM_CSV_OUTPUT_DIR: csvDir }),
      pg as any,
    );
    const result = await service.seedDatabase();
    const csv = fs
      .readdirSync(csvDir)
      .map((f) => fs.readFileSync(path.join(csvDir, f), "utf8"))
      .join("\n");
    return { result, pg, csv };
  };

  it("loads a seed row with a # cell with that UID unchanged", async () => {
    const { result, pg, csv } = await seedRun([numberRow, fiveRow]);

    expect(result.success).toBe(true);
    expect(csv).toContain('"#34E-1"');
    expect(csv).toContain('"#5"');

    const lhs = pg.facts.map((p) => p[P.lhObjectUid]);
    expect(lhs).toEqual(["#34E-1", "#5"]);
    expect(pg.entities.map((p) => p[0])).toEqual(
      expect.arrayContaining(["#34E-1", "#5"]),
    );

    // The temp fact UIDs still map; the # cells took no temp's place
    expect(pg.facts.map((p) => p[P.factUid])).toEqual([
      "2000000000",
      "2000000001",
    ]);
    expect(pg.facts.every((p) => p[P.lhObjectUid] !== "1000000000")).toBe(true);
  });

  it("keeps a # UID named in a method body as written, next to a substituted @{N} token", async () => {
    const { result, pg } = await seedRun([kindRow, methodRow]);

    expect(result.success).toBe(true);
    const kindUid = pg.facts[0][P.lhObjectUid];
    expect(kindUid).toBe("1000000000");
    const body = JSON.parse(pg.facts[1][P.fullDefinition]);
    expect(body.dsl).toBe(
      `let $kind = ${kindUid}\nlet $value = #34E-1\n$self > 5025 > $value`,
    );
  });

  it("refuses a # cell not written in its one form, naming file, row and column, before anything loads", async () => {
    const { result, pg } = await seedRun([
      numberRow,
      { ...fiveRow, "2": "#1E+6" },
    ]);

    expect(result.success).toBe(false);
    expect(result.error).toContain("050_numbers.xlsx");
    expect(result.error).toContain("row 5, column 2");
    expect(result.error).toContain("write #1000000");
    expect(pg.query).not.toHaveBeenCalled();
  });

  it("refuses 0 as a collection and loads an empty collection as no collection (global)", async () => {
    const refused = await seedRun([{ ...numberRow, "50": 0 }]);
    expect(refused.result.success).toBe(false);
    expect(refused.result.error).toMatch(
      /row 4, column 50: "0" is not a UID: leave the cell empty/,
    );
    expect(refused.pg.query).not.toHaveBeenCalled();

    const global = await seedRun([{ ...numberRow, "50": "", "68": "" }]);
    expect(global.result.success).toBe(true);
    expect(global.pg.facts[0][P.collectionUid]).toBeNull();
  });
});
