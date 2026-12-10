import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as zlib from "zlib";
import { BatchService } from "../../batch/batch.service";
import { parseArgs } from "../cli";
import { type ImportDecisions } from "../corrections";
import {
  importRelease,
  ImportError,
  loadOrder,
  SUPPLEMENT_FILE,
} from "../importer";

/**
 * #18: the whole import on a small release written the way van Renssen
 * writes his, read back through the seed loader's own read path.
 */

const STANDARD = [
  "0",
  "69",
  "54",
  "71",
  "16",
  "44",
  "2",
  "101",
  "1",
  "60",
  "3",
  "45",
  "15",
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
];

type Cells = Record<string, string>;

const params = (title: string) =>
  `"Gellish";"English";"Version:";"9.2";"2020-June-29";"domain dictionary";"${title}"`;

/**
 * A release CSV: one row per Cells, keyed by column id, or by `#<index>`
 * for a column with no id. `names` gives a column name by index.
 */
function csv(
  title: string,
  ids: string[],
  rows: Cells[],
  names: Record<number, string> = {},
) {
  const quote = (v: string) =>
    /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const lines = [
    params(title),
    ids.map((id) => `"${id}"`).join(";"),
    ids.map((id, i) => `"${names[i] ?? (id ? `column ${id}` : "")}"`).join(";"),
    ...rows.map((r) =>
      ids
        .map((id, i) => quote(r[`#${i}`] ?? (id ? r[id] ?? "" : "")))
        .join(";"),
    ),
  ];
  return lines.join("\r\n") + "\r\n";
}

const fact = (over: Cells): Cells => ({
  "69": "910036",
  "54": "English",
  "71": "193012",
  "16": "information management",
  "60": "1146",
  "3": "is a kind of",
  "8": "accepted",
  "9": "17-nov-95",
  "10": "10 mei 03",
  "12": "Andries van Renssen",
  "50": "45295",
  "68": "facts about buildings",
  ...over,
});

const DECISIONS: ImportDecisions = {
  release: "test release",
  cellCorrections: [
    { factUid: "1927997", from: "#1.490E-3", to: "#1490E-3", reason: "a typo" },
  ],
  skippedFacts: { "3706379": "a demo company" },
  collectionRenumbering: { "100": { uid: "862235", reason: "below 1000" } },
  addedRows: [
    {
      reason: "defines collection 862235",
      cells: fact({
        "2": "862235",
        "101": "test collection",
        "60": "1225",
        "15": "970178",
        "201": "collection of ideas",
        "50": "970267",
        "8": "proposed",
        "12": "Relica (#18)",
      }),
    },
  ],
};

