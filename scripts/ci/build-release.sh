#!/bin/bash

# =============================================================================
# BUILD RELEASE - Produce an artifact-only release tarball in CI
# =============================================================================
# Called by the GitHub Actions deploy workflows (prod + stage). Runs yarn
# install + the full workspace build chain, stages a release/ tree containing
# only runtime files, prunes devDependencies, asserts that forbidden files and
# dev toolchain binaries are absent, then packs the tree into a tarball.
#
# The tarball is what ships to the droplet. deploy-cd-artifact.sh on the
# droplet unpacks it, flips the /opt/systema-relica/current symlink, and
# reloads PM2.
#
# Required env vars:
#   RELEASE_SHA     - git sha for this release (used in tarball filename)
#   RELEASE_DOMAIN  - public domain baked into the viewfinder build
#                     (e.g. "systema-relica.example.com"); not needed when
#                     RELEASE_ORIGIN is set
#
# Optional env vars:
#   RELEASE_ORIGIN  - full origin baked into the viewfinder build instead of
#                     "https://$RELEASE_DOMAIN" (e.g. "http://localhost:8204"
#                     for the local appliance, docker/appliance/, #1409)
#   RELEASE_DIR     - directory to stage the release tree (default: "release")
#   TARBALL         - output tarball path (default: "release-<sha>.tar.gz")
#
# Usage:
#   RELEASE_SHA=$(git rev-parse --short HEAD) \
#   RELEASE_DOMAIN=systema-relica.example.com \
#     ./scripts/ci/build-release.sh

set -euo pipefail

: "${RELEASE_SHA:?RELEASE_SHA is required}"
if [ -z "${RELEASE_ORIGIN:-}" ]; then
  : "${RELEASE_DOMAIN:?RELEASE_DOMAIN or RELEASE_ORIGIN is required}"
  RELEASE_ORIGIN="https://$RELEASE_DOMAIN"
fi

RELEASE_DIR="${RELEASE_DIR:-release}"
TARBALL="${TARBALL:-release-${RELEASE_SHA}.tar.gz}"

echo "==========================================================================="
echo "Build Release Artifact"
echo "==========================================================================="
echo "  SHA:      $RELEASE_SHA"
echo "  Origin:   $RELEASE_ORIGIN"
echo "  Release:  $RELEASE_DIR"
echo "  Tarball:  $TARBALL"
echo ""

# =============================================================================
# Full install for build (includes devDependencies)
# =============================================================================

echo ">> Installing dependencies (with devDeps for build)"
yarn install --frozen-lockfile
echo ""

# =============================================================================
# Build chain (order matters)
# =============================================================================

echo ">> Building shared libraries"
yarn workspace @relica/types build
yarn workspace @relica/constants build
yarn workspace @relica/websocket-contracts build
yarn workspace @relica/websocket-clients build
echo ""

echo ">> Building UI libraries (consumed by viewfinder at build time)"
yarn workspace @relica/3d-graph-ui build
yarn workspace @relica/fact-search-ui build
yarn workspace @relica/binary-fact-ui build
echo ""

echo ">> Building backend services"
yarn workspace @relica/archivist build
yarn workspace @relica/clarity2 build
yarn workspace @relica/aperture build
yarn workspace @relica/shutter build
yarn workspace @relica/prism build
yarn workspace @relica/portal build
echo ""

echo ">> Building viewfinder (origin: $RELEASE_ORIGIN)"
export VITE_PORTAL_API_URL="$RELEASE_ORIGIN"
export VITE_RELICA_API_URL="$RELEASE_ORIGIN"
yarn workspace @relica/viewfinder build
./scripts/ci/check-viewfinder-bundle.sh
echo ""

# =============================================================================
# Stage release tree
# =============================================================================

echo ">> Staging release tree at $RELEASE_DIR/"
rm -rf "$RELEASE_DIR"
mkdir -p "$RELEASE_DIR"

