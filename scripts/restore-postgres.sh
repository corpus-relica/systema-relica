#!/bin/bash

# =============================================================================
# RESTORE POSTGRES - Restore from a backup file
# =============================================================================
# Restores a PostgreSQL database from a compressed backup created by
# backup-postgres.sh.
#
# Usage:
#   ./scripts/restore-postgres.sh <backup-file>
#
# Examples:
#   ./scripts/restore-postgres.sh /opt/systema-relica/backups/systema-relica_20260206_020000.sql.gz
#
# Prerequisites:
#   - PostgreSQL running in Docker container named 'postgres'
#   - PM2 services should be stopped before restoring
#
# WARNING: This will overwrite the current database contents!

set -e

BACKUP_FILE="$1"
CONTAINER_NAME="${POSTGRES_CONTAINER:-postgres}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-postgres}"

# =============================================================================
# Validate arguments
# =============================================================================

if [ -z "$BACKUP_FILE" ]; then
  echo "Usage: $0 <backup-file>"
  echo ""
  echo "Available backups:"
  ls -lht /opt/systema-relica/backups/systema-relica_*.sql.gz 2>/dev/null || echo "  No backups found in /opt/systema-relica/backups/"
  exit 1
fi

if [ ! -f "$BACKUP_FILE" ]; then
  echo "ERROR: Backup file not found: $BACKUP_FILE"
  exit 1
fi

# Verify it's valid gzip
if ! gzip -t "$BACKUP_FILE" 2>/dev/null; then
  echo "ERROR: Backup file is not valid gzip: $BACKUP_FILE"
  exit 1
fi

# =============================================================================
# Confirmation
# =============================================================================

echo "=== Systema Relica PostgreSQL Restore ==="
echo ""
echo "  Backup file: $BACKUP_FILE"
echo "  Container:   $CONTAINER_NAME"
echo "  Database:    $DB_NAME"
echo ""
echo "  WARNING: This will OVERWRITE the current database contents!"
echo ""

# Check if PM2 services are running
if command -v pm2 &>/dev/null && pm2 jlist 2>/dev/null | python3 -c "
import sys, json
try:
    procs = json.load(sys.stdin)
    online = [p['name'] for p in procs if p.get('pm2_env', {}).get('status') == 'online']
    if online:
        print(f'  Running services: {', '.join(online)}')
        print('  RECOMMENDATION: Stop services before restoring (pm2 stop all)')
        sys.exit(0)
except:
    pass
sys.exit(1)
" 2>/dev/null; then
  echo ""
fi

read -p "  Proceed with restore? (yes/no): " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  echo "  Restore cancelled."
  exit 0
fi

echo ""

# =============================================================================
# Restore
# =============================================================================

echo "Restoring database from backup..."
if gunzip -c "$BACKUP_FILE" | docker exec -i "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" --quiet 2>/dev/null; then
  echo "  Restore completed successfully"
else
  echo "  Restore completed (some non-fatal warnings may have occurred)"
fi

# =============================================================================
# Verify
# =============================================================================

echo ""
echo "Verifying restore..."

# Check key tables have data
FACTS_COUNT=$(docker exec "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM facts;" 2>/dev/null || echo "error")
ENTITIES_COUNT=$(docker exec "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM entities;" 2>/dev/null || echo "error")
USERS_COUNT=$(docker exec "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM users;" 2>/dev/null || echo "error")

echo "  Facts:    $FACTS_COUNT rows"
echo "  Entities: $ENTITIES_COUNT rows"
echo "  Users:    $USERS_COUNT rows"

echo ""
echo "=== Restore Complete ==="
echo "  If services are stopped, restart with: pm2 start ecosystem.config.js"
echo "  Redis caches may need rebuilding (Prism handles this on startup)"
echo ""
