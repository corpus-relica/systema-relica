#!/bin/bash
# Checks that Viewfinder's built JavaScript carries none of the build's
# environment: no environment object, and no value of a variable whose name
# looks secret. build-release.sh runs it after every Viewfinder build.
#
#   scripts/ci/check-viewfinder-bundle.sh [dist-dir]   check a built bundle
#   scripts/ci/check-viewfinder-bundle.sh --sentinel   build with planted
#     secrets and the CI's settings, then check that bundle
#
# Exit 0 and "viewfinder bundle clean" when nothing leaked, 1 otherwise.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

ALLOWED_SETTINGS=(VITE_PORTAL_API_URL VITE_RELICA_API_URL RELEASE_ORIGIN RELEASE_DOMAIN RELEASE_SHA)
SECRET_NAME='^(DEPLOY_.*|.*SECRET.*|.*TOKEN.*|.*KEY.*|.*PASSWORD.*|.*PASS.*)$'
ENV_OBJECT_KEY='"(HOME|PATH|PWD|USER|SHELL|INIT_CWD|DEPLOY_HOST|DEPLOY_USER|DEBUG_SECRET|VITE_DEBUG_SECRET|GITHUB_[A-Z_]+|RUNNER_[A-Z_]+|npm_config_[a-z_]+)"[[:space:]]*:'
MIN_VALUE_LENGTH=8

allowed_value() {
  local value="$1" name
  for name in "${ALLOWED_SETTINGS[@]}"; do
    local setting="${!name:-}"
    if [ -n "$setting" ] && [[ "$setting" == *"$value"* ]]; then
      return 0
    fi
  done
  return 1
}

check_bundle() {
  local dist="$1" problems=0
  if [ ! -d "$dist" ] || [ -z "$(find "$dist" -name '*.js' -print -quit)" ]; then
    echo "no built JavaScript in $dist" >&2
    return 1
  fi

  local keys
  keys="$(grep -rhoE --include='*.js' -- "$ENV_OBJECT_KEY" "$dist" | sort -u || true)"
  if [ -n "$keys" ]; then
    echo "the bundle holds an environment object; keys found:"
    printf '%s\n' "$keys" | sed 's/^/  /' | cut -c1-80
    problems=1
  fi

  local name value
  while IFS= read -r name; do
    value="${!name:-}"
    if [ "${#value}" -lt "$MIN_VALUE_LENGTH" ] || allowed_value "$value"; then
      continue
    fi
    if grep -rqF --include='*.js' -- "$value" "$dist"; then
      echo "the bundle holds the value of $name"
      problems=1
    fi
  done < <(compgen -e | grep -E "$SECRET_NAME" || true)

  local reads
  reads="$(grep -rhoE --include='*.js' -- 'process\.env\.[A-Za-z_][A-Za-z0-9_]*' "$dist" | sort | uniq -c || true)"
  if [ -n "$reads" ]; then
    echo "process.env reads left in the bundle (information; each must be guarded by typeof process):"
    printf '%s\n' "$reads" | sed 's/^ */  /'
  fi

  if [ "$problems" -ne 0 ]; then
    echo "viewfinder bundle leaks build environment"
    return 1
  fi
  echo "viewfinder bundle clean"
}

build_missing_libraries() {
  local package
  for package in types constants websocket-contracts websocket-clients 3d-graph-ui fact-search-ui binary-fact-ui; do
    if [ ! -d "$ROOT/packages/$package/dist" ]; then
      echo ">> Building @relica/$package (no dist yet)"
      (cd "$ROOT" && yarn workspace "@relica/$package" build)
    fi
  done
}

sentinel() {
  local origin="https://sentinel-origin.example" sha="f00d125"
  SENTINEL_OUT="$(mktemp -d)"
  trap 'rm -rf "$SENTINEL_OUT" "$SENTINEL_OUT.log"' EXIT
  local out="$SENTINEL_OUT" log="$SENTINEL_OUT.log"

  export NODE_OPTIONS="--max-old-space-size=2048"
  build_missing_libraries

  export GITHUB_SERVER_URL="https://github.com"
  export RELEASE_ORIGIN="$origin" RELEASE_DOMAIN="${origin#https://}" RELEASE_SHA="$sha"
  export VITE_PORTAL_API_URL="$origin" VITE_RELICA_API_URL="$origin"
  export DEPLOY_HOST="sentinel-deploy-host-1" DEPLOY_USER="sentinel-deploy-user-1"
  export DEBUG_SECRET="sentinel-debug-1" VITE_DEBUG_SECRET="sentinel-debug-2"
  export VITE_SENTINEL_X="sentinel-vite-1"

  echo ">> Building Viewfinder with planted secrets"
  if ! (cd "$ROOT" && yarn workspace @relica/viewfinder build --outDir "$out" --emptyOutDir) >"$log" 2>&1; then
    tail -40 "$log"
    echo "the Viewfinder build failed"
    return 1
  fi

  local missing=0
  if ! grep -rqF --include='*.js' -- "$origin" "$out"; then
    echo "the bundle lacks the Portal URL (VITE_PORTAL_API_URL)"
    missing=1
  fi
  if ! grep -rqF --include='*.js' -- "$sha" "$out"; then
    echo "the bundle lacks the release SHA (RELEASE_SHA)"
    missing=1
  fi
  local sentinel_name
  for sentinel_name in DEPLOY_HOST DEPLOY_USER DEBUG_SECRET VITE_DEBUG_SECRET VITE_SENTINEL_X; do
    if grep -rqF --include='*.js' -- "${!sentinel_name}" "$out"; then
      echo "the bundle holds the planted value of $sentinel_name"
      missing=1
    fi
  done

  check_bundle "$out" || missing=1
  return "$missing"
}

if [ "${1:-}" = "--sentinel" ]; then
  sentinel
else
  check_bundle "${1:-$ROOT/packages/viewfinder/dist}"
fi