# Root files
cp package.json "$RELEASE_DIR/"
cp yarn.lock "$RELEASE_DIR/"
cp ecosystem.config.js "$RELEASE_DIR/"

# Nginx templates
cp -r config "$RELEASE_DIR/"

# Note: docker-compose.yml, docker/, and db/ are
# intentionally NOT shipped. Databases are provisioned once per droplet and
# the deploy script does not invoke `docker compose up`. Shipping the compose
# file per release would let docker compose create a fresh project per
# release (project name derived from release dir) and rebuild the postgres
# image from scratch — a ~10 minute apt-install fireworks show. If the
# authoritative compose file needs updating on a droplet, do it out of band.

# Runtime deploy/rollback scripts (copied so they live inside the release tree)
mkdir -p "$RELEASE_DIR/scripts"
cp scripts/deploy-cd-artifact.sh "$RELEASE_DIR/scripts/deploy-cd-artifact.sh"
cp scripts/deploy-rollback.sh "$RELEASE_DIR/scripts/deploy-rollback.sh"
mkdir -p "$RELEASE_DIR/scripts/lib"
cp scripts/lib/deploy-secrets.sh "$RELEASE_DIR/scripts/lib/deploy-secrets.sh"

# Ops/maintenance scripts (backup, restore, snapshot export/import)
cp scripts/backup-postgres.sh "$RELEASE_DIR/scripts/backup-postgres.sh"
cp scripts/restore-postgres.sh "$RELEASE_DIR/scripts/restore-postgres.sh"
cp scripts/setup-backup-cron.sh "$RELEASE_DIR/scripts/setup-backup-cron.sh"
cp scripts/export-environment.sh "$RELEASE_DIR/scripts/export-environment.sh"
cp scripts/import-environment.sh "$RELEASE_DIR/scripts/import-environment.sh"

# Python services (NOUS)
mkdir -p "$RELEASE_DIR/packages_py"
rsync -a \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  --exclude '.venv' \
  --exclude 'venv' \
  --exclude '*.md' \
  packages_py/nous "$RELEASE_DIR/packages_py/"

# Seed data: ship xls source; seed_csv is generated by Prism on first run
if [ -d seed_xls ]; then
  cp -r seed_xls "$RELEASE_DIR/"
fi

# TypeScript workspaces: ship package.json (always) + dist (if built)
# Shipping every workspace's package.json keeps `yarn install` happy in the
# pruned release tree, even for packages that are consumed only at build time.
TS_PACKAGES=(
  types
  constants
  websocket-contracts
  websocket-clients
  3d-graph-ui
  fact-search-ui
  binary-fact-ui
  archivist
  clarity2
  aperture
  shutter
  prism
  portal
  viewfinder
)

for pkg in "${TS_PACKAGES[@]}"; do
  src="packages/$pkg"
  dst="$RELEASE_DIR/packages/$pkg"
  if [ ! -d "$src" ]; then
    echo "  skip: $src (not present in workspace)"
    continue
  fi
  mkdir -p "$dst"
  if [ -f "$src/package.json" ]; then
    cp "$src/package.json" "$dst/package.json"
  fi
  if [ -d "$src/dist" ]; then
    cp -r "$src/dist" "$dst/dist"
  fi
done


# A few packages (prism, websocket-clients) compile __tests__ directories
# into dist because their tsconfigs don't exclude spec files. Strip those
# compiled test trees from the staged release — they're dead weight under
# ADR-024's "no tests on prod" goal and tripping the scrub assertion.
find "$RELEASE_DIR/packages" -type d -name '__tests__' -exec rm -rf {} + 2>/dev/null || true

echo "  Done"
echo ""

# =============================================================================
# Production install (prune devDeps)
# =============================================================================

echo ">> Pruning devDeps in release tree (NODE_ENV=production yarn install)"
(
  cd "$RELEASE_DIR"
  NODE_ENV=production yarn install --frozen-lockfile --production
)
echo ""

