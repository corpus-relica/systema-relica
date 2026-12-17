import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import JSZip = require("jszip");
import {
  leftOutReason,
  listRelease,
  parseCsv,
  parseReleaseFile,
  ReleaseFormatError,
  sourceRowOf,
} from "../release";

/**
 * #18: reading a Gellish dictionary release as published: `;`-separated
 * CSV, UTF-8, CRLF, three header rows, as a zip or an unpacked directory.
 */

const HEADER =
  '"Gellish";"English";"Version:";"9.2";"2020-June-29";"domain dictionary";"A test file"\r\n' +
  '"0";"69";" 2 ";"101";"1";"60";"3";"15";"201";;"65"\r\n' +
  '"Seq";"Lang";"LH";"LH name";"Fact";"Rel";"Phrase";"RH";"RH name";"UID of phrase type";"Definition"\r\n';

describe("Gellish release reading (#18)", () => {
  describe("parseCsv", () => {
    it("splits cells on ; and rows on CRLF or LF", () => {
      expect(parseCsv("a;b;c\r\nd;e;f\ng;h;i")).toEqual([
        ["a", "b", "c"],
        ["d", "e", "f"],
        ["g", "h", "i"],
      ]);
    });

    it('keeps ;, a doubled "" and line breaks inside a quoted cell', () => {
      expect(parseCsv('"a;b";"say ""hi""";"line 1\r\nline 2"\r\nx;;z')).toEqual(
        [
          ["a;b", 'say "hi"', "line 1\r\nline 2"],
          ["x", "", "z"],
        ],
      );
    });

    it("keeps a quote inside an unquoted cell as written", () => {
      expect(parseCsv('5" pipe;b')).toEqual([['5" pipe', "b"]]);
    });

    it("drops a BOM and ends on a last row with no line break", () => {
      expect(parseCsv("﻿a;b\r\n")).toEqual([["a", "b"]]);
      expect(parseCsv("a;b")).toEqual([["a", "b"]]);
    });

    it("refuses a quoted cell that never ends", () => {
      expect(() => parseCsv('a;"b\r\nc')).toThrow(ReleaseFormatError);
    });
  });

  describe("parseReleaseFile", () => {
    it("separates the three header rows from the data and trims the column ids", () => {
      const file = parseReleaseFile(
        "test",
        Buffer.from(
          HEADER +
            '"1";"910036";"730000";"anything";"9";"1146";"is a kind of";"2";"x";"6066";"def"\r\n',
        ),
      );
      expect(file.params[3]).toBe("9.2");
      expect(file.ids).toEqual([
        "0",
        "69",
        "2",
        "101",
        "1",
        "60",
        "3",
        "15",
        "201",
        "",
        "65",
      ]);
      expect(file.names[9]).toBe("UID of phrase type");
      expect(file.rows).toHaveLength(1);
      expect(file.rows[0][2]).toBe("730000");
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it("numbers data rows as a spreadsheet does: the first is row 4", () => {
      expect(sourceRowOf(0)).toBe(4);
    });

    it("refuses a file that isn't a Gellish dictionary file", () => {
      expect(() =>
        parseReleaseFile("x", Buffer.from("a;b\r\nc;d\r\ne;f\r\n")),
      ).toThrow(/not a Gellish dictionary file/);
      expect(() => parseReleaseFile("x", Buffer.from('"Gellish"\r\n'))).toThrow(
        /header rows/,
      );
    });
  });

  describe("listRelease", () => {
    let tmp: string;
    beforeEach(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gellish-release-"));
    });
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("lists a directory's CSV files by name, ignoring other files", async () => {
      const dir = path.join(tmp, "release");
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, "b file.csv"), HEADER);
      fs.writeFileSync(path.join(dir, "a file.csv"), HEADER);
      fs.writeFileSync(path.join(dir, "notes.txt"), "x");
      const entries = await listRelease(dir);
      expect(entries.map((e) => e.name)).toEqual(["a file", "b file"]);
      expect((await entries[0].read()).toString()).toBe(HEADER);
    });

    it("reads the same files from a zip, in sub-folders too", async () => {
      const zip = new JSZip();
      zip.file("a file.csv", HEADER);
      zip.file("sub/b file.csv", HEADER);
      zip.file("__MACOSX/sub/._b file.csv", "junk");
      const file = path.join(tmp, "release.zip");
      fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }));
      const entries = await listRelease(file);
      expect(entries.map((e) => e.name)).toEqual(["a file", "b file"]);
      expect((await entries[1].read()).toString()).toBe(HEADER);
    });

    it("refuses a missing source, a non-zip file and a release with no CSV", async () => {
      await expect(listRelease(path.join(tmp, "nothing"))).rejects.toThrow(
        /does not exist/,
      );
      fs.writeFileSync(path.join(tmp, "x.txt"), "x");
      await expect(listRelease(path.join(tmp, "x.txt"))).rejects.toThrow(
        /neither a directory nor a .zip/,
      );
      const empty = path.join(tmp, "empty");
      fs.mkdirSync(empty);
      await expect(listRelease(empty)).rejects.toThrow(/no .csv files/);
    });
  });

  it("leaves out the rules file, and only it", () => {
    expect(leftOutReason("rules - logical consequence relations")).toMatch(
      /if-then-else/,
    );
    expect(leftOutReason("roles of aspects")).toBeNull();
  });
});
