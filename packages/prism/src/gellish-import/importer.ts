import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { classifySeedUidCell } from "../batch/seed-uid";
import {
  convertDateCell,
  convertSequenceCell,
  convertUidCell,
  ImportCellError,
  type CellChangeKind,
  type Converted,
} from "./cells";
import {
  IMPORT_ISSUE,
  JULY_2020,
  type CellCorrection,
  type ImportDecisions,
} from "./corrections";
import {
  leftOutReason,
  listRelease,
  parseReleaseFile,
  sourceRowOf,
  type ReleaseFile,
} from "./release";
import { RowRules, type Origin } from "./rows";
import { SeedWorkbook } from "./workbook";

/**
 * The Gellish import (#18): a dictionary release in, seed workbooks the
 * Prism loader reads and a log of every change out. Library files hold
 * only the release's own UIDs (no temps), so they sort before Relica's
 * seeds (099, 199, 900) without moving any UID those allocate. Rows that
 * need a new fact UID, and the rows the import adds, go into one file of
 * their own (SUPPLEMENT_FILE), with negative temps -(18000 + n).
 */

export const IMPORTER_VERSION = "1.0.0";

/** Release files that load first, in this order (the release notes' order). */
export const FIRST_FILES = [
  "Formal language definition base",
  "units of measures & currencies",
  "extended language definition",
];

/** The import's own file: after Relica's 900 files, so it moves none of their UIDs. */
export const SUPPLEMENT_FILE = `950_gellish 2020 import - moved and added rows (#${IMPORT_ISSUE}).xlsx`;

/** The columns the seed loader requires (batch.service.ts loadFactsToPostgres). */
export const REQUIRED_COLUMNS = [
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
];

/** Columns holding a UID, a date, or a presentation sequence. */
const UID_COLUMNS = new Set([
  "1",
  "2",
  "15",
  "19",
  "50",
  "60",
  "66",
  "67",
  "69",
  "71",
]);
const DATE_COLUMNS = new Set(["9", "10"]);
const SEQUENCE_COLUMN = "0";
const COLLECTION_COLUMN = "50";
/** Changes that lose a cell's content: listed with the exceptions too. */
const UNREAD = new Set<CellChangeKind>(["date-unread", "sequence-unread"]);
const UNREAD_REASON: Partial<Record<CellChangeKind, string>> = {
  "date-unread": "not a calendar day: the date is left empty",
  "sequence-unread": "not a number: the presentation sequence is left empty",
};

/** The Formal base's one column with no id, kept for #17 (the loader ignores it). */
const NAMED_COLUMNS: Record<string, string> = {
  "UID of phrase type": "phrase_type",
};

/** Above this the seed loader reads a cell as a UID; below it, as a temp. */
const MAX_TEMP_UID = 1000;

/** The highest library file number: Relica's own seeds start at 099. */
const RELICA_FIRST_PREFIX = 99;

export interface ImportOptions {
  /** The release: its zip as downloaded, or a directory of its CSV files. */
  source: string;
  /** Where the seed workbooks go. */
  outDir: string;
  /** Where the log goes. */
  logDir: string;
  /** A seed directory whose Relica files (099 and up) are copied in too. */
  relicaFrom?: string;
  /** The hand decisions for this release; the July 2020 ones by default. */
  decisions?: ImportDecisions;
}

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}

const pad3 = (n: number) => String(n).padStart(3, "0");
const prefixOf = (file: string): number | null => {
  const m = file.match(/^([0-9]{3})_/);
  return m ? Number(m[1]) : null;
};

/** One TSV cell: tabs, line breaks and backslashes escaped. */
const tsv = (v: string | number | null | undefined) =>
  String(v ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\t/g, "\\t")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");

/** Lines written to a gzip file as they come, waiting when it is behind. */
class GzipLines {
  private readonly gzip = zlib.createGzip({ level: 9 });
  private readonly done: Promise<void>;
  constructor(file: string, header: string[]) {
    const out = fs.createWriteStream(file);
    this.gzip.pipe(out);
    this.done = new Promise((resolve, reject) => {
      out.on("finish", resolve);
      out.on("error", reject);
      this.gzip.on("error", reject);
    });
    this.gzip.write(header.join("\t") + "\n");
  }
  async line(cells: (string | number | null | undefined)[]) {
    if (!this.gzip.write(cells.map(tsv).join("\t") + "\n")) {
      await new Promise((resolve) => this.gzip.once("drain", resolve));
    }
  }
  async close() {
    this.gzip.end();
    await this.done;
  }
}

