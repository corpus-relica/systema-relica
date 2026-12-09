/**
 * The search eval runner (#960). See README.md.
 *
 *   yarn workspace @relica/archivist search:eval [--adapter portal-rest]
 *     [--set <n>] [--split tune|holdout|all] [--bucket <a,b>]
 *     [--compare <report.json>] [--allow-skips] [--unfrozen]
 *   yarn workspace @relica/archivist search:eval:verify [--set <n>]
 *   yarn workspace @relica/archivist search:eval:verify --freeze [--set <n>]
 *     [--supersedes <n>] [--note <text>]   (verify, then write MANIFEST.json)
 *
 * Reads the dev DB (to resolve refs and benson's scope) and asks the search
 * endpoint as benson; writes nothing but its report.
 *
 * Exit codes: 0 ok · 1 a regression against --compare · 2 a case returned
 * something benson must not see · 3 the endpoint failed · 4 cases skipped
 * (refs that don't resolve) without --allow-skips · 5 the set or its
 * manifest is wrong.
 */
import { execSync } from "child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "fs";
import { join } from "path";
import { Pool } from "pg";
import { AdapterError, Fetch, SearchAdapter } from "./adapters/adapter";
import { bensonToken, BENSON } from "./adapters/auth";
import { portalRestAdapter } from "./adapters/portal-rest";
import {
  portalHybridAdapter,
  portalHybridVectorsAdapter,
} from "./adapters/portal-hybrid";
import {
  MANIFEST,
  Manifest,
  buildManifest,
  loadCases,
  manifestMismatches,
} from "./freeze";
import { CaseResult, scoreCase, summarize, summarizeBy } from "./metrics";
import { Report, compareReports, formatTable } from "./report";
import { pgLookup, resolveCase, scopeOf, verifyCases } from "./resolve";

const WINDOW = "100";

const ADAPTERS: Record<
  string,
  (fetchFn: Fetch, token: string) => SearchAdapter
> = {
  "portal-rest": portalRestAdapter,
  "portal-hybrid": portalHybridAdapter,
  "portal-hybrid-vectors": portalHybridVectorsAdapter,
};

function args() {
  const argv = process.argv.slice(2);
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const setsDir = value("--sets") ?? join(__dirname, "sets");
  const sets = existsSync(setsDir)
    ? readdirSync(setsDir)
        .filter((d) => /^\d+$/.test(d))
        .map(Number)
        .sort((a, b) => a - b)
    : [];
  return {
    setsDir,
    set: Number(value("--set") ?? sets[sets.length - 1]),
    adapter: value("--adapter") ?? "portal-rest",
    split: value("--split") ?? "tune",
    buckets: value("--bucket")?.split(","),
    compare: value("--compare"),
    out: value("--out") ?? join(__dirname, "reports"),
    verify: argv.includes("--verify") || argv.includes("--freeze"),
    freeze: argv.includes("--freeze"),
    supersedes: value("--supersedes"),
    note: value("--note"),
    allowSkips: argv.includes("--allow-skips"),
    unfrozen: argv.includes("--unfrozen"),
  };
}

function commit(): string {
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: __dirname })
      .toString()
      .trim();
    const dirty = execSync("git status --porcelain -- .", { cwd: __dirname })
      .toString()
      .trim();
    return dirty ? `${sha}+dirty` : sha;
  } catch {
    return "unknown";
  }
}

