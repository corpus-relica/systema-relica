#!/bin/bash

# =============================================================================
# SETUP BACKUP CRON - Install automated backup schedule on a droplet
# =============================================================================
# Installs a cron job that runs backup-postgres.sh on a schedule.
#
# Usage:
#   ./scripts/setup-backup-cron.sh              # Default: daily at 2 AM, keep 7
#   ./scripts/setup-backup-cron.sh --keep 3     # Stage: keep fewer backups
#
# Prerequisites:
#   - Run ON the droplet (SSH in first)
#   - backup-postgres.sh deployed to /opt/systema-relica/scripts/
#
# This script is idempotent - safe to re-run.

set -e

DEPLOY_DIR="/opt/systema-relica"
BACKUP_SCRIPT="$DEPLOY_DIR/scripts/backup-postgres.sh"
BACKUP_DIR="$DEPLOY_DIR/backups"
LOG_DIR="$DEPLOY_DIR/logs"
KEEP_COUNT="${1:-7}"
CRON_SCHEDULE="0 2 * * *"  # Daily at 2 AM UTC

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --keep) KEEP_COUNT="$2"; shift 2 ;;
    --help)
      echo "Usage: $0 [--keep COUNT]"
      echo ""
      echo "Options:"
      echo "  --keep N     Number of backups to retain (default: 7)"
      echo ""
      echo "Installs a cron job that runs daily at 2 AM UTC."
      exit 0
      ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

echo "=== Setup Automated PostgreSQL Backups ==="
echo ""
echo "  Schedule:  Daily at 2:00 AM UTC"
echo "  Retention: Keep last $KEEP_COUNT backups"
echo "  Backup to: $BACKUP_DIR"
echo "  Log file:  $LOG_DIR/backup.log"
echo ""

# Verify backup script exists
if [ ! -f "$BACKUP_SCRIPT" ]; then
  echo "ERROR: Backup script not found: $BACKUP_SCRIPT"
  echo "  Deploy the code first, then run this script."
  exit 1
fi

# Create directories
mkdir -p "$BACKUP_DIR" "$LOG_DIR"

# Build cron entry
CRON_CMD="$CRON_SCHEDULE $BACKUP_SCRIPT --dir $BACKUP_DIR --keep $KEEP_COUNT >> $LOG_DIR/backup.log 2>&1"

# Install cron job (idempotent - removes existing entry first)
CRON_MARKER="# systema-relica-backup"
( (crontab -l 2>/dev/null || true) | grep -v "$CRON_MARKER" | grep -v "backup-postgres.sh"; echo "$CRON_CMD $CRON_MARKER" ) | crontab -

echo "Cron job installed:"
echo "  $CRON_CMD"
echo ""

# Verify installation
echo "Verifying cron installation..."
if crontab -l 2>/dev/null | grep -q "backup-postgres.sh"; then
  echo "  Cron job active"
else
  echo "  WARNING: Cron job not found in crontab"
fi

echo ""
echo "=== Setup Complete ==="
echo ""
echo "  View cron jobs:    crontab -l"
echo "  View backup logs:  tail -f $LOG_DIR/backup.log"
echo "  List backups:      ls -lh $BACKUP_DIR/"
echo "  Manual backup:     $BACKUP_SCRIPT"
echo "  Remove cron job:   crontab -l | grep -v backup-postgres | crontab -"
echo ""