/** How a release file's columns become the output's. */
interface Layout {
  /** Output columns: the source column (or null when padded), the id and the name. */
  columns: { src: number | null; id: string; name: string }[];
  /** Source columns with no id, left out. */
  dropped: { src: number; name: string }[];
  /** Required ids the file lacks, written empty. */
  padded: string[];
}

function layoutOf(file: ReleaseFile, nameOf: Map<string, string>): Layout {
  const columns: Layout["columns"] = [];
  const dropped: Layout["dropped"] = [];
  const seen = new Set<string>();
  file.ids.forEach((raw, src) => {
    const name = (file.names[src] ?? "").trim();
    const id = raw || NAMED_COLUMNS[name] || "";
    if (!id) {
      dropped.push({ src, name });
      return;
    }
    if (seen.has(id)) {
      throw new ImportError(`${file.name}: column id ${id} appears twice`);
    }
    seen.add(id);
    columns.push({ src, id, name });
    if (name && !nameOf.has(id)) nameOf.set(id, name);
  });
  const padded = REQUIRED_COLUMNS.filter((id) => !seen.has(id));
  for (const id of padded) columns.push({ src: null, id, name: "" });
  return { columns, dropped, padded };
}

/** The order the loader reads the release in: FIRST_FILES, then by name. */
export function loadOrder(names: string[]): string[] {
  const first = FIRST_FILES.filter((n) => names.includes(n));
  const rest = names.filter((n) => !FIRST_FILES.includes(n)).sort();
  return [...first, ...rest];
}

interface FileReport {
  output: string;
  source: string;
  sha256: string;
  version: string;
  date: string;
  title: string;
  columns: {
    padded: string[];
    dropped: { column: number; name: string; cells: number }[];
    kept: string[];
  };
  rows: {
    read: number;
    blank: number;
    written: number;
    skipped: number;
    moved: number;
  };
  skipped: Record<string, number>;
  moved: Record<string, number>;
  changes: Record<string, number>;
  rowsSha256: string;
}

export interface ImportSummary {
  importer: { version: string };
  release: {
    source: string;
    files: number;
    leftOut: { name: string; reason: string }[];
  };
  files: FileReport[];
  supplement: {
    output: string;
    moved: number;
    added: number;
    rowsSha256: string;
  };
  totals: {
    read: number;
    blank: number;
    written: number;
    skipped: number;
    moved: number;
    added: number;
    rowsInSeeds: number;
    changes: Record<string, number>;
  };
  repeatedTriples: number;
  relica: string[];
  rowsSha256: string;
}

const bump = (m: Record<string, number>, k: string, by = 1) => {
  m[k] = (m[k] ?? 0) + by;
};

