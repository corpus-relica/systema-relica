import * as ExcelJS from "exceljs";

/**
 * Writing one seed workbook the loader reads (#18): `.xlsx` (an `.xls`
 * cuts every text cell at 255 characters), one sheet, the three header
 * rows (parameters, column ids, column names), then the data rows. Every
 * cell is written as text, so the loader (SheetJS, `raw: false`) reads
 * back exactly what was written; an empty cell is left out. Rows are
 * streamed to the file, so a 35,000-row file never sits in memory whole.
 */

// Fixed workbook dates, so a re-run changes no document property
const WORKBOOK_DATE = new Date(Date.UTC(2020, 6, 1));

export class SeedWorkbook {
  private readonly book: ExcelJS.stream.xlsx.WorkbookWriter;
  private readonly sheet: ExcelJS.Worksheet;

  constructor(file: string) {
    this.book = new ExcelJS.stream.xlsx.WorkbookWriter({
      filename: file,
      useStyles: false,
      useSharedStrings: false,
    });
    this.book.creator = "Relica gellish:import (#18)";
    this.book.created = WORKBOOK_DATE;
    this.book.modified = WORKBOOK_DATE;
    this.sheet = this.book.addWorksheet("facts");
  }

  /** Append one row; cells are text, and "" is an empty cell. */
  row(cells: string[]): void {
    this.sheet.addRow(cells.map((c) => (c === "" ? null : c))).commit();
  }

  async close(): Promise<void> {
    this.sheet.commit();
    await this.book.commit();
  }
}
