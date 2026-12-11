import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { BatchService, utcMidnight } from "../batch.service";
import { classifySeedUidCell } from "../seed-uid";

/**
 * #1452: what the seed loader puts in the history columns. Column 9 (start
 * of validity) and column 10 (date of latest change) load only when the cell
 * is a calendar day, column 62 never reaches `intention`.
 *
 * This file reads and writes real workbooks (no mock of xlsx or fs, unlike
 * the other Prism specs). The cases on the real seed files parse 3-4 MB
 * workbooks, so they run only with SEED_REAL_FILES=1, as the factory
 * contract's command evidence does; the small-workbook cases always run.
 */

// Parameter positions in the loader's INSERT INTO facts (0-based)
const P = {
  factUid: 0,
  lhObjectUid: 6,
  relTypeUid: 11,
  relTypeName: 12,
  rhObjectUid: 13,
  partialDefinition: 18,
  uomName: 21,
  remarks: 22,
  approvalStatus: 23,
  successorUid: 24,
  effectiveFrom: 25,
  latestUpdate: 26,
  collectionUid: 29,
  collectionName: 30,
  intention: 33,
};

// What the loader passes for a date since #1453: the day at UTC midnight
const ISO_DAY = /^\d{4}-\d{2}-\d{2}T00:00:00Z$/;
const utc = (day: string) => `${day}T00:00:00Z`;

// The columns the loader requires, plus 62 and the two the contract names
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
  "62",
];

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SEED_DIR = path.join(REPO_ROOT, "seed_xls");

function configWith(overrides: Record<string, any> = {}) {
  return {
    get: jest.fn((key: string, fallback: any) =>
      key in overrides ? overrides[key] : fallback,
    ),
  } as any;
}

/**
 * A postgres stub that records every fact insert and, like a timestamptz
 * column, refuses a start or latest update that isn't a date.
 */
function recordingPostgres() {
  const inserts: any[][] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes("INSERT INTO facts")) {
      for (const i of [P.effectiveFrom, P.latestUpdate]) {
        const v = params[i];
        if (v !== null && !ISO_DAY.test(String(v))) {
          throw new Error(`invalid input syntax for type timestamp: "${v}"`);
        }
      }
      inserts.push(params);
    }
    // One row inserted, as Postgres answers an INSERT that wrote it
    return { rows: [], rowCount: 1 };
  });
  return { query, inserts, isDatabaseEmpty: jest.fn(async () => true) };
}

/** A fact row's cells by column ID; anything not given is a valid default */
type Row = Record<string, string | number>;

let rowSeq = 0;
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
    "9": "25-Jan-96",
    "10": "22-Jan-07",
    "50": 1000000000,
    "68": "test collection",
    ...cells,
  };
}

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

/** Run one workbook through the loader: XLS -> CSV -> fact inserts */
async function loadWorkbook(xlsPath: string, csvDir: string) {
  const pg = recordingPostgres();
  const service = new BatchService(configWith(), pg as any);
  const csvPath = path.join(csvDir, `${path.basename(xlsPath)}.csv`);
  const processed = (service as any).xlsToCsv(xlsPath, csvPath);
  const facts = processed.success
    ? await (service as any).loadFactsToPostgres(csvPath)
    : { loaded: 0 };
  const byFact = (uid: number | string) =>
    pg.inserts.find((p) => String(p[P.factUid]) === String(uid));
  return { processed, facts, inserts: pg.inserts, byFact, pg };
}