async function main(): Promise<number> {
  const opts = args();
  const dir = join(opts.setsDir, String(opts.set));
  if (!Number.isFinite(opts.set) || !existsSync(dir)) {
    console.error(`no set ${opts.set} under ${opts.setsDir}`);
    return 5;
  }
  const cases = loadCases(dir);

  const manifestPath = join(dir, MANIFEST);
  let manifest: Manifest | null = null;
  if (opts.freeze && existsSync(manifestPath)) {
    console.error(`set ${opts.set} is already frozen; a change is a new set`);
    return 5;
  }
  if (existsSync(manifestPath)) {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const mismatches = manifestMismatches(dir, manifest);
    if (mismatches.length) {
      console.error(
        `set ${opts.set} doesn't match its manifest (a frozen set is never edited; make sets/${opts.set + 1}):\n  ${mismatches.join("\n  ")}`,
      );
      return 5;
    }
  } else if (!opts.verify && !opts.unfrozen) {
    console.error(
      `set ${opts.set} isn't frozen yet; pass --unfrozen to score it anyway`,
    );
    return 5;
  }

  const pool = new Pool({
    host: process.env.POSTGRES_HOST || "localhost",
    port: Number(process.env.POSTGRES_PORT || 5432),
    database: process.env.POSTGRES_DB || "postgres",
    user: process.env.POSTGRES_USER || "postgres",
    password: process.env.POSTGRES_PASSWORD || "password",
    max: 2,
  });
  try {
    const lookup = pgLookup(pool);
    const scope = await scopeOf(lookup, BENSON.defaultCollectionId);

    if (opts.verify) {
      const { problems, drift } = await verifyCases(lookup, cases, scope);
      console.log(
        `set ${opts.set}: ${cases.length} cases, benson's scope ${scope.length} collections`,
      );
      for (const d of drift) console.log(`drift  ${d}`);
      for (const p of problems)
        console.log(
          `PROBLEM ${p.caseId} ${p.field} ${JSON.stringify(p.ref)}: ${p.problem}`,
        );
      console.log(
        problems.length ? `${problems.length} problems` : "no problems",
      );
      if (problems.length) return 4;
      if (opts.freeze) {
        const frozen = buildManifest(dir, opts.set, {
          ...(opts.supersedes ? { supersedes: Number(opts.supersedes) } : {}),
          ...(opts.note ? { note: opts.note } : {}),
        });
        writeFileSync(manifestPath, JSON.stringify(frozen, null, 2) + "\n");
        console.log(
          `frozen   set ${opts.set}: ${Object.keys(frozen.files).length} files, ${frozen.setHash}`,
        );
      }
      return 0;
    }

    const makeAdapter = ADAPTERS[opts.adapter];
    if (!makeAdapter) {
      console.error(
        `unknown adapter ${opts.adapter} (${Object.keys(ADAPTERS).join(", ")})`,
      );
      return 5;
    }
    const fetchFn = fetch as unknown as Fetch;
    const adapter = makeAdapter(fetchFn, await bensonToken(fetchFn));

    const chosen = cases.filter(
      (c) =>
        // Scope controls (nothing to find) run in every split: a leak is never held out.
        (opts.split === "all" ||
          c.split === opts.split ||
          c.expect.length === 0) &&
        (!opts.buckets || opts.buckets.includes(c.bucket)),
    );
    const results: CaseResult[] = [];
    const drift: string[] = [];
    const skipped: Report["skipped"] = [];
    for (const c of chosen) {
      const r = await resolveCase(lookup, c);
      drift.push(...r.drift);
      if (r.problems.length) {
        skipped.push(
          ...r.problems.map((p) => ({ caseId: c.id, problem: p.problem })),
        );
        continue;
      }
      try {
        const hits = await adapter.search({
          query: c.query,
          filter: c.filter,
          valuesOf: r.valuesOf,
          limit: WINDOW,
        });
        results.push(scoreCase(r.resolved, hits, adapter.stage));
      } catch (error) {
        if (!(error instanceof AdapterError)) throw error;
        results.push({
          ...scoreCase(r.resolved, [], adapter.stage),
          rank: null,
          rankWithAcceptable: null,
          error: error.message,
        });
      }
    }

    const report: Report = {
      set: opts.set,
      setHash: manifest?.setHash ?? null,
      adapter: adapter.name,
      stage: adapter.stage,
      commit: commit(),
      date: new Date().toISOString(),
      split: opts.split,
      window: WINDOW,
      scopeSize: scope.length,
      overall: summarize(results),
      buckets: summarizeBy(results),
      cases: results,
      drift,
      skipped,
    };
    mkdirSync(opts.out, { recursive: true });
    const file = join(
      opts.out,
      `${report.set}__${report.adapter}__${report.split}__${report.date.slice(0, 10)}__${report.commit}.json`,
    );
    writeFileSync(file, JSON.stringify(report, null, 2) + "\n");

    console.log(formatTable(report));
    for (const d of drift) console.log(`drift    ${d}`);
    for (const s of skipped) console.log(`skipped  ${s.caseId}: ${s.problem}`);
    for (const r of results.filter((x) => x.error))
      console.log(`ERROR    ${r.id}: ${r.error}`);
    for (const r of results.filter((x) => x.leaked.length))
      console.log(`LEAK     ${r.id}: returned ${r.leaked.join(", ")}`);
    console.log(`report   ${file}`);

    let code = 0;
    if (opts.compare) {
      const before: Report = JSON.parse(readFileSync(opts.compare, "utf8"));
      const { regressions, improvements } = compareReports(before, report);
      for (const i of improvements) console.log(`better   ${i}`);
      for (const r of regressions) console.log(`WORSE    ${r}`);
      if (regressions.length) code = 1;
    }
    if (skipped.length && !opts.allowSkips) code = 4;
    if (results.some((r) => r.error)) code = 3;
    if (results.some((r) => r.leaked.length)) code = 2;
    return code;
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(5);
  },
);
