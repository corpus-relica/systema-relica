import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { BatchService } from "../batch.service";

/**
 * #15: a fresh install from the seeds loads every row of every file and
 * refuses none. The real loader (`seedDatabase`) reads the real seed_xls/
 * files, against a stub of Postgres that answers an INSERT the way the
 * tables would: one row written, or none for a UID already taken (as
 * `ON CONFLICT … DO NOTHING` does). So it proves the read path and the
 * refusals on today's seeds, not Postgres itself.
 *
 * The workbooks hold ~122,000 rows, and the largest takes ~360 MB to read,
 * so this runs only with SEED_REAL_FILES=1, alone, at 1024 MB:
 *
 *   SEED_REAL_FILES=1 NODE_OPTIONS='--max-old-space-size=1024' \
 *     yarn workspace @relica/prism test src/batch/__tests__/seed-real-files.spec.ts
 */

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SEED_DIR = path.join(REPO_ROOT, "seed_xls");
const LONG = 900_000;

const onRealFiles =
  process.env.SEED_REAL_FILES === "1" ? describe : describe.skip;

onRealFiles("Seed loader on the real seed files (#15)", () => {
  let csvDir: string;

  beforeAll(() => {
    csvDir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-real-files-"));
  });

  afterAll(() => {
    fs.rmSync(csvDir, { recursive: true, force: true });
  });

  it(
    "loads every row of every seed file and refuses none",
    async () => {
      jest.spyOn(console, "log").mockImplementation(() => undefined);
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      jest.spyOn(console, "error").mockImplementation(() => undefined);

      const factUids = new Set<string>();
      const entityUids = new Set<string>();
      const query = jest.fn(async (sql: string, params: any[] = []) => {
        const uid = String(params[0]);
        const table = sql.includes("INSERT INTO facts")
          ? factUids
          : sql.includes("INSERT INTO entities")
            ? entityUids
            : null;
        if (!table) return { rows: [], rowCount: 0 };
        const had = table.has(uid);
        table.add(uid);
        return { rows: [], rowCount: had ? 0 : 1 };
      });
      const pg = { query, isDatabaseEmpty: jest.fn(async () => true) };
      const config = {
        get: jest.fn((key: string, fallback: any) =>
          key === "PRISM_SEED_XLS_DIR"
            ? SEED_DIR
            : key === "PRISM_CSV_OUTPUT_DIR"
              ? csvDir
              : fallback,
        ),
      } as any;

      const result = await new BatchService(config, pg as any).seedDatabase();
      jest.restoreAllMocks();

      expect(result.error).toBeUndefined();
      expect(result.success).toBe(true);

      // One report per workbook in the directory, in load order
      const workbooks = fs
        .readdirSync(SEED_DIR)
        .filter((file) => /\.xlsx?$/i.test(file))
        .sort();
      const { files, totals } = result.statistics!;
      expect(files.map((f) => f.file)).toEqual(workbooks);

      for (const report of files) {
        const { file, rowsRead, refused, rowsAfterBlankRun10 } = report;
        // Every row read loaded; none refused, none after a long blank run
        // (where the loader used to stop reading a sheet)
        expect({ file, refused, rowsAfterBlankRun10 }).toEqual({
          file,
          refused: 0,
          rowsAfterBlankRun10: 0,
        });
        expect({ file, loaded: report.facts.loaded }).toEqual({
          file,
          loaded: rowsRead,
        });
      }

      expect(totals.refused).toBe(0);
      expect(totals.facts.loaded).toBe(totals.rowsRead);
      expect(totals.facts.loaded).toBe(factUids.size);
      expect(totals.facts.loaded).toBeGreaterThan(100_000);
      expect(totals.entities.loaded).toBe(entityUids.size);
    },
    LONG,
  );
});
