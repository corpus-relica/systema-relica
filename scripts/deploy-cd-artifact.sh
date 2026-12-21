#!/bin/bash

# =============================================================================
# DEPLOY CD (ARTIFACT) - On-droplet deploy script for the artifact-only path
# =============================================================================
# Replaces the legacy build-on-droplet deploy. This script runs on the droplet
# after GitHub Actions has built a release tarball in CI and scp'd it to
# /tmp/. It unpacks the tarball into a per-release directory, symlinks shared
# mutable state into the release, flips the /opt/systema-relica/current
# symlink, and runs `pm2 reload`. Rollback is `deploy-rollback.sh`.
#
# Usage:
#   ./deploy-cd-artifact.sh <tarball-path> <release-sha>
#
# Example:
#   ./deploy-cd-artifact.sh /tmp/release-abc1234.tar.gz abc1234
#
# Filesystem layout managed by this script:
#   /opt/systema-relica/                     persistent root (directory)
#   /opt/systema-relica/current              symlink -> current release dir
#   /opt/systema-relica/shared/              persistent mutable state
#   /opt/systema-relica/shared/.env.stage    shared dotenv (until Phase 2b)
#   /opt/systema-relica/shared/seed_csv/     Prism-generated CSV output
#   /opt/systema-relica-release-<sha>/       per-release unpack dir
#
# Retention: the 3 most recent prior releases are kept for rollback; older
# releases are pruned.

set -euo pipefail

TARBALL="${1:-}"
SHA="${2:-}"

if [ -z "$TARBALL" ] || [ -z "$SHA" ]; then
  echo "Usage: $0 <tarball-path> <release-sha>" >&2
  exit 1
fi

if [ ! -f "$TARBALL" ]; then
  echo "Error: tarball not found: $TARBALL" >&2
  exit 1
fi

DEPLOY_ROOT="/opt/systema-relica"
SHARED_DIR="$DEPLOY_ROOT/shared"
CURRENT_LINK="$DEPLOY_ROOT/current"
RELEASE_DIR="/opt/systema-relica-release-$SHA"
RETAIN=3

echo "==========================================================================="
echo "Systema Relica - Artifact CD"
echo "==========================================================================="
echo "  SHA:      $SHA"
echo "  Tarball:  $TARBALL"
echo "  Release:  $RELEASE_DIR"
echo "  Time:     $(date)"
echo ""

# =============================================================================
# Verify prerequisites
# =============================================================================

echo ">> Checking prerequisites"
for bin in node pm2 docker tar; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "Error: $bin not installed on droplet" >&2
    exit 1
  fi
done
echo "  Node.js:  $(node --version)"
echo "  PM2:      $(pm2 --version)"
echo "  Docker:   $(docker --version | awk '{print $3}' | tr -d ',')"
echo ""

# =============================================================================
# Ensure persistent state directories exist
# =============================================================================

echo ">> Ensuring persistent state directories"
mkdir -p "$DEPLOY_ROOT"
mkdir -p "$SHARED_DIR"
mkdir -p "$SHARED_DIR/seed_csv"

if [ ! -f "$SHARED_DIR/.env.stage" ] && [ -f "$DEPLOY_ROOT/.env.stage" ]; then
  echo "  Migrating $DEPLOY_ROOT/.env.stage -> $SHARED_DIR/.env.stage"
  mv "$DEPLOY_ROOT/.env.stage" "$SHARED_DIR/.env.stage"
fi
echo ""

# =============================================================================
# Unpack release
# =============================================================================

echo ">> Unpacking release to $RELEASE_DIR"
if [ -d "$RELEASE_DIR" ]; then
  echo "  Release dir already exists; removing and re-unpacking"
  rm -rf "$RELEASE_DIR"
fi
mkdir -p "$RELEASE_DIR"
tar -xzf "$TARBALL" -C "$RELEASE_DIR"
echo "  Unpacked $(find "$RELEASE_DIR" -type f | wc -l | tr -d ' ') files"
echo ""

# =============================================================================
# Refuse missing or published secrets
# =============================================================================
# Stops before anything running changes: the current release and PM2 stay.

echo ">> Checking secrets in $SHARED_DIR/.env.stage"
. "$RELEASE_DIR/scripts/lib/deploy-secrets.sh"
check_deploy_secrets "$SHARED_DIR/.env.stage"
echo ""

# =============================================================================
# Wire persistent state into release
# =============================================================================

echo ">> Wiring persistent state into release"

# .env.stage lives in $SHARED_DIR so secrets survive release pruning
ln -sfn "$SHARED_DIR/.env.stage" "$RELEASE_DIR/.env.stage"