function writeRelease(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  // The Formal base has an intention column (43) and one with no id
  const baseIds = [
    "0",
    "69",
    "54",
    "71",
    "16",
    "43",
    "44",
    "2",
    "101",
    "1",
    "60",
    "3",
    "",
    "45",
    "15",
    "201",
    "65",
    "4",
    "66",
    "7",
    "14",
    "50",
    "68",
    "8",
    "67",
    "9",
    "10",
    "12",
    "13",
  ];
  fs.writeFileSync(
    path.join(dir, "Formal language definition base.csv"),
    csv(
      "Base",
      baseIds,
      [
        fact({
          "0": "1",
          "43": "assertion",
          "1": "1001369",
          "2": "1260",
          "101": "composition",
          "#12": "6066",
          "15": "4658",
          "201": "relation",
          "50": "1045",
          "68": "facts about kinds of relations",
        }),
        fact({
          "0": "2",
          "1": "1029869",
          "2": "6295",
          "101": "x",
          "15": "1146",
          "201": "y",
          "8": "ignore",
        }),
      ],
      { 12: "UID of phrase type" },
    ),
  );
  // A domain file missing column 44, with a stray note past its columns
  fs.writeFileSync(
    path.join(dir, "alpha domain.csv"),
    csv(
      "Alpha",
      [...STANDARD.filter((c) => c !== "44"), ""],
      [
        fact({
          "1": "1047882",
          "2": "45627",
          "101": "tube bracket",
          "15": "340118",
          "201": "fastener",
          "#26": "111.140.283",
        }),
        fact({
          "1": "1001369",
          "2": "45628",
          "101": "a clash",
          "15": "340118",
          "201": "fastener",
        }),
        fact({
          "1": "",
          "2": "45678",
          "101": "shutter",
          "15": "520955",
          "201": "hatch",
        }),
        fact({
          "1": "3706379",
          "2": "2700928",
          "101": "Raab-Karcher",
          "60": "1225",
          "15": "990001",
          "201": "company",
        }),
      ],
    ),
  );
  fs.writeFileSync(
    path.join(dir, "zeta domain.csv"),
    csv("Zeta", STANDARD, [
      fact({
        "0": "3.221",
        "1": "1561310",
        "2": "553936",
        "101": "shaft diameter",
        "15": "550.188",
        "201": "diameter",
        "50": "100",
        "68": "domeinwoordenboek Wegen",
      }),
      fact({
        "0": "ie",
        "1": "1920023",
        "2": "#1E+6",
        "101": "1,000,000",
        "60": "1726",
        "15": "920245",
        "201": "natural number",
        "10": "with L = length",
      }),
      fact({
        "1": "1927997",
        "2": "#1.490E-3",
        "101": "1.490",
        "60": "1726",
        "15": "928235",
        "201": "three decimals",
      }),
      fact({
        "1": "1700198",
        "2": "700164",
        "101": "management assistant",
        "15": "",
        "201": "assistent",
      }),
      fact({
        "1": "1047882",
        "2": "45627",
        "101": "tube bracket",
        "15": "340118",
        "201": "fastener",
        "8": "proposed",
      }),
    ]),
  );
  fs.writeFileSync(
    path.join(dir, "rules - logical consequence relations.csv"),
    csv("Rules", STANDARD, [fact({ "1": "logic:1" })]),
  );
}

const config = {
  get: jest.fn((_key: string, fallback: any) => fallback),
} as any;
const gunzip = (file: string) =>
  zlib.gunzipSync(fs.readFileSync(file)).toString("utf8");
const tsvRows = (text: string) =>
  text
    .trim()
    .split("\n")
    .slice(1)
    .map((l) => l.split("\t"));

