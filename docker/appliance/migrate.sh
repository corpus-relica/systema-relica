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
#                                  record without running (a fresh install's
#                                  baseline, after a dry run showed which
#                                  migrations the seed already covers)
#
# A dry run can't use `BEGIN; \i file; ROLLBACK;`: each file has its own
# BEGIN;/COMMIT;, and its COMMIT would commit for real. So the dry run strips
# those two lines and wraps all pending files in one BEGIN; … ROLLBACK;,
# with DISCARD TEMP between files (each would otherwise have its own session).
#
# Text UIDs (#29): migrations 001 to 039 were written for bigint UID columns.
# On a database whose UIDs are text (every install made from db/init.sql since
# #29) they are refused, here and in a dry run: some would fail on their first
# comparison of a UID with a number, and others would not fail at all and
# write their rows a second time (an integer is cast to text when it is
# inserted). Such an install already carries their result, so its baseline is
# `--mark-applied all`. Migrations from 040 on are written for text.

set -euo pipefail

DB_ROOT="${DB_ROOT:-/opt/systema-relica/db}"
MIGRATIONS_DIR="$DB_ROOT/migrations"

export PGHOST="${POSTGRES_HOST:-postgres}"
export PGPORT="${POSTGRES_PORT:-5432}"
export PGUSER="${POSTGRES_USER:-postgres}"
export PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
export PGDATABASE="${POSTGRES_DB:-postgres}"

PSQL=(psql -X -w -v ON_ERROR_STOP=1 --quiet)

"${PSQL[@]}" -c "SET client_min_messages = warning;
CREATE TABLE IF NOT EXISTS appliance_schema_migrations (
  filename   text PRIMARY KEY,
  sha256     text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  how        text NOT NULL CHECK (how IN ('applied', 'marked'))
);" >/dev/null

all_files() {
  find "$MIGRATIONS_DIR" -maxdepth 1 -name '[0-9]*.sql' -printf '%f\n' | sort
}

applied_files() {
  "${PSQL[@]}" -tA -c "SELECT filename FROM appliance_schema_migrations ORDER BY filename"
}

pending_files() {
  comm -23 <(all_files) <(applied_files)
}

# The first migration written for text UIDs (#29).
FIRST_TEXT_MIGRATION=040

text_uids() {
  local type
  type=$("${PSQL[@]}" -tA -c "SELECT data_type FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'facts' AND column_name = 'fact_uid'")
  [ "$type" = "text" ]
}

# Stop before anything runs if a pending migration was written for bigint
# UIDs and this database holds text UIDs.
refuse_bigint_migrations() {
  local file old=()
  if ! text_uids; then
    return 0
  fi
  for file in "$@"; do
    if [[ "${file:0:3}" < "$FIRST_TEXT_MIGRATION" ]]; then
      old+=("$file")
    fi
  done
  if [ "${#old[@]}" -eq 0 ]; then
    return 0
  fi
  {
    echo "This database holds text UIDs (#29). ${#old[@]} pending migration(s) were"
    echo "written for bigint UIDs and must not run here:"
    printf '  %s\n' "${old[@]}"
    echo "An install made from db/init.sql already carries their result. Record"
    echo "them without running them: migrate.sh --mark-applied all"
    echo "Nothing was run."
  } >&2
  exit 1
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
    refuse_bigint_migrations "${pending[@]}"
    echo "Dry run of ${#pending[@]} pending migration(s), rolled back at the end:"
    printf '  %s\n' "${pending[@]}"
    {
      echo "BEGIN;"
      for file in "${pending[@]}"; do
        printf '\\echo %s\n' "'=== $file'"
        grep -viE '^[[:space:]]*(BEGIN|COMMIT)[[:space:]]*;[[:space:]]*$' "$MIGRATIONS_DIR/$file"
        echo
        # Applied for real, each file has a session of its own; here they
        # share one, so drop each file's temporary helpers (012 and 013 both
        # create pg_temp.add_method).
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

  "")
    mapfile -t pending < <(pending_files)
    if [ "${#pending[@]}" -eq 0 ]; then
      echo "No pending migrations."
      exit 0
    fi
    refuse_bigint_migrations "${pending[@]}"
    for file in "${pending[@]}"; do
      echo "=== applying $file"
      psql -X -w -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$file"
      record "$file" applied
    done
    echo "Applied ${#pending[@]} migration(s). Follow each one's 'After applying'"
    echo "notes (taxonomy, embeddings) through the app; see docs/dev/appliance.md."
    ;;

  *)
    sed -n '/^# Usage/,/^# A dry run/p' "$0" | sed 's/^# \{0,1\}//' >&2
    exit 1
    ;;
esac
