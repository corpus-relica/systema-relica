#!/usr/bin/env node

"use strict";

// Runs one package.json script in every workspace that defines it, one
// package at a time, and lists the packages it skipped (#1001). Yarn 1's
// `yarn workspaces run <script>` has no --if-present: it stops at the first
// package without the script, so root `yarn test` and `yarn type-check`
// used to end there.
//
//   node scripts/run-workspaces.js <script> [options] [-- args for each script]
//
//   --list            print what would run and what is skipped; run nothing
//   --keep-going      run every package even after one fails (default: stop)
//   --node-memory MB  set NODE_OPTIONS=--max-old-space-size=MB for each run,
//                     unless NODE_OPTIONS is already set
//   --dir-env NAME    set the environment variable NAME, for each run, to that
//                     package's folder relative to the repo root (e.g.
//                     packages/archivist); the factory's verify uses it for
//                     JEST_JUNIT_FILE_PATH_PREFIX, so JUnit paths are
//                     repo-relative (#1456)

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");

function usage(message) {
  console.error(
    `${message}\nusage: node scripts/run-workspaces.js <script> [--list] [--keep-going] [--node-memory MB] [--dir-env NAME] [-- args]`,
  );
  process.exit(2);
}

function parseArgs(argv) {
  const options = {
    script: null,
    list: false,
    keepGoing: false,
    nodeMemory: null,
    dirEnv: null,
    passThrough: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      options.passThrough = argv.slice(i + 1);
      break;
    } else if (arg === "--list") options.list = true;
    else if (arg === "--keep-going") options.keepGoing = true;
    else if (arg === "--node-memory") {
      const mb = argv[++i];
      if (!/^\d+$/.test(mb || ""))
        usage(`--node-memory takes a number of MB, got "${mb}"`);
      options.nodeMemory = mb;
    } else if (arg === "--dir-env") {
      const name = argv[++i];
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name || ""))
        usage(`--dir-env takes an environment variable name, got "${name}"`);
      options.dirEnv = name;
    } else if (arg.startsWith("-")) usage(`unknown option ${arg}`);
    else if (options.script)
      usage(`one script at a time (got "${options.script}" and "${arg}")`);
    else options.script = arg;
  }
  if (!options.script) usage("name the script to run");
  return options;
}

// The workspace globs this repo uses are "dir/*" or a plain directory.
function workspaces() {
  const { workspaces: globs = [] } = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  const dirs = [];
  for (const glob of Array.isArray(globs) ? globs : globs.packages || []) {
    if (glob.endsWith("/*")) {
      const parent = path.join(root, glob.slice(0, -2));
      for (const entry of fs.readdirSync(parent).sort())
        dirs.push(path.join(parent, entry));
    } else {
      dirs.push(path.join(root, glob));
    }
  }
  return dirs
    .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
    .map((dir) => {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf8"),
      );
      return {
        name: pkg.name,
        dir: path.relative(root, dir),
        scripts: pkg.scripts || {},
      };
    });
}

const options = parseArgs(process.argv.slice(2));
const all = workspaces();
const toRun = all.filter((w) => options.script in w.scripts);
const skipped = all.filter((w) => !(options.script in w.scripts));
const command = ["yarn", options.script, ...options.passThrough].join(" ");

const env = { ...process.env };
if (options.nodeMemory && !env.NODE_OPTIONS)
  env.NODE_OPTIONS = `--max-old-space-size=${options.nodeMemory}`;

if (options.list) {
  console.log(
    `${command}${env.NODE_OPTIONS ? `  (NODE_OPTIONS=${env.NODE_OPTIONS})` : ""}`,
  );
  console.log(
    `would run (${toRun.length}): ${toRun.map((w) => w.name).join(", ") || "none"}`,
  );
  console.log(
    `skipped, no "${options.script}" script (${skipped.length}): ${skipped.map((w) => w.name).join(", ") || "none"}`,
  );
  process.exit(0);
}

const ran = [];
const failed = [];
for (const { name, dir } of toRun) {
  console.log(`\n▶ ${name}: ${command}`);
  const result = spawnSync(
    "yarn",
    ["workspace", name, options.script, ...options.passThrough],
    {
      cwd: root,
      env: options.dirEnv ? { ...env, [options.dirEnv]: dir } : env,
      stdio: "inherit",
    },
  );
  ran.push(name);
  if (result.status === 0) continue;
  failed.push(name);
  if (result.signal === "SIGINT" || result.signal === "SIGTERM") {
    console.error(`\n${name} was stopped (${result.signal}).`);
    break;
  }
  if (!options.keepGoing) break;
}

const notReached = toRun.slice(ran.length).map((w) => w.name);
console.log(
  `\n${options.script}: ran ${ran.length - failed.length} of ${toRun.length} cleanly`,
);
if (failed.length) console.log(`failed: ${failed.join(", ")}`);
if (notReached.length)
  console.log(`not run after the failure: ${notReached.join(", ")}`);
console.log(
  `skipped, no "${options.script}" script: ${skipped.map((w) => w.name).join(", ") || "none"}`,
);

if (failed.length || toRun.length === 0) process.exit(1);
