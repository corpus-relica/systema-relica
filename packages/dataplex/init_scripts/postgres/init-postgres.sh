#!/bin/bash
set -e

# =============================================================================
# PostgreSQL initialization hook
# =============================================================================
# This script runs as part of Docker's standard postgres entrypoint.
# Files in /docker-entrypoint-initdb.d/ are executed alphabetically on first
# start (when the data volume is empty). The .sql files handle schema creation;
# this .sh file is kept for any non-SQL initialization steps.
#
# NOTE: PostgreSQL is already running when this script executes - do NOT start
# it manually or use 'tail -f /dev/null'. Docker manages the process lifecycle.
# =============================================================================

echo "Systema Relica PostgreSQL initialization complete"
echo "  Extension: pgvector (enabled via init.sql)"
echo "  Tables: see init.sql for full schema"
