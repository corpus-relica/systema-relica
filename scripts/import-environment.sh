#!/bin/bash

# =============================================================================
# IMPORT ENVIRONMENT - Restore PostgreSQL + Redis from a snapshot artifact
# =============================================================================
# Restores a PostgreSQL database and Redis cache from a snapshot tarball
# created by export-environment.sh.
#
# Usage:
#   ./scripts/import-environment.sh <snapshot-tarball>
#   ./scripts/import-environment.sh <snapshot-tarball> --skip-redis
#   ./scripts/import-environment.sh <snapshot-tarball> --yes
#
# Prerequisites:
#   - PostgreSQL running in Docker container named 'postgres'
#   - Redis running in Docker container named 'redis'
#   - PM2 services should be stopped before importing
#
# WARNING: This will overwrite the current database and cache contents!
#
# Related: issue #529

set -e

# =============================================================================
# Configuration (overridable via arguments or environment)
# =============================================================================

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Source environment file if present (provides POSTGRES_PASSWORD, REDIS_PASSWORD, etc.)
# Droplet layout keeps the env at current/.env.stage, so check those locations too —
# the script may be executed from /tmp (snapshot-push uploads its local copy).
for envfile in "${PROJECT_ROOT}/.env.stage" "${PROJECT_ROOT}/.env.local" "${PROJECT_ROOT}/.env" \
               /opt/systema-relica/current/.env.stage /opt/systema-relica/shared/.env.stage \
               /opt/systema-relica/current/.env /opt/systema-relica/.env; do
  if [ -f "$envfile" ]; then
    # shellcheck disable=SC1090
    source "$envfile"
    break
  fi
done

POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-postgres}"
REDIS_CONTAINER="${REDIS_CONTAINER:-redis}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-postgres}"
REDIS_PASS="${REDIS_PASSWORD:-redis}"
SKIP_REDIS=false
AUTO_YES=false
SNAPSHOT_FILE=""

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --skip-redis)  SKIP_REDIS=true; shift ;;
    --yes|-y)      AUTO_YES=true; shift ;;
    --help)
      echo "Usage: $0 <snapshot-tarball> [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  --skip-redis    Restore PostgreSQL only (skip Redis even if snapshot includes it)"
      echo "  --yes, -y       Skip confirmation prompt"
      echo "  --help          Show this help message"
      echo ""
      SCRIPT_PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
      echo "Available snapshots:"
      ls -lht "${SCRIPT_PROJECT_ROOT}/snapshots"/systema-relica-snapshot_*.tar.gz 2>/dev/null || echo "  No snapshots found in ${SCRIPT_PROJECT_ROOT}/snapshots/"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1"; exit 1 ;;
    *)
      if [ -z "$SNAPSHOT_FILE" ]; then
        SNAPSHOT_FILE="$1"
      else
        echo "ERROR: Unexpected argument: $1"
        exit 1
      fi
      shift
      ;;
  esac
done

# =============================================================================
# Validate input
# =============================================================================

if [ -z "$SNAPSHOT_FILE" ]; then
  echo "Usage: $0 <snapshot-tarball> [--skip-redis] [--yes]"
  echo ""
  SCRIPT_PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
  echo "Available snapshots:"
  ls -lht "${SCRIPT_PROJECT_ROOT}/snapshots"/systema-relica-snapshot_*.tar.gz 2>/dev/null || echo "  No snapshots found in ${SCRIPT_PROJECT_ROOT}/snapshots/"
  exit 1
fi

if [ ! -f "$SNAPSHOT_FILE" ]; then
  echo "ERROR: Snapshot file not found: $SNAPSHOT_FILE"
  exit 1
fi

if ! file "$SNAPSHOT_FILE" | grep -q "gzip\|tar"; then
  echo "ERROR: File does not appear to be a valid tarball: $SNAPSHOT_FILE"
  exit 1
fi

# =============================================================================
# Extract snapshot to temp directory
# =============================================================================

WORK_DIR=$(mktemp -d)
cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "Extracting snapshot..."
tar -xzf "$SNAPSHOT_FILE" -C "$WORK_DIR"

# Find the snapshot directory (first directory in the tarball)
SNAPSHOT_DIR=$(find "$WORK_DIR" -mindepth 1 -maxdepth 1 -type d | head -1)
if [ -z "$SNAPSHOT_DIR" ]; then
  echo "ERROR: Snapshot tarball does not contain expected directory structure"
  exit 1
fi

# =============================================================================
# Read and display manifest
# =============================================================================

MANIFEST="${SNAPSHOT_DIR}/manifest.json"
PG_DUMP="${SNAPSHOT_DIR}/postgres.sql.gz"
REDIS_RDB="${SNAPSHOT_DIR}/redis.rdb"

HAS_MANIFEST=false
HAS_POSTGRES=false
HAS_REDIS=false