# =============================================================================
# Source-scrub assertions
# =============================================================================

echo ">> Source-scrub assertions"
# Per ADR-024 the scrub targets *our* sources and internal docs — files
# the project owns and doesn't want on the droplet. Third-party packages
# under node_modules/ are allowed to ship whatever they ship (many npm
# packages bundle .ts sources alongside dist; that's a normal npm fact
# and re-reading them from disk is no worse than reading them from
# registry or GitHub). All checks prune node_modules/ from the search.

fail=0

assert_absent() {
  local label="$1"
  shift
  local found
  # -path '*/node_modules' -prune  stops find from descending into any
  # node_modules/ directory anywhere in the tree.
  found=$(find "$RELEASE_DIR" -path '*/node_modules' -prune -o "$@" -print 2>/dev/null || true)
  if [ -n "$found" ]; then
    echo "  FAIL: $label"
    echo "$found" | head -20 | sed 's/^/    /'
    fail=1
    return
  fi
  echo "  OK:   $label"
}

# No TypeScript source files under our tree (allow .d.ts declarations).
ts_found=$(
  find "$RELEASE_DIR" -path '*/node_modules' -prune -o \
    -name "*.ts" ! -name "*.d.ts" -print 2>/dev/null || true
)
if [ -n "$ts_found" ]; then
  echo "  FAIL: no *.ts source files (outside node_modules)"
  echo "$ts_found" | head -20 | sed 's/^/    /'
  fail=1
else
  echo "  OK:   no *.ts source files outside node_modules (*.d.ts permitted)"
fi

assert_absent "no AODF.md files"                -name 'AODF.md'
assert_absent "no CLAUDE.md files"              -name 'CLAUDE.md'
assert_absent "no SCRATCHPAD_*.md files"        -name 'SCRATCHPAD_*.md'
assert_absent "no SESSION_LOG_*.md files"       -name 'SESSION_LOG_*.md'
assert_absent "no SERVICE_DEPENDENCY_DIAGRAMS"  -name 'SERVICE_DEPENDENCY_DIAGRAMS.md'
assert_absent "no SERVICE_DOCUMENTATION_INDEX"  -name 'SERVICE_DOCUMENTATION_INDEX.md'
assert_absent "no packages/*/src directories"   -type d -path '*/packages/*/src'
assert_absent "no packages/*/__tests__"         -type d -path '*/packages/*/__tests__'

echo ""

# =============================================================================
# Dev-binary absence assertions
# =============================================================================

echo ">> Dev-binary absence assertions"

check_bin_absent() {
  local bin="$1"
  local hits
  hits=$(find "$RELEASE_DIR" -path "*/.bin/$bin" 2>/dev/null || true)
  if [ -n "$hits" ]; then
    echo "  FAIL: $bin still present after prune"
    echo "$hits" | head -5 | sed 's/^/    /'
    fail=1
    return
  fi
  echo "  OK:   $bin absent"
}

check_bin_absent tsc
check_bin_absent vite
check_bin_absent jest
check_bin_absent eslint

echo ""

if [ "$fail" -ne 0 ]; then
  echo "==========================================================================="
  echo "BUILD FAILED: release tree contains forbidden files or dev binaries."
  echo "==========================================================================="
  exit 1
fi

# =============================================================================
# Tarball
# =============================================================================

echo ">> Creating tarball $TARBALL"
tar -czf "$TARBALL" -C "$RELEASE_DIR" .

SIZE=$(du -h "$TARBALL" | cut -f1)
FILE_COUNT=$(find "$RELEASE_DIR" -type f | wc -l | tr -d ' ')

echo ""
echo "==========================================================================="
echo "Build complete"
echo "  Tarball:  $TARBALL ($SIZE)"
echo "  Files:    $FILE_COUNT in release tree"
echo "==========================================================================="