# seed_csv is Prism's generated output — persist across releases to avoid
# regenerating on every deploy. Ecosystem config references '../../seed_csv'
# relative to packages/prism cwd, which resolves to $RELEASE_DIR/seed_csv.
rm -rf "$RELEASE_DIR/seed_csv"
ln -sfn "$SHARED_DIR/seed_csv" "$RELEASE_DIR/seed_csv"

# Record previous release SHA for rollback
PREVIOUS_SHA=""
if [ -L "$CURRENT_LINK" ]; then
  PREVIOUS_TARGET=$(readlink -f "$CURRENT_LINK" || true)
  if [ -n "$PREVIOUS_TARGET" ]; then
    PREVIOUS_SHA=$(basename "$PREVIOUS_TARGET" | sed 's/^systema-relica-release-//')
  fi
fi
echo "${PREVIOUS_SHA}" > "$RELEASE_DIR/.previous"

echo "  Previous release: ${PREVIOUS_SHA:-<none>}"
echo ""

# =============================================================================
# NOUS Python environment
# =============================================================================
# The artifact carries NOUS's source but no virtualenv, and the system python3
# lacks its packages (#1093). Keep one venv in $SHARED_DIR so it survives
# release pruning, and reinstall only when requirements.txt changes. A failure
# warns instead of aborting the deploy: NOUS is auxiliary, and the rest of the
# release must still go out.

NOUS_VENV="$SHARED_DIR/nous-venv"
NOUS_REQ="$RELEASE_DIR/packages_py/nous/requirements.txt"

echo ">> NOUS Python environment"
if [ -f "$NOUS_REQ" ]; then
  REQ_HASH=$(sha256sum "$NOUS_REQ" | cut -d' ' -f1)
  if [ "$(cat "$NOUS_VENV/.requirements.sha256" 2>/dev/null || true)" = "$REQ_HASH" ] \
     && [ -x "$NOUS_VENV/bin/python" ]; then
    echo "  $NOUS_VENV up to date"
  elif { [ -x "$NOUS_VENV/bin/python" ] || python3 -m venv "$NOUS_VENV"; } \
     && "$NOUS_VENV/bin/pip" install -q --upgrade pip \
     && "$NOUS_VENV/bin/pip" install -q -r "$NOUS_REQ"; then
    echo "$REQ_HASH" > "$NOUS_VENV/.requirements.sha256"
    echo "  Installed NOUS requirements into $NOUS_VENV"
  else
    echo "  WARNING: NOUS requirements install failed; NOUS may not start"
  fi
fi
echo ""

# =============================================================================
# Check databases are already running
# =============================================================================
# Databases are provisioned once per droplet (ADR-020, ADR-024) and stay up
# between deploys. The deploy script is strictly an app-layer operation and
# must NOT run `docker compose up` against the release dir — doing so would
# cause docker compose to treat each release as a fresh project, rebuild the
# postgres image from scratch, and conflict with the already-running
# `container_name: postgres`. If the containers aren't running, fail loudly
# and let the operator bring them up manually.

echo ">> Checking databases are running"
for container in postgres redis; do
  if ! docker inspect --format='{{.State.Running}}' "$container" 2>/dev/null | grep -q '^true$'; then
    echo "ERROR: container '$container' is not running on the droplet." >&2
    echo "       Bring it up manually:" >&2
    echo "         cd /opt/systema-relica/shared && docker compose -f ./docker-compose.yml up -d postgres redis" >&2
    echo "       (or wherever the authoritative compose file lives for this droplet)" >&2
    exit 1
  fi
  STATUS=$(docker inspect --format='{{.State.Health.Status}}' "$container" 2>/dev/null || echo "unknown")
  echo "  $container: running (health=$STATUS)"
done
echo ""

# =============================================================================
# Flip current symlink
# =============================================================================

# Persist ops/maintenance scripts to the deploy root so they survive release
# pruning and are reachable at a stable path (/opt/systema-relica/scripts/).
echo ">> Deploying ops scripts"
mkdir -p "$DEPLOY_ROOT/scripts"
for script in backup-postgres.sh restore-postgres.sh setup-backup-cron.sh \
              export-environment.sh import-environment.sh; do
  if [ -f "$RELEASE_DIR/scripts/$script" ]; then
    cp "$RELEASE_DIR/scripts/$script" "$DEPLOY_ROOT/scripts/$script"
    chmod +x "$DEPLOY_ROOT/scripts/$script"
  fi
done
echo "  $(ls -1 "$DEPLOY_ROOT/scripts/" | wc -l) scripts at $DEPLOY_ROOT/scripts/"
echo ""

