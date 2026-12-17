#!/usr/bin/env bash
# The Escapement factory's verify check (#1456): every package's jest unit
# suite, then NOUS's pytest, each writing JUnit into $FACTORY_RESULTS_DIR with
# test paths from the repo root, so a contract can name
# `packages/archivist/src/…spec.ts::test name` or
# `packages_py/nous/tests/…py::test_name`. Runs both and fails if either
# failed. Archivist's E2E specs and content checks are not here: a contract
# names the ones it needs as command evidence.
set -u
: "${FACTORY_RESULTS_DIR:?set FACTORY_RESULTS_DIR to the folder for the JUnit results}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
mkdir -p "$FACTORY_RESULTS_DIR"

# jest: one file per package; run-workspaces sets each package's folder as
# the path prefix, since jest-junit writes paths relative to the package.
JEST_JUNIT_OUTPUT_DIR="$FACTORY_RESULTS_DIR" \
JEST_JUNIT_UNIQUE_OUTPUT_NAME=true \
JEST_JUNIT_ADD_FILE_ATTRIBUTE=true \
JEST_JUNIT_REPORT_TEST_SUITE_ERRORS=true \
  node scripts/run-workspaces.js test --node-memory 512 --keep-going \
    --dir-env JEST_JUNIT_FILE_PATH_PREFIX \
    -- --runInBand --reporters=default --reporters=jest-junit
jest=$?

# NOUS: its own venv, else the main checkout's (a worktree has none).
python="$root/packages_py/nous/venv/bin/python"
if [ ! -x "$python" ]; then
  main="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"
  python="$main/packages_py/nous/venv/bin/python"
fi
if [ -x "$python" ]; then
  # From the repo root, so the JUnit file paths are repo-relative (xunit1
  # writes them); no cache folder in the tree.
  "$python" -m pytest -q -p no:cacheprovider --rootdir=. \
    -o junit_family=xunit1 --junitxml="$FACTORY_RESULTS_DIR/nous.xml" \
    packages_py/nous/tests
  nous=$?
else
  echo "verify: no NOUS venv at packages_py/nous/venv (here or in the main checkout)" >&2
  nous=1
fi

[ "$jest" -eq 0 ] && [ "$nous" -eq 0 ]
