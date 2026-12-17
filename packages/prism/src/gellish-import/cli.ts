import * as path from "path";
import { importRelease, ImportError } from "./importer";
import { ReleaseFormatError } from "./release";

/**
 * `yarn workspace @relica/prism gellish:import <release> <out dir>
 *  [--log <dir>] [--relica-from <seed dir>]`, or from a release build:
 * `node dist/gellish-import/cli.js …` (#18).
 *
 * <release> is the dictionary's zip as downloaded from gellish.net, or the
 * directory it was unpacked into. The seed workbooks go to <out dir>; the
 * log (summary.json, exceptions.tsv and the gzipped changes, rows and
 * repeated triples) to --log, by default <out dir>/../gellish-import-log.
 * --relica-from copies Relica's own seeds (099 and up) from a seed
 * directory, so <out dir> loads as it is.
 */

const USAGE =
  "usage: gellish:import <release zip or dir> <out dir> [--log <dir>] [--relica-from <seed dir>]";

export function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--log" || a === "--relica-from") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--"))
        throw new Error(`${a} needs a directory`);
      flags[a] = v;
    } else if (a.startsWith("--")) {
      throw new Error(`unknown option ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length !== 2) throw new Error(USAGE);
  const [source, outDir] = positional;
  return {
    source,
    outDir,
    logDir:
      flags["--log"] ??
      path.join(path.dirname(path.resolve(outDir)), "gellish-import-log"),
    relicaFrom: flags["--relica-from"],
  };
}

async function main() {
  let opts: ReturnType<typeof parseArgs>;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(
      error.message === USAGE ? USAGE : `${error.message}\n${USAGE}`,
    );
    process.exit(2);
  }
  try {
    const s = await importRelease(opts);
    const t = s.totals;
    console.log(
      `${s.files.length} library files and ${s.supplement.output} written to ${opts.outDir}`,
    );
    console.log(
      `rows: ${t.read} read, ${t.blank} blank, ${t.written} written, ${t.moved} moved to new fact UIDs, ${t.added} added, ${t.skipped} skipped`,
    );
    console.log(
      `${t.rowsInSeeds} rows in the seed files; rows hash ${s.rowsSha256}`,
    );
    if (s.relica.length)
      console.log(`copied from ${opts.relicaFrom}: ${s.relica.join(", ")}`);
    console.log(`log: ${opts.logDir}`);
  } catch (error) {
    if (error instanceof ImportError || error instanceof ReleaseFormatError) {
      console.error(`gellish:import: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
}

if (require.main === module) {
  void main();
}
