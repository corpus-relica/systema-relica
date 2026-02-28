#!/bin/bash

# =============================================================================
# EXPORT ENVIRONMENT - PostgreSQL + Redis snapshot for environment portability
# =============================================================================
# Creates a timestamped tarball containing PostgreSQL dump and Redis RDB,
# enabling portable environment snapshots between local dev, stage, and prod.
#
# Usage:
#   ./scripts/export-environment.sh                    # Export Postgres + Redis
#   ./scripts/export-environment.sh --skip-redis       # Export Postgres only
#   ./scripts/export-environment.sh --dir /mnt/exports # Custom output directory
#
# Prerequisites:
#   - PostgreSQL running in Docker container named 'postgres'
#   - Redis running in Docker container named 'redis'
#   - Docker installed and accessible
#
# Output:
#   {EXPORT_DIR}/systema-relica-snapshot_{YYYYMMDD_HHMMSS}.tar.gz
#
# Related: issue #529

set -e

# =============================================================================
# Configuration (overridable via arguments or environment)
# =============================================================================

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Source environment file if present (provides POSTGRES_PASSWORD, REDIS_PASSWORD, etc.)
for envfile in "${PROJECT_ROOT}/.env.stage" "${PROJECT_ROOT}/.env.local" "${PROJECT_ROOT}/.env"; do
  if [ -f "$envfile" ]; then
    # shellcheck disable=SC1090
    source "$envfile"
    break
  fi
done

POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-postgres}"
REDIS_CONTAINER="${REDIS_CONTAINER:-redis}"
EXPORT_DIR="${EXPORT_DIR:-${PROJECT_ROOT}/snapshots}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-postgres}"
REDIS_PASS="${REDIS_PASSWORD:-redis}"
SKIP_REDIS=false

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir)         EXPORT_DIR="$2"; shift 2 ;;
    --skip-redis)  SKIP_REDIS=true; shift ;;
    --help)
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  --dir DIR       Output directory (default: <project-root>/snapshots)"
      echo "  --skip-redis    Export PostgreSQL only (Redis cache can be rebuilt via Settings → Rebuild Cache)"
      echo "  --help          Show this help message"
      exit 0
      ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
SNAPSHOT_NAME="systema-relica-snapshot_${TIMESTAMP}"
WORK_DIR=$(mktemp -d)
SNAPSHOT_DIR="${WORK_DIR}/${SNAPSHOT_NAME}"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mkdir -p "$SNAPSHOT_DIR"
mkdir -p "$EXPORT_DIR"

# =============================================================================
# Pre-flight checks
# =============================================================================

echo "=== Systema Relica Environment Export ==="
echo "  Time:       $(date)"
echo "  Postgres:   $POSTGRES_CONTAINER ($DB_NAME)"
echo "  Redis:      $( [ "$SKIP_REDIS" = true ] && echo 'SKIPPED' || echo "$REDIS_CONTAINER" )"
echo "  Output dir: $EXPORT_DIR"
echo ""

# Verify Postgres container is running
if ! docker inspect --format='{{.State.Running}}' "$POSTGRES_CONTAINER" 2>/dev/null | grep -q true; then
  echo "ERROR: Container '$POSTGRES_CONTAINER' is not running"
  exit 1
fi

# Verify Redis container is running (if needed)
if [ "$SKIP_REDIS" = false ]; then
  if ! docker inspect --format='{{.State.Running}}' "$REDIS_CONTAINER" 2>/dev/null | grep -q true; then
    echo "ERROR: Container '$REDIS_CONTAINER' is not running"
    echo "  Use --skip-redis to export PostgreSQL only"
    exit 1
  fi
fi

# =============================================================================
# Export PostgreSQL
# =============================================================================

echo "Exporting PostgreSQL database..."
PG_DUMP_FILE="${SNAPSHOT_DIR}/postgres.sql.gz"

if docker exec "$POSTGRES_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists | gzip > "$PG_DUMP_FILE"; then
  PG_SIZE=$(stat -c%s "$PG_DUMP_FILE" 2>/dev/null || stat -f%z "$PG_DUMP_FILE" 2>/dev/null)
  if [ -z "$PG_SIZE" ] || [ "$PG_SIZE" -lt 100 ]; then
    echo "ERROR: PostgreSQL dump is empty or too small (${PG_SIZE:-0} bytes)"
    exit 1
  fi
  if ! gzip -t "$PG_DUMP_FILE" 2>/dev/null; then
    echo "ERROR: PostgreSQL dump is not valid gzip"
    exit 1
  fi
  echo "  PostgreSQL dump OK ($(numfmt --to=iec "$PG_SIZE" 2>/dev/null || echo "${PG_SIZE} bytes"))"
else
  echo "ERROR: pg_dump failed"
  exit 1
fi

# =============================================================================
# Export Redis
# =============================================================================

