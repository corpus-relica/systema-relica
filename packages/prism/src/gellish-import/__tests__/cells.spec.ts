import { classifySeedUidCell } from "../../batch/seed-uid";
import {
  convertDateCell,
  convertSequenceCell,
  convertUidCell,
  ImportCellError,
} from "../cells";

/**
 * #18: one cell of the July 2020 release into what the seed loader reads.
 * Every case is a cell as the release writes it.
 */

describe("Gellish import cells (#18)", () => {
  describe("UID cells", () => {
    it.each([
      ["730000", "730000", undefined],
      ["  1146 ", "1146", undefined],
      ["", "", undefined],
      // Dutch thousands formatting: 35,217 right-hand objects in roles of aspects
      ["862.162", "862162", "uid-thousands-dot"],
      ["4.289", "4289", "uid-thousands-dot"],
      ["100.490", "100490", "uid-thousands-dot"],
      ["1.910.686", "1910686", "uid-thousands-dot"],
      // Gellish numbers (MDR-003): kept when in their one form …
      ["#34E-1", "#34E-1", undefined],
      ["#-101E-1", "#-101E-1", undefined],
      ["#12000", "#12000", undefined],
      // … and written in it when not: the seven powers of ten
      ["#1E+6", "#1000000", "uid-number-form"],
      ["#1E+24", "#1000000000000000000000000", "uid-number-form"],
    ])("%j becomes %j", (cell, value, change) => {
      expect(convertUidCell(cell)).toEqual(
        change ? { value, change } : { value },
      );
    });

    it.each([
      "#1.490E-3",
      "#225E-4-2",
      "abc",
      "12abc",
      "1.5",
      "1,234",
      "0123.456",
    ])("refuses %j: the corrections table must decide it", (cell) => {
      expect(() => convertUidCell(cell)).toThrow(ImportCellError);
    });

    it("never hands the loader a cell it refuses", () => {
      for (const cell of ["730000", "862.162", "#1E+6", "#34E-1", ""]) {
        expect(() =>
          classifySeedUidCell(convertUidCell(cell).value, 1000),
        ).not.toThrow();
      }
    });
  });

  describe("date cells", () => {
    it.each([
      ["17-nov-95", "1995-11-17"],
      ["3-jun-09", "2009-06-03"],
      ["10 mei 03", "2003-05-10"],
      ["27/nov/08", "2008-11-27"],
      ["9/okt/01", "2001-10-09"],
      ["3 dec 97", "1997-12-03"],
      ["5/dec./08", "2008-12-05"],
      ["22-mrt-06", "2006-03-22"],
      ["16-08-2006", "2006-08-16"],
      ["1-JAN-2020", "2020-01-01"],
    ])("%j is %s", (cell, value) => {
      expect(convertDateCell(cell)).toEqual({ value, change: "date-iso" });
    });

    it("keeps an ISO date and an empty cell as they are", () => {
      expect(convertDateCell("2020-06-29")).toEqual({ value: "2020-06-29" });
      expect(convertDateCell("")).toEqual({ value: "" });
    });

    it.each([
      // the two text cells of the release (facts 1195220 and 1910946)
      "ISO 1998:1998 definition 4.30.050",
      "with L = length of cylinder and r = radius of circular cross section.",
      "31-feb-08",
      "29-feb-07",
      "12-xyz-08",
      "32-01-2008",
    ])("leaves %j empty: not a calendar day", (cell) => {
      expect(convertDateCell(cell)).toEqual({
        value: "",
        change: "date-unread",
      });
    });

    it("reads a leap day", () => {
      expect(convertDateCell("29-feb-08").value).toBe("2008-02-29");
    });
  });

  describe("presentation sequence", () => {
    it.each([
      ["4293", "4293", undefined],
      ["", "", undefined],
      ["3.221", "3221", "sequence-thousands-dot"],
      ["10.088", "10088", "sequence-thousands-dot"],
      ["ie", "", "sequence-unread"],
    ])("%j becomes %j", (cell, value, change) => {
      expect(convertSequenceCell(cell)).toEqual(
        change ? { value, change } : { value },
      );
    });
  });
});