/** Run the import. Throws ImportError (or ImportCellError) and writes no summary when it can't finish. */
export async function importRelease(
  opts: ImportOptions,
): Promise<ImportSummary> {
  const decisions = opts.decisions ?? JULY_2020;
  const {
    cellCorrections: CELL_CORRECTIONS,
    skippedFacts: SKIPPED_FACTS,
    collectionRenumbering: COLLECTION_RENUMBERING,
    addedRows: ADDED_ROWS,
  } = decisions;
  const entries = await listRelease(opts.source);
  const leftOut = entries
    .map((e) => ({ name: e.name, reason: leftOutReason(e.name) }))
    .filter((e): e is { name: string; reason: string } => e.reason !== null);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const order = loadOrder(
    entries.map((e) => e.name).filter((n) => !leftOutReason(n)),
  );
  if (order.length >= RELICA_FIRST_PREFIX) {
    throw new ImportError(
      `${order.length} files: library files must number below ${pad3(RELICA_FIRST_PREFIX)}`,
    );
  }
  const outputs = order.map((name, i) => `${pad3(i)}_${name}.xlsx`);

  fs.mkdirSync(opts.outDir, { recursive: true });
  const stale = fs
    .readdirSync(opts.outDir)
    .filter((f) => /\.xlsx?$/i.test(f))
    .filter((f) => {
      const p = prefixOf(f);
      return p !== null && p < RELICA_FIRST_PREFIX && !outputs.includes(f);
    });
  if (stale.length > 0) {
    throw new ImportError(
      `${opts.outDir} already holds library files the import doesn't write, which would load beside it: ${stale.join(", ")}`,
    );
  }
  fs.mkdirSync(opts.logDir, { recursive: true });

  // Every row skipped, moved or added and every cell decided by hand: a
  // few hundred lines, kept in memory and written as plain text
  const exceptionLines: string[] = [];
  const exception = async (cells: (string | number)[]) => {
    exceptionLines.push(cells.map(tsv).join("\t"));
  };
  const changes = new GzipLines(path.join(opts.logDir, "changes.tsv.gz"), [
    "file",
    "row",
    "fact_uid",
    "column",
    "kind",
    "before",
    "after",
  ]);
  const rowsLog = new GzipLines(path.join(opts.logDir, "rows.tsv.gz"), [
    "out_file",
    "out_row",
    "src_file",
    "src_row",
    "src_fact_uid",
    "fact_uid",
    "lh",
    "rel",
    "rh",
    "collection",
  ]);

  const rules = new RowRules(SKIPPED_FACTS);
  const nameOf = new Map<string, string>();
  const usedCorrections = new Set<CellCorrection>();
  const usedRenumbering = new Set<string>();
  const moved: {
    cells: Map<string, string>;
    at: Origin;
    srcFactUid: string;
    reason: string;
  }[] = [];
  const reports: FileReport[] = [];
  const total = createHash("sha256");
  const totals: ImportSummary["totals"] = {
    read: 0,
    blank: 0,
    written: 0,
    skipped: 0,
    moved: 0,
    added: 0,
    rowsInSeeds: 0,
    changes: {},
  };

  for (const [i, name] of order.entries()) {
    const file = parseReleaseFile(name, await byName.get(name)!.read());
    const layout = layoutOf(file, nameOf);
    const output = outputs[i];
    const book = new SeedWorkbook(path.join(opts.outDir, output));
    book.row(
      layout.columns.map((c) =>
        c.src === null ? "" : file.params[c.src] ?? "",
      ),
    );
    book.row(layout.columns.map((c) => c.id));
    book.row(layout.columns.map((c) => c.name || c.id));
    const hash = createHash("sha256");
    const report: FileReport = {
      output,
      source: `${name}.csv`,
      sha256: file.sha256,
      version: (file.params[3] ?? "").trim(),
      date: (file.params[4] ?? "").trim(),
      title: (file.params[6] ?? "").trim(),
      columns: {
        padded: layout.padded,
        dropped: layout.dropped.map((d) => ({
          column: d.src,
          name: d.name,
          cells: 0,
        })),
        kept: layout.columns.filter((c) => c.src !== null).map((c) => c.id),
      },
      rows: {
        read: file.rows.length,
        blank: 0,
        written: 0,
        skipped: 0,
        moved: 0,
      },
      skipped: {},
      moved: {},
      changes: {},
      rowsSha256: "",
    };
    let outRow = 3;
    const factCol = layout.columns.find((c) => c.id === "1");

    for (const [r, raw] of file.rows.entries()) {
      const at: Origin = { file: file.name, row: sourceRowOf(r) };
      if (raw.every((c) => c.trim() === "")) {
        report.rows.blank++;
        continue;
      }
      const source = (src: number | null) =>
        src === null ? "" : raw[src] ?? "";
      const srcFactUid = source(factCol?.src ?? null).trim();

      for (const d of report.columns.dropped) {
        const v = source(d.column);
        if (v.trim() !== "") {
          d.cells++;
          await exception([
            "dropped-cell",
            file.name,
            at.row,
            srcFactUid,
            `#${d.column + 1} (no id)`,
            v,
            "",
            "a cell in a column with no id: the loader has nowhere to put it",
          ]);
        }
      }

      const cells = new Map<string, string>();
      for (const col of layout.columns) {
        let before = source(col.src);
        if (UID_COLUMNS.has(col.id)) {
          const fix = CELL_CORRECTIONS.find(
            (c) => c.factUid === srcFactUid && c.from === before.trim(),
          );
          if (fix) {
            usedCorrections.add(fix);
            await exception([
              "corrected-cell",
              file.name,
              at.row,
              srcFactUid,
              col.id,
              before,
              fix.to,
              fix.reason,
            ]);
            before = fix.to;
          }
          const renumber =
            col.id === COLLECTION_COLUMN
              ? COLLECTION_RENUMBERING[before.trim()]
              : undefined;
          if (renumber) {
            usedRenumbering.add(before.trim());
            await exception([
              "renumbered-collection",
              file.name,
              at.row,
              srcFactUid,
              col.id,
              before,
              renumber.uid,
              renumber.reason,
            ]);
            before = renumber.uid;
          }
        }
        let converted: Converted;
        try {
          converted = UID_COLUMNS.has(col.id)
            ? convertUidCell(before)
            : DATE_COLUMNS.has(col.id)
              ? convertDateCell(before)
              : col.id === SEQUENCE_COLUMN
                ? convertSequenceCell(before)
                : { value: before };
          if (
            UID_COLUMNS.has(col.id) &&
            classifySeedUidCell(converted.value, MAX_TEMP_UID).kind === "temp"
          ) {
            throw new ImportCellError(
              `"${converted.value}" is below ${MAX_TEMP_UID}, which the seed loader reads as a temp: add it to the corrections`,
            );
          }
        } catch (error) {
          if (error instanceof ImportCellError) {
            throw new ImportError(
              `${file.name} row ${at.row}, column ${col.id}: ${error.message}`,
            );
          }
          throw error;
        }
        if (converted.change) {
          bump(report.changes, converted.change);
          await changes.line([
            file.name,
            at.row,
            srcFactUid,
            col.id,
            converted.change,
            before,
            converted.value,
          ]);
          if (UNREAD.has(converted.change)) {
            await exception([
              converted.change,
              file.name,
              at.row,
              srcFactUid,
              col.id,
              before,
              "",
              UNREAD_REASON[converted.change],
            ]);
          }
        }
        cells.set(col.id, converted.value);
      }

      const fate = rules.decide(
        {
          factUid: cells.get("1") ?? "",
          lh: cells.get("2") ?? "",
          rel: cells.get("60") ?? "",
          rh: cells.get("15") ?? "",
          lhName: cells.get("101") ?? "",
          status: cells.get("8") ?? "",
        },
        at,
      );
      if (fate.fate === "skip") {
        report.rows.skipped++;
        bump(report.skipped, fate.kind);
        await exception([
          "skipped-row",
          file.name,
          at.row,
          srcFactUid,
          "",
          "",
          "",
          fate.reason,
        ]);
        continue;
      }
      if (fate.fate === "move") {
        report.rows.moved++;
        bump(report.moved, fate.kind);
        moved.push({ cells, at, srcFactUid, reason: fate.reason });
        continue;
      }
      const out = layout.columns.map((c) => cells.get(c.id) ?? "");
      book.row(out);
      outRow++;
      report.rows.written++;
      hash.update(out.join("\t") + "\n");
      await rowsLog.line([
        output,
        outRow,
        file.name,
        at.row,
        srcFactUid,
        cells.get("1"),
        cells.get("2"),
        cells.get("60"),
        cells.get("15"),
        cells.get("50"),
      ]);
    }
    await book.close();
    report.rowsSha256 = hash.digest("hex");
    total.update(`${output}\n${report.rowsSha256}\n`);
    reports.push(report);
    totals.read += report.rows.read;
    totals.blank += report.rows.blank;
    totals.written += report.rows.written;
    totals.skipped += report.rows.skipped;
    totals.moved += report.rows.moved;
    for (const [k, n] of Object.entries(report.changes))
      bump(totals.changes, k, n);
  }

  // Every hand decision must still match the release it was made for
  const unused = [
    ...CELL_CORRECTIONS.filter((c) => !usedCorrections.has(c)).map(
      (c) => `cell ${c.from} of fact ${c.factUid}`,
    ),
    ...Object.keys(SKIPPED_FACTS)
      .filter((f) => !rules.usedSkips.has(f))
      .map((f) => `skip of fact ${f}`),
    ...Object.keys(COLLECTION_RENUMBERING)
      .filter((c) => !usedRenumbering.has(c))
      .map((c) => `collection ${c}`),
  ];
  // An added row the release already states is stale too
  for (const add of ADDED_ROWS) {
    const c = add.cells;
    const already = rules.stated({
      factUid: "",
      lh: c["2"] ?? "",
      rel: c["60"] ?? "",
      rh: c["15"] ?? "",
      lhName: c["101"] ?? "",
      status: "",
    });
    if (already)
      unused.push(
        `added row ${c["2"]} > ${c["60"]} > ${c["15"]}, which the release states as fact ${already.factUid} (${already.at.file} row ${already.at.row})`,
      );
  }
  if (unused.length > 0) {
    throw new ImportError(
      `hand decisions that don't fit this release (made for the ${decisions.release}): ${unused.join("; ")}`,
    );
  }

  // The import's own file: moved rows, then added rows, each a new fact UID
  const supplementColumns = [...REQUIRED_COLUMNS];
  for (const m of moved) {
    for (const [id, v] of m.cells) {
      if (v !== "" && !supplementColumns.includes(id))
        supplementColumns.push(id);
    }
  }
  const supplement = new SeedWorkbook(path.join(opts.outDir, SUPPLEMENT_FILE));
  const releaseDate = reports[0]?.date ?? "";
  supplement.row(
    supplementColumns.map(
      (_, i) =>
        [
          "Gellish",
          "English",
          "Version:",
          "9.2",
          releaseDate,
          "Relica supplement",
          `Gellish 2020 import (#${IMPORT_ISSUE}): rows moved to a new fact UID, and rows the import adds`,
        ][i] ?? "",
    ),
  );
  supplement.row(supplementColumns);
  supplement.row(supplementColumns.map((id) => nameOf.get(id) ?? id));
  const supHash = createHash("sha256");
  let n = 0;
  const writeSupplement = async (
    cells: Map<string, string>,
    at: Origin | null,
    srcFactUid: string,
  ) => {
    n++;
    const temp = String(-(IMPORT_ISSUE * 1000 + n));
    cells.set("1", temp);
    const out = supplementColumns.map((id) => cells.get(id) ?? "");
    supplement.row(out);
    supHash.update(out.join("\t") + "\n");
    await rowsLog.line([
      SUPPLEMENT_FILE,
      n + 3,
      at?.file ?? "",
      at?.row ?? "",
      srcFactUid,
      temp,
      cells.get("2"),
      cells.get("60"),
      cells.get("15"),
      cells.get("50"),
    ]);
  };
  for (const m of moved) {
    await writeSupplement(m.cells, m.at, m.srcFactUid);
    await exception([
      "moved-row",
      m.at.file,
      m.at.row,
      m.srcFactUid,
      "1",
      m.srcFactUid,
      String(-(IMPORT_ISSUE * 1000 + n)),
      m.reason,
    ]);
  }
  for (const add of ADDED_ROWS) {
    await writeSupplement(new Map(Object.entries(add.cells)), null, "");
    await exception([
      "added-row",
      SUPPLEMENT_FILE,
      n + 3,
      "",
      "1",
      "",
      String(-(IMPORT_ISSUE * 1000 + n)),
      add.reason,
    ]);
  }
  await supplement.close();
  const supSha = supHash.digest("hex");
  total.update(`${SUPPLEMENT_FILE}\n${supSha}\n`);
  totals.added = ADDED_ROWS.length;
  totals.rowsInSeeds = totals.written + totals.moved + totals.added;

  // Repeated triples load as they are; listed for the grounding work (#19, #20)
  const repeated = new GzipLines(
    path.join(opts.logDir, "repeated-triples.tsv.gz"),
    [
      "lh",
      "rel",
      "rh",
      "first_fact_uid",
      "first_file",
      "first_row",
      "fact_uid",
      "file",
      "row",
    ],
  );
  for (const t of rules.repeatedTriples) {
    await repeated.line([
      ...t.triple.split(" ").slice(0, 3),
      t.first.factUid,
      t.first.at.file,
      t.first.at.row,
      t.again.factUid,
      t.again.at.file,
      t.again.at.row,
    ]);
  }
  await repeated.close();

  const relica: string[] = [];
  if (opts.relicaFrom) {
    for (const f of fs.readdirSync(opts.relicaFrom).sort()) {
      const p = prefixOf(f);
      if (
        !/\.xlsx?$/i.test(f) ||
        p === null ||
        p < RELICA_FIRST_PREFIX ||
        f === SUPPLEMENT_FILE
      )
        continue;
      fs.copyFileSync(path.join(opts.relicaFrom, f), path.join(opts.outDir, f));
      relica.push(f);
    }
  }

  await changes.close();
  await rowsLog.close();
  fs.writeFileSync(
    path.join(opts.logDir, "exceptions.tsv"),
    [
      "kind\tfile\trow\tfact_uid\tcolumn\tbefore\tafter\treason",
      ...exceptionLines,
      "",
    ].join("\n"),
  );

  const summary: ImportSummary = {
    importer: { version: IMPORTER_VERSION },
    release: {
      source: path.basename(opts.source),
      files: entries.length,
      leftOut,
    },
    files: reports,
    supplement: {
      output: SUPPLEMENT_FILE,
      moved: moved.length,
      added: ADDED_ROWS.length,
      rowsSha256: supSha,
    },
    totals,
    repeatedTriples: rules.repeatedTriples.length,
    relica,
    rowsSha256: total.digest("hex"),
  };
  fs.writeFileSync(
    path.join(opts.logDir, "summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  return summary;
}
