#!/usr/bin/env bash
# The Escapement factory's static check (#1456): type-check every package,
# lint every package without --fix (errors fail, warnings don't) and check
# formatting. Runs all three and fails if any failed; writes nothing.
set -u
cd "$(dirname "$0")/../.."

status=0
yarn -s type-check || status=1
yarn -s lint:check || status=1
yarn -s format:check || status=1
exit "$status"