if [ "$SKIP_REDIS" = false ]; then
  echo "Exporting Redis data..."
  RDB_FILE="${SNAPSHOT_DIR}/redis.rdb"

  # Trigger BGSAVE and wait for completion
  docker exec "$REDIS_CONTAINER" redis-cli -a "$REDIS_PASS" --no-auth-warning BGSAVE >/dev/null 2>&1

  echo "  Waiting for Redis BGSAVE to complete..."
  MAX_WAIT=60
  WAITED=0
  while [ "$WAITED" -lt "$MAX_WAIT" ]; do
    LASTSAVE_STATUS=$(docker exec "$REDIS_CONTAINER" redis-cli -a "$REDIS_PASS" --no-auth-warning LASTSAVE 2>/dev/null)
    BG_STATUS=$(docker exec "$REDIS_CONTAINER" redis-cli -a "$REDIS_PASS" --no-auth-warning INFO persistence 2>/dev/null | grep rdb_bgsave_in_progress | tr -d '\r')
    if echo "$BG_STATUS" | grep -q "rdb_bgsave_in_progress:0"; then
      break
    fi
    sleep 1
    WAITED=$((WAITED + 1))
  done

  if [ "$WAITED" -ge "$MAX_WAIT" ]; then
    echo "WARNING: BGSAVE may not have completed within ${MAX_WAIT}s, proceeding with current RDB"
  fi

  # Copy the RDB file out of the container
  if docker cp "${REDIS_CONTAINER}:/data/dump.rdb" "$RDB_FILE" 2>/dev/null; then
    REDIS_SIZE=$(stat -c%s "$RDB_FILE" 2>/dev/null || stat -f%z "$RDB_FILE" 2>/dev/null)
    echo "  Redis RDB OK ($(numfmt --to=iec "$REDIS_SIZE" 2>/dev/null || echo "${REDIS_SIZE} bytes"))"
  else
    echo "WARNING: Could not copy Redis RDB file. Redis export skipped."
    echo "  (Cache can be rebuilt via Settings → Rebuild Cache)"
    rm -f "$RDB_FILE"
  fi
fi

# =============================================================================
# Collect table row counts for manifest
# =============================================================================

echo "Collecting metadata..."

get_count() {
  docker exec "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM $1;" 2>/dev/null || echo "N/A"
}

FACTS_COUNT=$(get_count "facts")
ENTITIES_COUNT=$(get_count "entities")
USERS_COUNT=$(get_count "users")

# Detect source environment
SOURCE_ENV="unknown"
HOSTNAME_VAL=$(hostname)
if echo "$HOSTNAME_VAL" | grep -qi "prod"; then
  SOURCE_ENV="prod"
elif echo "$HOSTNAME_VAL" | grep -qi "stage"; then
  SOURCE_ENV="stage"
else
  SOURCE_ENV="local"
fi

# =============================================================================
# Write manifest
# =============================================================================

cat > "${SNAPSHOT_DIR}/manifest.json" <<EOF
{
  "version": 1,
  "name": "${SNAPSHOT_NAME}",
  "timestamp": "$(date -Iseconds)",
  "source_environment": "${SOURCE_ENV}",
  "source_hostname": "${HOSTNAME_VAL}",
  "includes_redis": $( if [ "$SKIP_REDIS" = true ]; then echo "false"; elif [ -f "${SNAPSHOT_DIR}/redis.rdb" ]; then echo "true"; else echo "false"; fi ),
  "postgres": {
    "database": "${DB_NAME}",
    "row_counts": {
      "facts": ${FACTS_COUNT},
      "entities": ${ENTITIES_COUNT},
      "users": ${USERS_COUNT}
    }
  }
}
EOF

echo "  Manifest written"
echo "    source: ${SOURCE_ENV} (${HOSTNAME_VAL})"
echo "    facts: ${FACTS_COUNT}, entities: ${ENTITIES_COUNT}, users: ${USERS_COUNT}"

# =============================================================================
# Create tarball
# =============================================================================

echo "Creating snapshot archive..."
TARBALL="${EXPORT_DIR}/${SNAPSHOT_NAME}.tar.gz"

tar -czf "$TARBALL" -C "$WORK_DIR" "$SNAPSHOT_NAME"

TARBALL_SIZE=$(stat -c%s "$TARBALL" 2>/dev/null || stat -f%z "$TARBALL" 2>/dev/null)
TARBALL_HUMAN=$(numfmt --to=iec "$TARBALL_SIZE" 2>/dev/null || echo "${TARBALL_SIZE} bytes")

# =============================================================================
# Summary
# =============================================================================

echo ""
echo "=== Export Complete ==="
echo "  Snapshot: $TARBALL"
echo "  Size:     $TARBALL_HUMAN"
echo "  Contents: PostgreSQL dump$( [ "$SKIP_REDIS" = false ] && [ -f "${SNAPSHOT_DIR}/redis.rdb" ] && echo " + Redis RDB" ) + manifest"
echo "  Time:     $(date)"
echo ""
echo "  To import on another environment:"
echo "    ./scripts/import-environment.sh $TARBALL"
echo ""
