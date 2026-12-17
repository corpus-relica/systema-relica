import { classifySeedUidCell, SeedUidCellError } from "../seed-uid";

// A seed file's UID cell is read by its shape, as text (#34).
describe("classifySeedUidCell", () => {
  const classify = (cell: string | null | undefined) =>
    classifySeedUidCell(cell, 1000);

  it("reads an empty cell as empty (no collection = global)", () => {
    expect(classify("")).toEqual({ kind: "empty" });
    expect(classify("  ")).toEqual({ kind: "empty" });
    expect(classify(null)).toEqual({ kind: "empty" });
    expect(classify(undefined)).toEqual({ kind: "empty" });
  });

  it("reads 1 to 999 and any negative number as a temp, keyed by its text", () => {
    expect(classify("1")).toEqual({ kind: "temp", key: "1" });
    expect(classify("999")).toEqual({ kind: "temp", key: "999" });
    expect(classify("-939001")).toEqual({ kind: "temp", key: "-939001" });
    expect(classify("1,23")).toEqual({ kind: "temp", key: "123" });
  });

  it("passes digits at or above the temp ceiling through as a UID", () => {
    expect(classify("1000")).toEqual({ kind: "uid", uid: "1000" });
    expect(classify("730000")).toEqual({ kind: "uid", uid: "730000" });
    expect(classify("1,005,738")).toEqual({ kind: "uid", uid: "1005738" });
    expect(classify("9007199254740991")).toEqual({
      kind: "uid",
      uid: "9007199254740991",
    });
  });

  it("follows the configured ceiling", () => {
    expect(classifySeedUidCell("1500", 2000)).toEqual({
      kind: "temp",
      key: "1500",
    });
  });

  it("passes a canonical # number through byte for byte, never as a temp", () => {
    for (const uid of ["#34E-1", "#340E-2", "#12000", "#-101E-1", "#0", "#5"]) {
      expect(classify(uid)).toEqual({ kind: "uid", uid });
    }
  });

  it("refuses a # number not written in its one form, saying how to write it", () => {
    expect(() => classify("#007")).toThrow(/"#007" .* write #7/);
    expect(() => classify("#1E+6")).toThrow(/write #1000000/);
    expect(() => classify("#-0")).toThrow(SeedUidCellError);
    expect(() => classify("#3E-01")).toThrow(SeedUidCellError);
    expect(() => classify("#REF!")).toThrow(/"#REF!" is not a number UID/);
  });

  it("refuses 0, telling the author to leave the cell empty", () => {
    expect(() => classify("0")).toThrow(
      /"0" is not a UID: leave the cell empty/,
    );
    expect(() => classify("-0")).toThrow(SeedUidCellError);
  });

  it("refuses any other text", () => {
    for (const cell of [
      "abc",
      "12abc",
      "1.5",
      "007",
      "+5",
      "1e6",
      "99999999999999999",
    ]) {
      expect(() => classify(cell)).toThrow(SeedUidCellError);
    }
  });
});