describe("Seed loader history columns (#1452)", () => {
  let tmp: string;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seed-history-"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  describe("on a small workbook", () => {
    it("keeps a real date in column 9 as effective_from and a real date in column 10 as latest_update", async () => {
      const rows = [
        factRow({ "9": "25-Jan-96", "10": "22-Jan-07" }),
        factRow({ "9": "5/Dec/08", "10": "8/16/06" }),
        factRow({ "9": "2009-05-01", "10": "2026-11-29 14:03:00" }),
        factRow({ "9": "29-Feb-00", "10": "2/29/2024" }),
      ];
      const xls = writeWorkbook(tmp, "dates.xlsx", rows);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: 4 });
      const expected = [
        [utc("1996-01-25"), utc("2007-01-22")],
        [utc("2008-12-05"), utc("2006-08-16")],
        [utc("2009-05-01"), utc("2026-11-29")],
        [utc("2000-02-29"), utc("2024-02-29")],
      ];
      rows.forEach((row, i) => {
        const params = byFact(row["1"]);
        expect(params[P.effectiveFrom]).toBe(expected[i][0]);
        expect(params[P.latestUpdate]).toBe(expected[i][1]);
      });
    });

    it("blanks a start or a latest update that is text or not a calendar day", async () => {
      const notDays = [
        "hello",
        "2023-02-31",
        "2/31/2023",
        "32/13/99",
        "29-Feb-01",
        "31-Apr-10",
        "5-Foo-08",
        "13/1/2020",
        "0-Jan-10",
      ];
      const rows = notDays.map((text) => factRow({ "9": text, "10": text }));
      const xls = writeWorkbook(tmp, "not-dates.xlsx", rows);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: notDays.length });
      for (const row of rows) {
        const params = byFact(row["1"]);
        expect([row["9"], params[P.effectiveFrom]]).toEqual([row["9"], null]);
        expect([row["10"], params[P.latestUpdate]]).toEqual([row["10"], null]);
      }
    });

    it("loads a row whose date of latest change is text, with the cell texts of facts 1910946 and 1195220", async () => {
      const sentence =
        "with L = length of cylinder and r = radius of circular cross section.";
      const reference = "ISO 1998:1998 definition 4.30.050";
      const like1910946 = factRow({
        "9": "25-Jan-96",
        "10": sentence,
        "4": "is a solid cylinder volume = pi * r^2 * L",
        "14": "a remark",
      });
      const like1195220 = factRow({ "9": reference, "10": "22-Jan-07" });
      const xls = writeWorkbook(tmp, "texts.xlsx", [like1910946, like1195220]);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: 2 });
      const first = byFact(like1910946["1"]);
      expect(first[P.effectiveFrom]).toBe(utc("1996-01-25"));
      expect(first[P.latestUpdate]).toBeNull();
      // every other cell intact
      expect(first).toEqual(
        expect.arrayContaining([
          String(like1910946["2"]),
          like1910946["101"],
          "is a solid cylinder volume = pi * r^2 * L",
          "a remark",
          "accepted",
        ]),
      );
      const second = byFact(like1195220["1"]);
      expect(second[P.effectiveFrom]).toBeNull();
      expect(second[P.latestUpdate]).toBe(utc("2007-01-22"));
      expect(second[P.approvalStatus]).toBe("accepted");
    });

    it("never loads source column 62 into intention", async () => {
      const rows = [factRow({ "62": "Y" }), factRow({ "62": "N" })];
      const xls = writeWorkbook(tmp, "column-62.xlsx", rows);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: 2 });
      for (const row of rows) {
        expect(byFact(row["1"])[P.intention]).toBeNull();
      }
    });

    it("maps a temp fact UID in column 67 through the fact mappings", async () => {
      // A successor named before its fact (a forward reference) ...
      const ended = factRow({ "67": 7 });
      const successor = factRow({ "1": 7 });
      // ... and one named after it
      const earlier = factRow({ "1": 8 });
      const endedLater = factRow({ "67": 8 });
      const xls = writeWorkbook(tmp, "successors.xlsx", [
        ended,
        successor,
        earlier,
        endedLater,
      ]);
      const { inserts, byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: 4 });
      const forward = byFact(ended["1"])[P.successorUid];
      const backward = byFact(endedLater["1"])[P.successorUid];
      expect(Number(forward)).toBeGreaterThanOrEqual(2000000000);
      expect(Number(backward)).toBeGreaterThanOrEqual(2000000000);
      // each lands on the permanent UID of the fact with that temp
      expect(inserts[1][P.factUid]).toBe(forward);
      expect(inserts[2][P.factUid]).toBe(backward);
      expect(forward).not.toBe(backward);
    });

    it("leaves a permanent successor UID in column 67 as it is", async () => {
      const row = factRow({ "67": 1910686 });
      const plain = factRow();
      const xls = writeWorkbook(tmp, "permanent.xlsx", [row, plain]);
      const { byFact } = await loadWorkbook(xls, tmp);

      expect(byFact(row["1"])[P.successorUid]).toBe("1910686");
      expect(byFact(plain["1"])[P.successorUid]).toBeNull();
    });

    const seedRun = async (status: string) => {
      const seedDir = fs.mkdtempSync(path.join(tmp, "seed-"));
      const csvDir = fs.mkdtempSync(path.join(tmp, "csv-"));
      const file = `020_history ${status || "empty"}.xlsx`;
      writeWorkbook(seedDir, file, [factRow(), factRow({ "8": status })]);
      const pg = recordingPostgres();
      const service = new BatchService(
        configWith({
          PRISM_SEED_XLS_DIR: seedDir,
          PRISM_CSV_OUTPUT_DIR: csvDir,
        }),
        pg as any,
      );
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      const result = await service.seedDatabase();
      return { result, pg, file };
    };

    it("refuses a seed row whose status is replaced, history or deleted and fails the run before anything loads", async () => {
      for (const status of ["replaced", "History", "DELETED", " Replaced "]) {
        const { result, pg } = await seedRun(status);
        expect(pg.isDatabaseEmpty).toHaveBeenCalled();
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/a seed loads current facts only/);
        expect(pg.query).not.toHaveBeenCalled();
      }
    });

    it("names the file, the row and the status in the refusal message", async () => {
      const { result, file } = await seedRun("Replaced");
      expect(result.success).toBe(false);
      expect(result.error).toContain(file);
      // the second data row, by the spreadsheet's own row number: two
      // header rows and the description row, then data from row 4 (#15)
      expect(result.error).toContain("row 5");
      expect(result.error).toContain('status "Replaced"');
    });

    it("loads the statuses the library files use: accepted, proposed, issue, ignore and empty", async () => {
      const statuses = ["accepted", "proposed", "issue", "ignore", ""];
      const rows = statuses.map((status) => factRow({ "8": status }));
      const xls = writeWorkbook(tmp, "statuses.xlsx", rows);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: statuses.length });
      rows.forEach((row, i) => {
        // an empty status loads as the loader's default
        expect(byFact(row["1"])[P.approvalStatus]).toBe(
          statuses[i] || "pending",
        );
      });

      for (const status of statuses) {
        const { result, pg } = await seedRun(status);
        expect([status, result.success]).toEqual([status, true]);
        expect(pg.inserts).toHaveLength(2);
      }
    });

    it("loads a date as UTC midnight text, the same instant in any time zone (#1453)", async () => {
      const zone = process.env.TZ;
      try {
        for (const tz of ["UTC", "Pacific/Auckland", "America/Los_Angeles"]) {
          process.env.TZ = tz;
          const row = factRow({
            "9": "25-Jan-96",
            "10": "2026-11-29 14:03:00",
          });
          const xls = writeWorkbook(tmp, `zone-${tz.replace("/", "-")}.xlsx`, [
            row,
          ]);
          const { byFact } = await loadWorkbook(xls, tmp);
          const params = byFact(row["1"]);
          expect([tz, params[P.effectiveFrom]]).toEqual([
            tz,
            "1996-01-25T00:00:00Z",
          ]);
          expect([tz, params[P.latestUpdate]]).toEqual([
            tz,
            "2026-11-29T00:00:00Z",
          ]);
          expect(Date.parse(params[P.effectiveFrom])).toBe(
            Date.UTC(1996, 0, 25),
          );
        }
      } finally {
        process.env.TZ = zone;
      }
    });

    it("blanks a year before 1 (#1453)", async () => {
      const row = factRow({ "9": "0000-01-01", "10": "0000-12-31" });
      const xls = writeWorkbook(tmp, "year-0.xlsx", [row]);
      const { byFact, facts } = await loadWorkbook(xls, tmp);
      expect(facts).toEqual({ loaded: 1 });
      expect(byFact(row["1"])[P.effectiveFrom]).toBeNull();
      expect(byFact(row["1"])[P.latestUpdate]).toBeNull();
    });

    it("reads every date shape of the shared fixture as the instant the migration reads (#1453)", () => {
      const { shapes } = JSON.parse(
        fs.readFileSync(
          path.join(REPO_ROOT, "db/fixtures/fact-date-shapes.json"),
          "utf8",
        ),
      ) as {
        shapes: Array<{
          input: string;
          utc: string | null;
          loader: string | null;
          differs?: boolean;
        }>;
      };
      const service = new BatchService(configWith(), {} as any);
      const instant = (v: string | null) => (v === null ? null : Date.parse(v));
      expect(shapes.length).toBeGreaterThan(20);
      for (const shape of shapes) {
        const loaded = utcMidnight((service as any).dateOrBlank(shape.input));
        expect([shape.input, instant(loaded)]).toEqual([
          shape.input,
          instant(shape.loader),
        ]);
        // the same instant as migration 036, except a date-time's time of day
        if (!shape.differs) {
          expect([shape.input, instant(loaded)]).toEqual([
            shape.input,
            instant(shape.utc),
          ]);
        }
      }
    });
  });

  describe("commas (#38)", () => {
    it("keeps commas in text columns and still parses UIDs written with thousands separators", async () => {
      const definition =
        "A physical object designed to mix, puree, or emulsify food";
      const rows = [
        // UIDs as text with thousands separators, as a number cell with a
        // "#,##0" format reads with raw: false
        factRow({
          "1": "1,900,901",
          "2": "1,200,901",
          "60": "1,146",
          "15": "730,044",
          "50": "1,000,000,000",
          "65": definition,
          "3": "is a specialization of, in short,",
          "7": "metre, SI",
          "14": "checked, twice",
          "68": "facts about blenders, mixers",
        }),
        // A temp fact UID and a temp object, written with separators too
        factRow({ "1": "-38,001", "2": "-38,002" }),
      ];
      const xls = writeWorkbook(tmp, "commas.xlsx", rows);
      const { byFact, facts } = await loadWorkbook(xls, tmp);

      expect(facts).toEqual({ loaded: 2 });
      const params = byFact(1900901);
      expect(params).toBeDefined();
      expect(params[P.partialDefinition]).toBe(definition);
      expect(params[P.relTypeName]).toBe("is a specialization of, in short,");
      expect(params[P.uomName]).toBe("metre, SI");
      expect(params[P.remarks]).toBe("checked, twice");
      expect(params[P.collectionName]).toBe("facts about blenders, mixers");
      expect(String(params[P.lhObjectUid])).toBe("1200901");
      expect(String(params[P.relTypeUid])).toBe("1146");
      expect(String(params[P.rhObjectUid])).toBe("730044");
      expect(String(params[P.collectionUid])).toBe("1000000000");

      // The temps resolved to the first permanent UIDs
      const temp = byFact(2000000000);
      expect(temp).toBeDefined();
      expect(String(temp[P.lhObjectUid])).toBe("1000000000");
    });
  });

  const onRealFiles =
    process.env.SEED_REAL_FILES === "1" ? describe : describe.skip;

  onRealFiles("on the real seed files", () => {
    // The Gellish 2020 library files, as gellish:import writes them (#18)
    const fileMaths = "010_mathematics & shapes.xlsx";
    const fileActivities = "003_activities & events & processes.xlsx";
    const fileAspects = "004_aspects & properties & qualities & laws.xlsx";
    const LONG = 120000;

    // Each workbook is parsed once, and only by the cases that need it, so
    // a `-t` run of one case parses one file.
    const runs = new Map<string, ReturnType<typeof loadWorkbook>>();
    let csvDir: string;
    const run = (file: string) => {
      if (!runs.has(file)) {
        runs.set(file, loadWorkbook(path.join(SEED_DIR, file), csvDir));
      }
      return runs.get(file)!;
    };

    beforeAll(() => {
      csvDir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-history-real-"));
    });

    afterAll(() => {
      fs.rmSync(csvDir, { recursive: true, force: true });
    });

    it(
      "fact 1910946 loads with its dictionary date and no date of latest change",
      async () => {
        const params = (await run(fileMaths)).byFact(1910946);
        expect(params).toBeDefined();
        expect(params[P.effectiveFrom]).toBe(utc("1996-01-25"));
        expect(params[P.latestUpdate]).toBeNull();
      },
      LONG,
    );

    it(
      "every row of mathematics & shapes loads and none is skipped",
      async () => {
        const { processed, facts, inserts } = await run(fileMaths);
        expect(processed.problems).toEqual([]);
        expect(processed.report.refused).toBe(0);
        expect(facts.loaded).toBe(processed.report.rowsRead);
        expect(facts.loaded).toBeGreaterThan(8000);
        expect(facts.loaded).toBe(inserts.length);
      },
      LONG,
    );

    it(
      "definitions of facts 1005738 and 1910629 keep their commas (#38)",
      async () => {
        const { byFact, processed } = await run(fileMaths);
        expect(processed.problems).toEqual([]);
        const array = byFact(1005738);
        expect(array).toBeDefined();
        expect(array[P.partialDefinition]).toContain(
          "the numbers, which are then separated by separators. Typically separated by comma's or semicolons and spaces. A two dimensional array A(i,j)",
        );
        const space = byFact(1910629);
        expect(space).toBeDefined();
        expect(space[P.partialDefinition]).toContain(
          "integer numbers, real numbers and imaginary number.",
        );
      },
      LONG,
    );

    it(
      "fact 1195220 loads with an empty effective_from",
      async () => {
        const params = (await run(fileActivities)).byFact(1195220);
        expect(params).toBeDefined();
        expect(params[P.effectiveFrom]).toBeNull();
        expect(params[P.latestUpdate]).toBe(utc("2007-01-22"));
      },
      LONG,
    );

    it(
      "fact 1790249 loads with no successor (#1453)",
      async () => {
        const params = (await run(fileAspects)).byFact(1790249);
        expect(params).toBeDefined();
        expect(params[P.successorUid]).toBeNull();
      },
      LONG,
    );

    it(
      "no seed file names a successor (#1453)",
      () => {
        const named: string[] = [];
        for (const file of fs.readdirSync(SEED_DIR).sort()) {
          if (!/\.xlsx?$/i.test(file)) continue;
          // The lightest parse that still gives the values: one sheet, dense,
          // no text, formulas or styles (the 512 MB limit holds every file)
          let book: XLSX.WorkBook | null = XLSX.readFile(
            path.join(SEED_DIR, file),
            {
              sheets: 0,
              dense: true,
              cellText: false,
              cellFormula: false,
              cellHTML: false,
              cellStyles: false,
              cellNF: false,
            },
          );
          const rows: any[][] = XLSX.utils.sheet_to_json(
            book.Sheets[book.SheetNames[0]],
            { header: 1, raw: true },
          );
          book = null;
          const column = (rows[1] ?? [])
            .map((v) => String(v ?? ""))
            .indexOf("67");
          if (column === -1) continue;
          rows.slice(3).forEach((row, i) => {
            const value = String(row[column] ?? "").trim();
            if (value !== "") named.push(`${file} row ${i + 4}: ${value}`);
          });
        }
        expect(named).toEqual([]);
      },
      LONG,
    );

    it(
      "no library file holds a temp, so none shifts the UIDs Relica's seeds are given (#18)",
      () => {
        const temps: string[] = [];
        for (const file of fs.readdirSync(SEED_DIR).sort()) {
          // Library files sort before 099; Relica's (099 and up) use temps
          if (!/^0[0-8][0-9]_.*\.xlsx?$/i.test(file)) continue;
          let book: XLSX.WorkBook | null = XLSX.readFile(
            path.join(SEED_DIR, file),
            {
              sheets: 0,
              dense: true,
              cellText: false,
              cellFormula: false,
              cellHTML: false,
              cellStyles: false,
              cellNF: false,
            },
          );
          const rows: any[][] = XLSX.utils.sheet_to_json(
            book.Sheets[book.SheetNames[0]],
            { header: 1, raw: true },
          );
          book = null;
          const ids = (rows[1] ?? []).map((v) => String(v ?? ""));
          const columns = ["1", "2", "15", "50", "60", "66", "67"]
            .map((id) => ids.indexOf(id))
            .filter((c) => c !== -1);
          rows.slice(3).forEach((row, i) => {
            for (const c of columns) {
              const cell = String(row[c] ?? "").trim();
              if (cell && classifySeedUidCell(cell, 1000).kind === "temp")
                temps.push(`${file} row ${i + 4} column ${ids[c]}: ${cell}`);
            }
          });
        }
        expect(temps).toEqual([]);
      },
      LONG,
    );
  });
});
