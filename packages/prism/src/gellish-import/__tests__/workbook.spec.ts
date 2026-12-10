import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { BatchService } from "../../batch/batch.service";
import { SeedWorkbook } from "../workbook";

/**
 * #18: a workbook the import writes reads back through the seed loader's
 * own read path (xlsToCsv, the CSV it loads facts from) with every cell
 * as written: text that looks like a number, `#` numbers, long and
 * multi-line text, and empty cells.
 */

const IDS = [
  "0",
  "1",
  "2",
  "101",
  "60",
  "3",
  "15",
  "201",
  "4",
  "9",
  "50",
  "68",
];

const config = {
  get: jest.fn((_key: string, fallback: any) => fallback),
} as any;

describe("Gellish import workbooks (#18)", () => {
  let tmp: string;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gellish-workbook-"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const readBack = (file: string): string[][] => {
    const service = new BatchService(config, {} as any);
    const csv = path.join(tmp, "out.csv");
    const result = (service as any).xlsToCsv(file, csv);
    expect(result.success).toBe(true);
    const { parse } = require("csv-parse/sync");
    return parse(fs.readFileSync(csv, "utf8"), { relax_quotes: true });
  };

  it("reads back through the loader with every cell as written", async () => {
    const long = "is a definition " + "that goes on and on ".repeat(80);
    const rows = [
      [
        "1943",
        "1554364",
        "553307",
        "facts about kinds of properties",
        "1225",
        "is classified as a",
        "970178",
        "collection of ideas",
        long,
        "2005-04-21",
        "970267",
        "facts about information",
      ],
      [
        "",
        "1920023",
        "#1000000",
        "1,000,000",
        "1726",
        "is a qualitative subtype of",
        "920245",
        "natural number",
        "line one\nline two",
        "2000-11-07",
        "928230",
        'facts; about "numbers"',
      ],
      [
        "12",
        "1928826",
        "#225E-2",
        "2 4/16",
        "1981",
        "is a synonym of",
        "#225E-2",
        "2.25",
        "",
        "",
        "",
        "",
      ],
    ];
    const file = path.join(tmp, "000_test.xlsx");
    const book = new SeedWorkbook(file);
    book.row(["Gellish", "English", "Version:", "9.2"]);
    book.row(IDS);
    book.row(IDS.map((id) => `column ${id}`));
    for (const r of rows) book.row(r);
    await book.close();

    const csv = readBack(file);
    expect(csv[0]).toEqual(IDS);
    expect(csv.slice(1)).toEqual(rows);
    expect(long.length).toBeGreaterThan(255); // an .xls would cut it here
  });

  it("writes the same rows the same way twice", async () => {
    const write = async (name: string) => {
      const file = path.join(tmp, name);
      const book = new SeedWorkbook(file);
      book.row(["Gellish"]);
      book.row(IDS);
      book.row(IDS);
      book.row(IDS.map((_, i) => String(4000 + i)));
      await book.close();
      return readBack(file);
    };
    expect(await write("a.xlsx")).toEqual(await write("b.xlsx"));
  });
});