describe("Gellish import (#18)", () => {
  let tmp: string;
  let release: string;
  let out: string;
  let log: string;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gellish-import-"));
    release = path.join(tmp, "release");
    out = path.join(tmp, "seeds");
    log = path.join(tmp, "log");
    writeRelease(release);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const run = (over: Partial<Parameters<typeof importRelease>[0]> = {}) =>
    importRelease({
      source: release,
      outDir: out,
      logDir: log,
      decisions: DECISIONS,
      ...over,
    });

  /** A seed file as the loader reads it: its CSV rows by column id. */
  const loaded = (file: string, counters?: any) => {
    const service = new BatchService(config, {} as any);
    const csvFile = path.join(tmp, `${file}.csv`);
    const result = (service as any).xlsToCsv(
      path.join(out, file),
      csvFile,
      counters,
    );
    expect(result.success).toBe(true);
    const { parse } = require("csv-parse/sync");
    const [ids, ...rows]: string[][] = parse(fs.readFileSync(csvFile, "utf8"), {
      relax_quotes: true,
    });
    return rows.map((r) => Object.fromEntries(ids.map((id, i) => [id, r[i]])));
  };

  it("loads the first files first, then the rest by name, and leaves the rules file out", async () => {
    const s = await run();
    expect(s.files.map((f) => f.output)).toEqual([
      "000_Formal language definition base.xlsx",
      "001_alpha domain.xlsx",
      "002_zeta domain.xlsx",
    ]);
    expect(fs.readdirSync(out).sort()).toEqual([
      "000_Formal language definition base.xlsx",
      "001_alpha domain.xlsx",
      "002_zeta domain.xlsx",
      SUPPLEMENT_FILE,
    ]);
    expect(s.release.leftOut.map((f) => f.name)).toEqual([
      "rules - logical consequence relations",
    ]);
    expect(
      loadOrder([
        "b",
        "extended language definition",
        "a",
        "Formal language definition base",
      ]),
    ).toEqual([
      "Formal language definition base",
      "extended language definition",
      "a",
      "b",
    ]);
  });

  it("writes every kept row as the loader reads it: thousands dots gone, numbers in their one form, dates ISO", async () => {
    await run();
    const zeta = loaded("002_zeta domain.xlsx");
    expect(zeta.map((r) => r["1"])).toEqual(["1561310", "1920023", "1927997"]);
    expect(zeta[0]).toMatchObject({
      "0": "3221",
      "15": "550188",
      "50": "862235",
      "68": "domeinwoordenboek Wegen",
      "9": "1995-11-17",
      "10": "2003-05-10",
    });
    expect(zeta[1]).toMatchObject({
      "0": "",
      "2": "#1000000",
      "101": "1,000,000",
      "10": "",
    });
    expect(zeta[2]["2"]).toBe("#1490E-3");
  });

  it("keeps the Formal base's phrase-type column under its own id, and pads a missing required column", async () => {
    const s = await run();
    const base = loaded("000_Formal language definition base.xlsx");
    expect(base).toHaveLength(1); // the ignore row is skipped
    expect(base[0]).toMatchObject({
      "1": "1001369",
      "43": "assertion",
      phrase_type: "6066",
    });
    expect(s.files[1].columns.padded).toEqual(["44"]);
    expect(Object.keys(loaded("001_alpha domain.xlsx")[0])).toContain("44");
  });

  it("moves a row with no fact UID, and a different fact on a taken fact UID, to its own file with new UIDs from the loader", async () => {
    const s = await run();
    expect(s.supplement).toMatchObject({ moved: 2, added: 1 });
    const rows = loaded(SUPPLEMENT_FILE);
    expect(rows.map((r) => [r["2"], r["15"], r["101"]])).toEqual([
      ["45628", "340118", "a clash"],
      ["45678", "520955", "shutter"],
      ["862235", "970178", "test collection"],
    ]);
    // -18001, -18002, -18003: temps, so the loader allocates real fact UIDs
    expect(rows.map((r) => r["1"])).toEqual([
      "2000000000",
      "2000000001",
      "2000000002",
    ]);
  });

  it("skips ignore rows, rows the decisions leave out, incomplete rows and the same fact again", async () => {
    const s = await run();
    expect(s.totals).toMatchObject({
      read: 11,
      written: 5,
      moved: 2,
      added: 1,
      skipped: 4,
      rowsInSeeds: 8,
    });
    const exceptions = tsvRows(
      fs.readFileSync(path.join(log, "exceptions.tsv"), "utf8"),
    );
    const kinds = exceptions.map((e) => e[0]).sort();
    expect(kinds).toEqual([
      "added-row",
      "corrected-cell",
      "date-unread",
      "dropped-cell",
      "moved-row",
      "moved-row",
      "renumbered-collection",
      "sequence-unread",
      "skipped-row",
      "skipped-row",
      "skipped-row",
      "skipped-row",
    ]);
    const skipped = exceptions
      .filter((e) => e[0] === "skipped-row")
      .map((e) => [e[1], e[2], e[3], e[7]]);
    expect(skipped).toEqual([
      [
        "Formal language definition base",
        "5",
        "1029869",
        expect.stringContaining('status "ignore"'),
      ],
      ["alpha domain", "7", "3706379", "a demo company"],
      [
        "zeta domain",
        "7",
        "1700198",
        expect.stringContaining("no right-hand object"),
      ],
      [
        "zeta domain",
        "8",
        "1047882",
        expect.stringContaining(
          "the same fact as fact 1047882 in alpha domain row 4",
        ),
      ],
    ]);
    const dropped = exceptions.find((e) => e[0] === "dropped-cell")!;
    expect(dropped.slice(1, 6)).toEqual([
      "alpha domain",
      "4",
      "1047882",
      "#27 (no id)",
      "111.140.283",
    ]);
  });

  it("logs every changed cell, and every written row with where it came from", async () => {
    await run();
    const changes = tsvRows(gunzip(path.join(log, "changes.tsv.gz")));
    expect(changes).toContainEqual([
      "zeta domain",
      "4",
      "1561310",
      "15",
      "uid-thousands-dot",
      "550.188",
      "550188",
    ]);
    expect(changes).toContainEqual([
      "zeta domain",
      "5",
      "1920023",
      "2",
      "uid-number-form",
      "#1E+6",
      "#1000000",
    ]);
    expect(changes).toContainEqual([
      "zeta domain",
      "4",
      "1561310",
      "9",
      "date-iso",
      "17-nov-95",
      "1995-11-17",
    ]);
    const rows = tsvRows(gunzip(path.join(log, "rows.tsv.gz")));
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual([
      "000_Formal language definition base.xlsx",
      "4",
      "Formal language definition base",
      "4",
      "1001369",
      "1001369",
      "1260",
      "1146",
      "4658",
      "1045",
    ]);
    expect(
      rows.filter((r) => r[0] === SUPPLEMENT_FILE).map((r) => r[5]),
    ).toEqual(["-18001", "-18002", "-18003"]);
  });

  it("gives the same seed rows and the same log on a second run", async () => {
    const first = await run();
    const files = ["summary.json", "exceptions.tsv"].map((f) =>
      fs.readFileSync(path.join(log, f), "utf8"),
    );
    const gz = ["changes.tsv.gz", "rows.tsv.gz", "repeated-triples.tsv.gz"].map(
      (f) => gunzip(path.join(log, f)),
    );
    const second = await run();
    expect(second).toEqual(first);
    expect(
      ["summary.json", "exceptions.tsv"].map((f) =>
        fs.readFileSync(path.join(log, f), "utf8"),
      ),
    ).toEqual(files);
    expect(
      ["changes.tsv.gz", "rows.tsv.gz", "repeated-triples.tsv.gz"].map((f) =>
        gunzip(path.join(log, f)),
      ),
    ).toEqual(gz);
  });

  it("copies Relica's own seeds from --relica-from, and no library file", async () => {
    const seeds = path.join(tmp, "seed_xls");
    fs.mkdirSync(seeds);
    for (const f of [
      "000_TOPini.xlsx",
      "035_closure.xlsx",
      "099_relica.xlsx",
      "199_SHRDLUR.xlsx",
      "900_states.xlsx",
      "README.md",
    ]) {
      fs.writeFileSync(path.join(seeds, f), "x");
    }
    const s = await run({ relicaFrom: seeds });
    expect(s.relica).toEqual([
      "099_relica.xlsx",
      "199_SHRDLUR.xlsx",
      "900_states.xlsx",
    ]);
    expect(fs.existsSync(path.join(out, "099_relica.xlsx"))).toBe(true);
    expect(fs.existsSync(path.join(out, "035_closure.xlsx"))).toBe(false);
  });

  it("refuses to write beside library files it doesn't write, which would load twice", async () => {
    fs.mkdirSync(out);
    fs.writeFileSync(
      path.join(out, "030_aspects - Dictionary-Taxonomy.xlsx"),
      "x",
    );
    fs.writeFileSync(path.join(out, "099_relica.xlsx"), "x");
    await expect(run()).rejects.toThrow(
      /030_aspects - Dictionary-Taxonomy.xlsx/,
    );
  });

  it("refuses a hand decision that matches nothing in the release", async () => {
    await expect(
      run({ decisions: { ...DECISIONS, skippedFacts: { "9999999": "gone" } } }),
    ).rejects.toThrow(
      /don't fit this release \(made for the test release\): skip of fact 9999999/,
    );
    // The July 2020 decisions are the default, and don't fit here
    await expect(run({ decisions: undefined })).rejects.toThrow(
      /made for the Gellish English dictionary, July 2020/,
    );
  });

  it("refuses an added row the release already states", async () => {
    const repeat = {
      reason: "a definition the release has",
      cells: fact({
        "2": "1260",
        "101": "composition",
        "60": "1146",
        "15": "4658",
      }),
    };
    await expect(
      run({ decisions: { ...DECISIONS, addedRows: [repeat] } }),
    ).rejects.toThrow(
      /added row 1260 > 1146 > 4658, which the release states as fact 1001369 \(Formal language definition base row 4\)/,
    );
  });

  it("refuses a cell it can't convert, naming the file, the row and the column", async () => {
    await expect(
      run({ decisions: { ...DECISIONS, cellCorrections: [] } }),
    ).rejects.toThrow(
      new ImportError(
        'zeta domain row 6, column 2: "#1.490E-3" is not a number UID: add it to the corrections table',
      ),
    );
  });

  it("refuses a UID below 1000, which the loader would read as a temp", async () => {
    await expect(
      run({ decisions: { ...DECISIONS, collectionRenumbering: {} } }),
    ).rejects.toThrow(/zeta domain row 4, column 50: "100" is below 1000/);
  });

  describe("the command line", () => {
    it("takes a release and an out dir, with the log beside the out dir by default", () => {
      expect(parseArgs(["r.zip", "/x/seeds"])).toEqual({
        source: "r.zip",
        outDir: "/x/seeds",
        logDir: "/x/gellish-import-log",
        relicaFrom: undefined,
      });
      expect(
        parseArgs(["r", "o", "--log", "l", "--relica-from", "s"]),
      ).toMatchObject({ logDir: "l", relicaFrom: "s" });
    });

    it("refuses a missing argument or an unknown option", () => {
      expect(() => parseArgs(["r"])).toThrow(/usage/);
      expect(() => parseArgs(["r", "o", "--force"])).toThrow(
        /unknown option --force/,
      );
      expect(() => parseArgs(["r", "o", "--log"])).toThrow(/needs a directory/);
    });
  });
});

