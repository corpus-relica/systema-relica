#!/bin/bash

# =============================================================================
# BACKUP POSTGRES - Production-ready PostgreSQL backup script
# =============================================================================
# Creates compressed, timestamped backups with configurable retention.
#
# Usage:
#   ./scripts/backup-postgres.sh              # Uses defaults
#   ./scripts/backup-postgres.sh --keep 14    # Keep last 14 backups
#   ./scripts/backup-postgres.sh --dir /mnt/backups
#
# Prerequisites:
#   - PostgreSQL running in Docker container named 'postgres'
#   - Docker installed and accessible
#
# Output:
#   {BACKUP_DIR}/systema-relica_{YYYYMMDD_HHMMSS}.sql.gz

set -e

# =============================================================================
# Configuration (overridable via arguments or environment)
# =============================================================================

CONTAINER_NAME="${POSTGRES_CONTAINER:-postgres}"
BACKUP_DIR="${BACKUP_DIR:-/opt/systema-relica/backups}"
KEEP_COUNT="${KEEP_COUNT:-7}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-postgres}"

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir)    BACKUP_DIR="$2"; shift 2 ;;
    --keep)   KEEP_COUNT="$2"; shift 2 ;;
    --help)
      echo "Usage: $0 [--dir BACKUP_DIR] [--keep COUNT]"
      echo ""
      echo "Options:"
      echo "  --dir DIR    Backup directory (default: /opt/systema-relica/backups)"
      echo "  --keep N     Number of backups to retain (default: 7)"
      exit 0
      ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="systema-relica_${TIMESTAMP}.sql.gz"
BACKUP_PATH="${BACKUP_DIR}/${BACKUP_FILE}"

# =============================================================================
# Pre-flight checks
# =============================================================================

echo "=== Systema Relica PostgreSQL Backup ==="
echo "  Time:      $(date)"
echo "  Container: $CONTAINER_NAME"
echo "  Database:  $DB_NAME"
echo "  Output:    $BACKUP_PATH"
echo "  Retention: keep last $KEEP_COUNT"
echo ""

# Verify container is running
if ! docker inspect --format='{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null | grep -q true; then
  echo "ERROR: Container '$CONTAINER_NAME' is not running"
  exit 1
fi

# Create backup directory
mkdir -p "$BACKUP_DIR"

# =============================================================================
# Create backup
# =============================================================================

echo "Creating backup..."
if docker exec "$CONTAINER_NAME" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists | gzip > "$BACKUP_PATH"; then
  echo "  Backup created successfully"
else
  echo "ERROR: pg_dump failed"
  rm -f "$BACKUP_PATH"
  exit 1
fi

# =============================================================================
# Verify backup
# =============================================================================

echo "Verifying backup..."

# Check file exists and has content
BACKUP_SIZE=$(stat -c%s "$BACKUP_PATH" 2>/dev/null || stat -f%z "$BACKUP_PATH" 2>/dev/null)
if [ -z "$BACKUP_SIZE" ] || [ "$BACKUP_SIZE" -lt 100 ]; then
  echo "ERROR: Backup file is empty or too small (${BACKUP_SIZE:-0} bytes)"
  exit 1
fi

# Check it's valid gzip
if ! gzip -t "$BACKUP_PATH" 2>/dev/null; then
  echo "ERROR: Backup file is not valid gzip"
  exit 1
fi

# Human-readable size
if command -v numfmt &>/dev/null; then
  HUMAN_SIZE=$(numfmt --to=iec "$BACKUP_SIZE")
else
  HUMAN_SIZE="${BACKUP_SIZE} bytes"
fi
echo "  Valid backup: $HUMAN_SIZE"

# =============================================================================
# Retention: remove old backups
# =============================================================================

echo "Applying retention policy (keep last $KEEP_COUNT)..."
BACKUP_COUNT=$(ls -1 "${BACKUP_DIR}"/systema-relica_*.sql.gz 2>/dev/null | wc -l)

if [ "$BACKUP_COUNT" -gt "$KEEP_COUNT" ]; then
  REMOVE_COUNT=$((BACKUP_COUNT - KEEP_COUNT))
  ls -1t "${BACKUP_DIR}"/systema-relica_*.sql.gz | tail -n "$REMOVE_COUNT" | while read -r old_backup; do
    echo "  Removing old backup: $(basename "$old_backup")"
    rm -f "$old_backup"
  done
else
  echo "  $BACKUP_COUNT backups present, no cleanup needed"
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo "=== Backup Complete ==="
echo "  File: $BACKUP_PATH"
echo "  Size: $HUMAN_SIZE"
echo "  Time: $(date)"
echo ""
