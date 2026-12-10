import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import JSZip = require("jszip");

/**
 * Reading a Gellish dictionary release as van Renssen publishes it (#18):
 * one CSV file per domain, `;`-separated, UTF-8, three header rows (the
 * file's parameters, the column ids, the column names), then one fact per
 * row. The July 2020 release is a zip of 20 such files on gellish.net; the
 * importer reads the zip as downloaded, or a directory it was unpacked into.
 */

/** One CSV file of a release, parsed. */
export interface ReleaseFile {
  /** The file name without `.csv`, e.g. "mathematics & shapes". */
  name: string;
  /** sha256 of the file's bytes, for the log. */
  sha256: string;
  /** Row 1: the file's parameters (language, version, date, title …). */
  params: string[];
  /** Row 2: the column ids, trimmed. An empty id is a column with no id. */
  ids: string[];
  /** Row 3: the column names. */
  names: string[];
  /** The data rows, as written. Row `i` is the file's row `i + 4`. */
  rows: string[][];
}

/**
 * The release row number of data row `i`: 1-based and counting records, as
 * a spreadsheet opening the file shows it. A text editor's line number can
 * be higher, since 104 cells of the release hold line breaks.
 */
export const sourceRowOf = (i: number): number => i + HEADER_ROWS + 1;

/** Parameter row, id row, name row. */
export const HEADER_ROWS = 3;

/** A release file the importer leaves out, and why. */
export interface LeftOutFile {
  name: string;
  reason: string;
}

/**
 * Files of a release that are not library content. The rules file
 * (`rules - logical consequence relations`, `logic:N` UIDs) illustrates
 * Part 3B's if-then-else pattern: one author, unfinished rules, an old
 * header, and nothing in the Gellish Communicator reads it (#14).
 */
export const LEFT_OUT_FILES: {
  test: (name: string) => boolean;
  reason: string;
}[] = [
  {
    test: (name) => name.startsWith("rules - "),
    reason:
      "an illustration of Part 3B's if-then-else pattern, not library content: logic:N UIDs, unfinished rules, read by no Gellish software (#14)",
  },
];

export const leftOutReason = (name: string): string | null =>
  LEFT_OUT_FILES.find((f) => f.test(name))?.reason ?? null;

/** A release that can't be read as a Gellish CSV release. */
export class ReleaseFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReleaseFormatError";
  }
}

/**
 * Split CSV text into rows: `;` between cells, `"` around a cell that
 * holds `;`, `"` (written `""`) or a line break, CRLF or LF between rows.
 * The release has no BOM today; one is dropped if a later release has it.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (; i < n; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"' && cell === "") {
      quoted = true;
    } else if (c === ";") {
      endCell();
    } else if (c === "\r" && text[i + 1] === "\n") {
      endRow();
      i++;
    } else if (c === "\n") {
      endRow();
    } else {
      cell += c;
    }
  }
  if (quoted) throw new ReleaseFormatError("a quoted cell is never closed");
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** Parse one release file's text. */
export function parseReleaseFile(name: string, bytes: Buffer): ReleaseFile {
  const rows = parseCsv(bytes.toString("utf8"));
  if (rows.length < HEADER_ROWS) {
    throw new ReleaseFormatError(
      `${name}: ${rows.length} rows, fewer than the ${HEADER_ROWS} header rows`,
    );
  }
  const [params, ids, names] = rows;
  if (params[0]?.trim() !== "Gellish") {
    throw new ReleaseFormatError(
      `${name}: the first cell is "${params[0]}", not "Gellish": not a Gellish dictionary file`,
    );
  }
  return {
    name,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    params,
    ids: ids.map((id) => id.trim()),
    names,
    rows: rows.slice(HEADER_ROWS),
  };
}

/** A release file not yet read: its name and a way to read it. */
export interface ReleaseEntry {
  name: string;
  read: () => Promise<Buffer>;
}

const csvName = (file: string) => path.basename(file).replace(/\.csv$/i, "");

/**
 * The CSV files of a release, from a directory or a zip, without reading
 * them yet. Files in a zip's sub-folders count too; anything that isn't a
 * `.csv` is ignored.
 */
export async function listRelease(source: string): Promise<ReleaseEntry[]> {
  if (!fs.existsSync(source)) {
    throw new ReleaseFormatError(`${source} does not exist`);
  }
  let entries: ReleaseEntry[];
  if (fs.statSync(source).isDirectory()) {
    entries = fs
      .readdirSync(source)
      .filter((f) => /\.csv$/i.test(f))
      .map((f) => ({
        name: csvName(f),
        read: async () => fs.readFileSync(path.join(source, f)),
      }));
  } else if (/\.zip$/i.test(source)) {
    const zip = await JSZip.loadAsync(fs.readFileSync(source));
    entries = Object.values(zip.files)
      .filter((f) => !f.dir && /\.csv$/i.test(f.name))
      .filter((f) => !path.basename(f.name).startsWith("._")) // macOS resource forks
      .map((f) => ({
        name: csvName(f.name),
        read: async () => Buffer.from(await f.async("uint8array")),
      }));
  } else {
    throw new ReleaseFormatError(`${source} is neither a directory nor a .zip`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.name)) {
      throw new ReleaseFormatError(
        `the release holds two files named ${e.name}.csv`,
      );
    }
    seen.add(e.name);
  }
  if (entries.length === 0) {
    throw new ReleaseFormatError(`${source} holds no .csv files`);
  }
  return entries.sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
}