/**
 * The July 2020 release itself, when GELLISH_2020_RELEASE names its zip or
 * directory (e.g. ~/Downloads/Gellish-Dictionary-zip-CSV-files-July-2020.zip).
 * It needs NODE_OPTIONS=--max-old-space-size=1024: ts-jest holds ~400 MB
 * before the import starts, and the import ~150 MB more (the command line
 * runs it in a 256 MB heap).
 */
const onRelease = process.env.GELLISH_2020_RELEASE ? describe : describe.skip;

onRelease("Gellish import of the July 2020 release (#18)", () => {
  it("reads 117,760 rows and writes 117,725 into the seed files", async () => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gellish-2020-"));
    try {
      const s = await importRelease({
        source: process.env.GELLISH_2020_RELEASE!,
        outDir: path.join(tmp, "seeds"),
        logDir: path.join(tmp, "log"),
      });
      expect(s.files).toHaveLength(19);
      expect(s.totals).toMatchObject({
        read: 117760,
        blank: 0,
        written: 117674,
        moved: 50,
        added: 1,
        skipped: 36,
        rowsInSeeds: 117725,
      });
      expect(s.totals.changes).toMatchObject({
        "uid-thousands-dot": 35218,
        "uid-number-form": 31,
        "date-unread": 2,
        "sequence-unread": 2,
      });
      expect(s.repeatedTriples).toBe(97);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      jest.restoreAllMocks();
    }
  }, 120000);
});
