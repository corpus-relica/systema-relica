#!/bin/bash

# =============================================================================
# MIGRATE - apply db/migrations to the appliance's database, and remember them
# =============================================================================
# Runs inside the appliance image (#1409), which carries the db/ of the ref it
# was built from, so an upgrade applies exactly the migrations that ship with
# the new code. Nothing else records which migrations a database has (they are
# applied by hand on the droplets), so this keeps its own table,
# appliance_schema_migrations, in the same database.
#
# Run it with the app stopped (docker/appliance/appliance.sh does): several
# migrations must not run under the old code or alongside writes.
#
# Usage (inside the container; appliance.sh wraps these):
#   migrate.sh --list              applied and pending migrations
#   migrate.sh --dry-run           run every pending migration in ONE
#                                  transaction, print their reports, roll back
#   migrate.sh                     apply every pending migration, in order
#   migrate.sh --mark-applied all|<file>...
#                                  record without running
#   migrate.sh --baseline-if-fresh on a database with no migration record and
#                                  no data, record every migration as applied
#                                  without running it (a fresh install's seeds
#                                  already carry them); otherwise change nothing
#
# A dry run can't use `BEGIN; \i file; ROLLBACK;`: each file has its own
# BEGIN;/COMMIT;, and its COMMIT would commit for real. So the dry run strips
# those two lines and wraps all pending files in one BEGIN; … ROLLBACK;,
# with DISCARD TEMP between files (each would otherwise have its own session).

set -euo pipefail

DB_ROOT="${DB_ROOT:-/opt/systema-relica/db}"
MIGRATIONS_DIR="$DB_ROOT/migrations"

export PGHOST="${POSTGRES_HOST:-postgres}"
export PGPORT="${POSTGRES_PORT:-5432}"
export PGUSER="${POSTGRES_USER:-postgres}"
export PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
export PGDATABASE="${POSTGRES_DB:-postgres}"

PSQL=(psql -X -w -v ON_ERROR_STOP=1 --quiet)

scalar() {
  "${PSQL[@]}" -tA -c "$1"
}

ensure_record_table() {
  "${PSQL[@]}" -c "SET client_min_messages = warning;
CREATE TABLE IF NOT EXISTS appliance_schema_migrations (
  filename   text PRIMARY KEY,
  sha256     text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  how        text NOT NULL CHECK (how IN ('applied', 'marked'))
);" >/dev/null
}

wait_for_database() {
  local _
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if "${PSQL[@]}" -c "SELECT 1" >/dev/null 2>&1; then
      return
    fi
    sleep 1
  done
  "${PSQL[@]}" -c "SELECT 1" >/dev/null
}

if [ "${1:-}" != "--baseline-if-fresh" ]; then
  ensure_record_table
fi

all_files() {
  find "$MIGRATIONS_DIR" -maxdepth 1 -name '[0-9]*.sql' -printf '%f\n' | sort
}

applied_files() {
  "${PSQL[@]}" -tA -c "SELECT filename FROM appliance_schema_migrations ORDER BY filename"
}

pending_files() {
  comm -23 <(all_files) <(applied_files)
}

record() {
  local file="$1" how="$2" sum
  sum=$(sha256sum "$MIGRATIONS_DIR/$file" | cut -d' ' -f1)
  "${PSQL[@]}" -v file="$file" -v sum="$sum" -v how="$how" >/dev/null <<'SQL'
INSERT INTO appliance_schema_migrations (filename, sha256, how)
VALUES (:'file', :'sum', :'how');
SQL
}

case "${1:-}" in
  --list)
    "${PSQL[@]}" -c "SELECT filename, how, applied_at FROM appliance_schema_migrations ORDER BY filename"
    echo "Pending:"
    pending_files | sed 's/^/  /'
    ;;

  --dry-run)
    mapfile -t pending < <(pending_files)
    if [ "${#pending[@]}" -eq 0 ]; then
      echo "No pending migrations."
      exit 0
    fi
    echo "Dry run of ${#pending[@]} pending migration(s), rolled back at the end:"
    printf '  %s\n' "${pending[@]}"
    {
      echo "BEGIN;"
      for file in "${pending[@]}"; do
        printf '\\echo %s\n' "'=== $file'"
        grep -viE '^[[:space:]]*(BEGIN|COMMIT)[[:space:]]*;[[:space:]]*$' "$MIGRATIONS_DIR/$file"
        echo
        echo "DISCARD TEMP;"
      done
      echo "ROLLBACK;"
    } | psql -X -w -v ON_ERROR_STOP=1
    echo "Rolled back; nothing was written."
    ;;

  --mark-applied)
    shift
    [ "$#" -gt 0 ] || { echo "--mark-applied needs 'all' or file names" >&2; exit 1; }
    if [ "$1" = "all" ]; then
      mapfile -t targets < <(pending_files)
    else
      targets=("$@")
    fi
    for file in "${targets[@]}"; do
      [ -f "$MIGRATIONS_DIR/$file" ] || { echo "No such migration: $file" >&2; exit 1; }
      record "$file" marked
      echo "marked  $file"
    done
    ;;

  --baseline-if-fresh)
    wait_for_database
    if [ "$(scalar "SELECT to_regclass('public.appliance_schema_migrations') IS NOT NULL")" = "t" ]; then
      echo "Migration record present; no baseline to record."
      exit 0
    fi
    if [ "$(scalar "SELECT to_regclass('public.facts') IS NOT NULL")" != "t" ]; then
      echo "The facts table is missing: db/init.sql has not been applied to this database." >&2
      exit 1
    fi
    holds_data="$(scalar "SELECT EXISTS (SELECT 1 FROM facts)
      OR EXISTS (SELECT 1 FROM entities) OR EXISTS (SELECT 1 FROM setup_state)")"
    if [ "$holds_data" = "t" ]; then
      echo "This database holds data but has no migration record, so no baseline was recorded."
      echo "See which migrations it still needs with: appliance.sh migrate --list"
      exit 0
    fi
    ensure_record_table
    mapfile -t pending < <(pending_files)
    for file in "${pending[@]}"; do
      record "$file" marked
    done
    echo "Fresh database: recorded ${#pending[@]} migration(s) as applied without running them."
    ;;

  "")
    mapfile -t pending < <(pending_files)
    if [ "${#pending[@]}" -eq 0 ]; then
      echo "No pending migrations."
      exit 0
    fi
    for file in "${pending[@]}"; do
      echo "=== applying $file"
      psql -X -w -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$file"
      record "$file" applied
    done
    echo "Applied ${#pending[@]} migration(s). Follow each one's header for what to"
    echo "run afterwards (taxonomy, embeddings); see db/migrations/README.md."
    ;;

  *)
    sed -n '/^# Usage/,/^# A dry run/p' "$0" | sed 's/^# \{0,1\}//' >&2
    exit 1
    ;;
esac
