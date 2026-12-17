#!/bin/bash

# =============================================================================
# MIGRATE PROBE - run migrate.sh against a throwaway Postgres and check it
# =============================================================================
# Starts its own postgres:16 container (no published port, removed on exit),
# copies migrate.sh and two db/ folders into it, and runs every mode of
# migrate.sh there, through docker exec only: this repository's db/, then a
# temporary one holding a single migration numbered 040. It never connects to
# any other database. Needs docker; psql comes from the image.
#
# Usage: docker/appliance/migrate-probe.sh
# Prints "migrate probe: ok" last when every check holds; exits 1 otherwise.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
NAME="relica-migrate-probe-57"
PASSWORD="probe"
WORK="$(mktemp -d)"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "migrate probe: FAILED: $*" >&2
  exit 1
}

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD="$PASSWORD" postgres:16 >/dev/null

for _ in $(seq 1 60); do
  if docker exec "$NAME" pg_isready -U postgres -h localhost -q 2>/dev/null; then
    break
  fi
  sleep 1
done
docker exec "$NAME" pg_isready -U postgres -h localhost -q || fail "Postgres did not start"

sql() {
  docker exec -i "$NAME" psql -X -w -tA -v ON_ERROR_STOP=1 -U postgres -h localhost -d "$1" -c "$2"
}

migrate() {
  local database="$1" root="$2"
  shift 2
  docker exec \
    -e POSTGRES_HOST=localhost \
    -e POSTGRES_PORT=5432 \
    -e POSTGRES_USER=postgres \
    -e POSTGRES_PASSWORD="$PASSWORD" \
    -e POSTGRES_DB="$database" \
    -e DB_ROOT="$root" \
    "$NAME" bash /probe/migrate.sh "$@"
}

table_exists() {
  [ "$(sql "$1" "SELECT to_regclass('public.probe_t') IS NOT NULL")" = "t" ]
}

mkdir -p "$WORK/probe-db/migrations"
cat > "$WORK/probe-db/migrations/040_probe.sql" <<'SQL'
BEGIN;
SELECT 'migration 040: report' AS report;
CREATE TABLE IF NOT EXISTS probe_t (id int);
COMMIT;
SQL

docker exec "$NAME" mkdir -p /probe
docker cp "$HERE/migrate.sh" "$NAME:/probe/migrate.sh" >/dev/null
docker cp "$REPO/db" "$NAME:/probe/repo-db" >/dev/null
docker cp "$WORK/probe-db" "$NAME:/probe/probe-db" >/dev/null

for database in repo applied marked fresh holds_data no_init; do
  sql postgres "CREATE DATABASE $database" >/dev/null
done

out=$(migrate repo /probe/repo-db --list)
pending=$(printf '%s\n' "$out" | sed -n '/^Pending:/,$p' | tail -n +2)
[ -z "$pending" ] || fail "--list on this repository's db/ shows pending migrations: $pending"
out=$(migrate repo /probe/repo-db --dry-run)
[[ "$out" == *"No pending migrations."* ]] || fail "--dry-run on this repository's db/: $out"
out=$(migrate repo /probe/repo-db)
[[ "$out" == *"No pending migrations."* ]] || fail "apply on this repository's db/: $out"
out=$(migrate repo /probe/repo-db --mark-applied all)
[ -z "$out" ] || fail "--mark-applied all on this repository's db/ marked: $out"
echo "this repository's db/: nothing pending, nothing marked"

out=$(migrate applied /probe/probe-db --list)
[[ "$out" == *"Pending:"*"040_probe.sql"* ]] || fail "--list does not show 040_probe.sql pending: $out"
out=$(migrate applied /probe/probe-db --dry-run 2>&1)
[[ "$out" == *"migration 040: report"* ]] || fail "--dry-run did not print the report: $out"
[[ "$out" == *"Rolled back"* ]] || fail "--dry-run did not roll back: $out"
table_exists applied && fail "--dry-run left probe_t behind"
migrate applied /probe/probe-db >/dev/null
table_exists applied || fail "apply did not create probe_t"
[ "$(sql applied "SELECT how FROM appliance_schema_migrations WHERE filename = '040_probe.sql'")" = "applied" ] ||
  fail "apply did not record 040_probe.sql as applied"
out=$(migrate applied /probe/probe-db --list)
pending=$(printf '%s\n' "$out" | sed -n '/^Pending:/,$p' | tail -n +2)
[ -z "$pending" ] || fail "--list after apply still shows pending: $pending"
out=$(migrate applied /probe/probe-db)
[[ "$out" == *"No pending migrations."* ]] || fail "a second apply ran something: $out"
echo "040_probe.sql: listed, dry-run rolled back, applied once and recorded"

out=$(migrate marked /probe/probe-db --mark-applied all)
[[ "$out" == *"marked  040_probe.sql"* ]] || fail "--mark-applied all did not mark 040_probe.sql: $out"
table_exists marked && fail "--mark-applied all ran the migration"
[ "$(sql marked "SELECT how FROM appliance_schema_migrations WHERE filename = '040_probe.sql'")" = "marked" ] ||
  fail "--mark-applied all did not record 040_probe.sql as marked"
echo "040_probe.sql: marked on a fresh database without running"

record_exists() {
  [ "$(sql "$1" "SELECT to_regclass('public.appliance_schema_migrations') IS NOT NULL")" = "t" ]
}

for database in fresh holds_data; do
  sql "$database" "CREATE TABLE facts (fact_uid text); CREATE TABLE entities (uid text);
    CREATE TABLE setup_state (id int)" >/dev/null
done
sql holds_data "INSERT INTO facts VALUES ('1000000000')" >/dev/null

out=$(migrate fresh /probe/probe-db --baseline-if-fresh 2>&1) || fail "--baseline-if-fresh on fresh exited non-zero: $out"
[[ "$out" == *"recorded 1 migration(s) as applied"* ]] || fail "--baseline-if-fresh on a fresh database: $out"
[ "$(sql fresh "SELECT how FROM appliance_schema_migrations WHERE filename = '040_probe.sql'")" = "marked" ] ||
  fail "--baseline-if-fresh did not record 040_probe.sql as marked"
table_exists fresh && fail "--baseline-if-fresh ran the migration"
out=$(migrate fresh /probe/probe-db --baseline-if-fresh 2>&1) || fail "--baseline-if-fresh on fresh exited non-zero: $out"
[[ "$out" == *"Migration record present"* ]] || fail "a second --baseline-if-fresh: $out"
[ "$(sql fresh "SELECT count(*) FROM appliance_schema_migrations")" = "1" ] ||
  fail "a second --baseline-if-fresh changed the record"

out=$(migrate holds_data /probe/probe-db --baseline-if-fresh 2>&1) || fail "--baseline-if-fresh on holds_data exited non-zero: $out"
[[ "$out" == *"holds data but has no migration record"* ]] || fail "--baseline-if-fresh on a database with data: $out"
record_exists holds_data && fail "--baseline-if-fresh made a migration record on a database with data"
table_exists holds_data && fail "--baseline-if-fresh ran a migration on a database with data"

if out=$(migrate no_init /probe/probe-db --baseline-if-fresh 2>&1); then
  fail "--baseline-if-fresh succeeded on a database without db/init.sql: $out"
fi
[[ "$out" == *"facts table is missing"* ]] || fail "--baseline-if-fresh without db/init.sql: $out"
record_exists no_init && fail "--baseline-if-fresh made a migration record on a database without db/init.sql"
echo "baseline-if-fresh: fresh database marked, database with data left alone, second call changed nothing"

echo "migrate probe: ok"