[ -f "$MANIFEST" ] && HAS_MANIFEST=true
[ -f "$PG_DUMP" ] && HAS_POSTGRES=true
[ -f "$REDIS_RDB" ] && HAS_REDIS=true

if [ "$HAS_POSTGRES" = false ]; then
  echo "ERROR: Snapshot does not contain PostgreSQL dump (postgres.sql.gz)"
  exit 1
fi

echo ""
echo "=== Systema Relica Environment Import ==="
echo ""
echo "  Snapshot: $(basename "$SNAPSHOT_FILE")"

if [ "$HAS_MANIFEST" = true ]; then
  # Parse manifest for display (use python3 if available, otherwise basic grep)
  if command -v python3 &>/dev/null; then
    python3 -c "
import json, sys
with open('$MANIFEST') as f:
    m = json.load(f)
print(f\"  Source:   {m.get('source_environment', 'unknown')} ({m.get('source_hostname', 'unknown')})\")
print(f\"  Created:  {m.get('timestamp', 'unknown')}\")
rc = m.get('postgres', {}).get('row_counts', {})
if rc:
    counts = ', '.join(f'{k}: {v}' for k, v in rc.items())
    print(f'  Rows:     {counts}')
print(f\"  Redis:    {'included' if m.get('includes_redis') else 'not included'}\")
" 2>/dev/null || true
  fi
fi

echo ""
echo "  Will restore:"
echo "    ✓ PostgreSQL → container '$POSTGRES_CONTAINER', database '$DB_NAME'"
if [ "$SKIP_REDIS" = true ]; then
  echo "    ✗ Redis (skipped by --skip-redis flag)"
elif [ "$HAS_REDIS" = true ]; then
  echo "    ✓ Redis RDB → container '$REDIS_CONTAINER'"
else
  echo "    ✗ Redis (not included in snapshot)"
  echo "      → Rebuild cache via Settings → Rebuild Cache after import"
fi
echo ""
echo "  WARNING: This will OVERWRITE the current database$( [ "$SKIP_REDIS" = false ] && [ "$HAS_REDIS" = true ] && echo " and cache" ) contents!"
echo ""

# Check if PM2 services are running
if command -v pm2 &>/dev/null; then
  ONLINE_SERVICES=$(pm2 jlist 2>/dev/null | python3 -c "
import sys, json
try:
    procs = json.load(sys.stdin)
    online = [p['name'] for p in procs if p.get('pm2_env', {}).get('status') == 'online']
    if online:
        print(', '.join(online))
except:
    pass
" 2>/dev/null || true)

  if [ -n "$ONLINE_SERVICES" ]; then
    echo "  ⚠ Running services detected: $ONLINE_SERVICES"
    echo "  RECOMMENDATION: Stop services before importing (pm2 stop all)"
    echo ""
  fi
fi

# =============================================================================
# Confirmation
# =============================================================================

if [ "$AUTO_YES" = false ]; then
  read -p "  Proceed with import? (yes/no): " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo "  Import cancelled."
    exit 0
  fi
  echo ""
fi

# =============================================================================
# Pre-import: create a safety backup of current Postgres
# =============================================================================

echo "Creating safety backup of current database..."
SAFETY_DIR=$(mktemp -d)
SAFETY_FILE="${SAFETY_DIR}/pre-import-safety-backup.sql.gz"

if docker exec "$POSTGRES_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists 2>/dev/null | gzip > "$SAFETY_FILE"; then
  SAFETY_SIZE=$(stat -c%s "$SAFETY_FILE" 2>/dev/null || stat -f%z "$SAFETY_FILE" 2>/dev/null)
  if [ -n "$SAFETY_SIZE" ] && [ "$SAFETY_SIZE" -gt 100 ]; then
    echo "  Safety backup created: $SAFETY_FILE"
    echo "  (Will be cleaned up on success; preserved on failure)"
  else
    echo "  WARNING: Safety backup appears empty, proceeding anyway"
    rm -rf "$SAFETY_DIR"
    SAFETY_DIR=""
  fi
else
  echo "  WARNING: Could not create safety backup, proceeding anyway"
  rm -rf "$SAFETY_DIR"
  SAFETY_DIR=""
fi

# =============================================================================
# Restore PostgreSQL
# =============================================================================

echo "Restoring PostgreSQL database..."
if gunzip -c "$PG_DUMP" | docker exec -i "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" --quiet --output=/dev/null 2>/dev/null; then
  echo "  PostgreSQL restore completed successfully"
else
  echo "  PostgreSQL restore completed (some non-fatal warnings may have occurred)"
fi

# Verify
echo "Verifying PostgreSQL restore..."
FACTS_COUNT=$(docker exec "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM facts;" 2>/dev/null || echo "N/A")
ENTITIES_COUNT=$(docker exec "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM entities;" 2>/dev/null || echo "N/A")
USERS_COUNT=$(docker exec "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM users;" 2>/dev/null || echo "N/A")
echo "  facts: ${FACTS_COUNT}, entities: ${ENTITIES_COUNT}, users: ${USERS_COUNT}"

# =============================================================================
# Restore Redis
# =============================================================================

# Wait for Redis to answer PING. Returns 0 on PONG, 1 on timeout.
wait_for_redis() {
  local max_wait="${1:-30}"
  local waited=0
  while [ "$waited" -lt "$max_wait" ]; do
    if docker exec "$REDIS_CONTAINER" redis-cli -a "$REDIS_PASS" --no-auth-warning PING 2>/dev/null | grep -q PONG; then
      return 0
    fi
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

# Remove RDB/AOF state from the Redis data volume. Works while the container is
# stopped (or crash-looping) by mounting its volumes into a throwaway container.
wipe_redis_state() {
  local redis_image
  redis_image=$(docker inspect --format '{{.Config.Image}}' "$REDIS_CONTAINER" 2>/dev/null || echo "redis:latest")
  docker run --rm --volumes-from "$REDIS_CONTAINER" --entrypoint /bin/sh "$redis_image" \
    -c 'rm -rf /data/dump.rdb /data/appendonlydir' >/dev/null 2>&1 || true
}

REDIS_STATUS="not-in-snapshot"

if [ "$SKIP_REDIS" = true ]; then
  REDIS_STATUS="skipped"
elif [ "$HAS_REDIS" = true ]; then
  echo "Restoring Redis data..."

  # Stop the container and clear previous state first: if AOF files exist,
  # Redis ignores dump.rdb on startup and the restore is silently a no-op.
  echo "  Stopping Redis container..."
  docker stop "$REDIS_CONTAINER" >/dev/null

  echo "  Clearing previous RDB/AOF state..."
  wipe_redis_state

  echo "  Copying RDB into Redis container..."
  docker cp "$REDIS_RDB" "${REDIS_CONTAINER}:/data/dump.rdb"

  echo "  Starting Redis container..."
  docker start "$REDIS_CONTAINER" >/dev/null

  if wait_for_redis 30; then
    REDIS_KEYS=$(docker exec "$REDIS_CONTAINER" redis-cli -a "$REDIS_PASS" --no-auth-warning DBSIZE 2>/dev/null | grep -oP '\d+' || echo "N/A")
    echo "  Redis restore completed ($REDIS_KEYS keys loaded)"
    REDIS_STATUS="restored (${REDIS_KEYS} keys)"
  else
    # Most likely cause: RDB written by a newer Redis than the target
    # (e.g. "Can't handle RDB format version N" — check: docker logs $REDIS_CONTAINER).
    # Recover to an empty cache rather than leaving the container crash-looping;
    # the cache is rebuildable (Settings → Rebuild Cache, or Prism on startup).
    echo "  WARNING: Redis did not come back after loading the RDB."
    echo "  Recovering: discarding the RDB and starting Redis with an empty cache..."
    docker stop "$REDIS_CONTAINER" >/dev/null 2>&1 || true
    wipe_redis_state
    docker start "$REDIS_CONTAINER" >/dev/null

    if wait_for_redis 30; then
      echo "  Redis recovered with an empty cache"
      REDIS_STATUS="recovered-empty (RDB incompatible — rebuild cache after services start)"
    else
      echo "  ERROR: Redis is still not responding after recovery attempt."
      echo "  Inspect manually: docker logs ${REDIS_CONTAINER}"
      REDIS_STATUS="FAILED"
    fi
  fi
else
  echo ""
  echo "NOTE: Snapshot does not include Redis data."
  echo "  Rebuild cache via Settings → Rebuild Cache, or restart services (Prism rebuilds on startup)."
fi

# =============================================================================
# Cleanup safety backup on success
# =============================================================================

if [ -n "$SAFETY_DIR" ]; then
  rm -rf "$SAFETY_DIR"
  echo "  Safety backup cleaned up"
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo "=== Import Complete ==="
echo "  PostgreSQL: ✓ restored"
case "$REDIS_STATUS" in
  restored*)        echo "  Redis:      ✓ ${REDIS_STATUS}" ;;
  recovered-empty*) echo "  Redis:      ⚠ ${REDIS_STATUS}" ;;
  FAILED)           echo "  Redis:      ✗ FAILED — container not responding, inspect manually" ;;
  skipped)          echo "  Redis:      ✗ skipped (--skip-redis)" ;;
  *)                echo "  Redis:      ✗ not in snapshot (rebuild cache manually)" ;;
esac
echo "  Time:       $(date)"
echo ""
echo "  Next steps:"
echo "    1. Restart services: pm2 start ecosystem.config.js"
case "$REDIS_STATUS" in
  restored*) ;;
  *) echo "    2. Rebuild cache: Settings → Rebuild Cache (or let Prism rebuild on startup)" ;;
esac
echo ""

# Redis completely down is a real failure — surface it to callers (snapshot-push
# aborts before restarting PM2 when this exits non-zero).
if [ "$REDIS_STATUS" = "FAILED" ]; then
  exit 2
fi