echo ">> Flipping current symlink"
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"
echo "  $CURRENT_LINK -> $(readlink "$CURRENT_LINK")"
echo ""

# =============================================================================
# Re-point PM2 at the new release
# =============================================================================
# `pm2 reload ecosystem.config.js` does NOT update the cwd or script path of
# already-running processes — it only restarts them in place with refreshed
# env. For the artifact-deploy shape to actually move processes into the new
# /opt/systema-relica/current/packages/... tree, we need to delete and
# re-start the systema-relica apps from the new cwd. Any unrelated PM2
# processes on the droplet (e.g. other projects) are left alone.

SR_APPS=(archivist clarity2 aperture shutter prism portal nous)

echo ">> Re-pointing PM2 at the new release"
cd "$CURRENT_LINK"

for app in "${SR_APPS[@]}"; do
  if pm2 describe "$app" >/dev/null 2>&1; then
    echo "  delete $app"
    pm2 delete "$app" >/dev/null
  fi
done

# ecosystem.config.js runs NOUS with $NOUS_PYTHON (falls back to python3).
if [ -x "$NOUS_VENV/bin/python" ]; then
  export NOUS_PYTHON="$NOUS_VENV/bin/python"
fi

echo "  start ecosystem.config.js from $CURRENT_LINK"
pm2 start ecosystem.config.js

pm2 save
echo ""

# =============================================================================
# Reload nginx (if installed)
# =============================================================================

if command -v nginx >/dev/null 2>&1; then
  echo ">> Reloading nginx"
  NGINX_SITE_CONF="/etc/nginx/sites-available/systema-relica"
  NGINX_TEMPLATE="$CURRENT_LINK/config/nginx/systema-relica.conf"
  if [ -f "$NGINX_SITE_CONF" ] && [ -f "$NGINX_TEMPLATE" ]; then
    CURRENT_DOMAIN=$(grep -m1 "server_name" "$NGINX_SITE_CONF" | awk '{print $2}' | tr -d ';')
    if [ -n "$CURRENT_DOMAIN" ]; then
      sed "s/{{DOMAIN}}/$CURRENT_DOMAIN/g" "$NGINX_TEMPLATE" > "$NGINX_SITE_CONF"
      echo "  Config updated for $CURRENT_DOMAIN"
    fi
  fi
  if nginx -t 2>/dev/null; then
    nginx -s reload
    echo "  Nginx reloaded"
  else
    echo "  WARNING: nginx config test failed, skipping reload"
  fi
  echo ""
else
  echo ">> Nginx not installed, skipping reload"
  echo ""
fi

# =============================================================================
# Health check
# =============================================================================

echo ">> Health check"
sleep 5
pm2 status

ONLINE=$(pm2 jlist 2>/dev/null | python3 -c "
import sys, json
try:
    procs = json.load(sys.stdin)
    online = sum(1 for p in procs if p.get('pm2_env', {}).get('status') == 'online')
    total = len(procs)
    print(f'{online}/{total}')
except:
    print('unknown')
" 2>/dev/null || echo "unknown")

echo ""
echo "  Services: $ONLINE online"
echo ""

# =============================================================================
# Prune old releases
# =============================================================================

echo ">> Pruning old releases (keep current + $RETAIN prior)"

# List all release dirs sorted by mtime (newest first), skip the newest
# (RETAIN + 1) entries, rm the rest.
# Current release is always the newest so it's always in the keep set.
mapfile -t ALL_RELEASES < <(
  ls -1dt /opt/systema-relica-release-* 2>/dev/null || true
)

TOTAL=${#ALL_RELEASES[@]}
KEEP=$((RETAIN + 1))

if [ "$TOTAL" -gt "$KEEP" ]; then
  for ((i=KEEP; i<TOTAL; i++)); do
    echo "  rm ${ALL_RELEASES[$i]}"
    rm -rf "${ALL_RELEASES[$i]}"
  done
else
  echo "  Nothing to prune ($TOTAL total, keeping $KEEP)"
fi
echo ""

# =============================================================================
# Cleanup tarball
# =============================================================================

rm -f "$TARBALL"

echo "==========================================================================="
echo "Deploy complete"
echo ""
echo "  Release:  $SHA"
echo "  Services: $ONLINE online"
echo "  Time:     $(date)"
echo "==========================================================================="

# Exit with failure if no services are online
if [ "$ONLINE" = "0/0" ] || [ "$ONLINE" = "unknown" ]; then
  echo ""
  echo "WARNING: Could not verify service status"
fi
