#!/bin/bash

# =============================================================================
# APPLIANCE - run a long-lived Relica beside the dev stack (#1409)
# =============================================================================
# One image (the release artifact under pm2 + nginx), its own Postgres and
# Redis, one port on 127.0.0.1. Runbook: docs/dev/appliance.md.
#
#   appliance.sh init               create the env file with fresh secrets
#   appliance.sh build [ref]        build an image from a git ref (default
#                                   HEAD, the checked-out commit), tagged by
#                                   its short sha
#   appliance.sh up [sha]           start the current image (or make <sha>
#                                   current first; with neither, the image of
#                                   the checked-out commit); on a fresh
#                                   database, record the migration baseline
#   appliance.sh down               stop; data stays in the volumes
#   appliance.sh status             containers, pm2 processes, health
#   appliance.sh logs [service]     follow logs (app, postgres, redis)
#   appliance.sh psql               a psql shell on the appliance database
#   appliance.sh migrate [args]     migrate.sh in the image: --list, --dry-run,
#                                   --mark-applied …, --baseline-if-fresh, or
#                                   no args to apply
#                                   (stops the app first, starts it after)
#   appliance.sh embeddings backfill [--collection <uid> | --uids <u,u…>] [--force]
#   appliance.sh embeddings status
#   appliance.sh taxonomy reconcile <uid…> | rebuild | status
#                                   Archivist's maintenance jobs (the CLIs
#                                   are not in the artifact; see
#                                   archivist-jobs.js)
#   appliance.sh backup [dir]       Postgres dump + Redis RDB in one tarball
#   appliance.sh restore <file>     put a backup back (backs up first)
#   appliance.sh upgrade [ref]      backup, build, dry run, migrate, restart
#                                   (default HEAD)
#   appliance.sh rollback           go back to the image before the upgrade
#   appliance.sh help               this text
#
# Settings: APPLIANCE_ENV_FILE (default ~/.config/relica-appliance/
# appliance.env), APPLIANCE_BACKUP_DIR (default ~/relica-appliance/backups).
#
# Every docker command names the appliance's own project and containers,
# never dev's `postgres`/`redis`, and nothing here reads the checkout's
# .env files (they hold dev's settings).

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
IMAGE=relica-appliance
PG=relica-appliance-postgres
REDIS=relica-appliance-redis
MIGRATE=/opt/systema-relica/bin/migrate.sh

export APPLIANCE_ENV_FILE="${APPLIANCE_ENV_FILE:-$HOME/.config/relica-appliance/appliance.env}"
BACKUP_DIR="${APPLIANCE_BACKUP_DIR:-$HOME/relica-appliance/backups}"

die() { echo "appliance: $*" >&2; exit 1; }

usage() {
  sed -n '/^#   appliance.sh init/,/^# appliance.env), APPLIANCE_BACKUP_DIR/p' "$0" | sed 's/^# \{0,1\}//'
}

WORKDIRS=()
remove_workdirs() {
  if [ "${#WORKDIRS[@]}" -gt 0 ]; then
    rm -rf "${WORKDIRS[@]}"
  fi
}
trap remove_workdirs EXIT
workdir() {
  local d
  d="$(mktemp -d)"
  WORKDIRS+=("$d")
  echo "$d"
}

need_env() {
  [ -f "$APPLIANCE_ENV_FILE" ] || die "no env file at $APPLIANCE_ENV_FILE (run: $0 init)"
}

setting() {
  # One value from the env file, without sourcing it.
  grep -E "^$1=" "$APPLIANCE_ENV_FILE" | tail -1 | cut -d= -f2- || true
}

port() {
  local p
  p="$(setting APPLIANCE_PORT)"
  echo "${p:-8204}"
}

compose() {
  need_env
  docker compose --env-file "$APPLIANCE_ENV_FILE" -f "$HERE/compose.yml" "$@"
}

image_exists() { docker image inspect "$1" >/dev/null 2>&1; }

redis_cli() {
  docker exec "$REDIS" redis-cli -a "$(setting REDIS_PASSWORD)" --no-auth-warning "$@"
}

cmd_init() {
  if [ -f "$APPLIANCE_ENV_FILE" ]; then
    echo "Env file already exists: $APPLIANCE_ENV_FILE"
    return
  fi
  mkdir -p "$(dirname "$APPLIANCE_ENV_FILE")"
  (
    umask 077
    sed \
      -e "s|^POSTGRES_PASSWORD=$|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
      -e "s|^REDIS_PASSWORD=$|REDIS_PASSWORD=$(openssl rand -hex 24)|" \
      -e "s|^JWT_SECRET=$|JWT_SECRET=$(openssl rand -hex 32)|" \
      "$HERE/appliance.env.example" > "$APPLIANCE_ENV_FILE"
  )
  echo "Wrote $APPLIANCE_ENV_FILE (mode 600) with fresh database and JWT secrets."
  echo "The AI keys in it (ANTHROPIC_API_KEY, OPENAI_API_KEY, TYPESAFE_API_KEY) are optional; README.md says what each adds."
}

head_sha() { git -C "$REPO" rev-parse --short HEAD; }

resolve_ref() {
  local ref="$1"
  if [[ "$ref" == origin/* ]]; then
    git -C "$REPO" fetch --quiet origin
  fi
  git -C "$REPO" rev-parse --verify --quiet --short "$ref^{commit}" || die "unknown ref: $ref"
}

describe_ref() {
  local ref="$1" branch
  if [ "$ref" = "HEAD" ]; then
    branch="$(git -C "$REPO" symbolic-ref --quiet --short HEAD || echo "detached")"
    echo "the checked-out commit (branch $branch)"
  else
    echo "$ref"
  fi
}

warn_if_uncommitted() {
  local sha="$1"
  [ "$sha" = "$(head_sha)" ] || return 0
  if [ -n "$(git -C "$REPO" status --porcelain --untracked-files=no)" ]; then
    echo "Note: the checkout has uncommitted changes. The image is built from commit $sha only, without them."
  fi
}

cmd_build() {
  need_env
  local ref="${1:-HEAD}" sha origin
  sha="$(resolve_ref "$ref")"
  git -C "$REPO" cat-file -e "$sha:docker/appliance/Dockerfile" 2>/dev/null \
    || die "$ref ($sha) has no docker/appliance/Dockerfile; build a ref that contains docker/appliance"
  warn_if_uncommitted "$sha"
  origin="http://localhost:$(port)"

  if image_exists "$IMAGE:$sha"; then
    echo "Image $IMAGE:$sha already exists."
    return
  fi
  echo "Building $IMAGE:$sha from $(describe_ref "$ref") for $origin"
  echo "(the whole workspace build; nothing else heavy should run meanwhile)"
  git -C "$REPO" archive --format=tar "$sha" \
    | docker build -f docker/appliance/Dockerfile \
        --build-arg "RELEASE_SHA=$sha" \
        --build-arg "RELEASE_ORIGIN=$origin" \
        --label "relica.appliance.origin=$origin" \
        -t "$IMAGE:$sha" -
  echo "Built $IMAGE:$sha. Start it with: $0 up $sha (or $0 upgrade for a running appliance)"
}

check_image() {
  local sha="$1" want have
  image_exists "$IMAGE:$sha" || die "no image $IMAGE:$sha (run: $0 build <ref>)"
  want="http://localhost:$(port)"
  have="$(docker image inspect --format '{{ index .Config.Labels "relica.appliance.origin" }}' "$IMAGE:$sha")"
  [ "$have" = "$want" ] || die "$IMAGE:$sha was built for $have, but APPLIANCE_PORT gives $want; rebuild"
}

make_current() {
  local sha="$1"
  check_image "$sha"
  if image_exists "$IMAGE:current"; then
    docker tag "$IMAGE:current" "$IMAGE:previous"
  fi
  docker tag "$IMAGE:$sha" "$IMAGE:current"
}

record_baseline() {
  local knows=0
  docker run --rm --entrypoint grep "$IMAGE:current" -q -e --baseline-if-fresh "$MIGRATE" \
    </dev/null || knows=$?
  case "$knows" in
    0)
      compose run --rm --no-TTY app "$MIGRATE" --baseline-if-fresh </dev/null \
        || die "could not check the database's migration record; the app was not started"
      ;;
    1) echo "This image's migrate.sh predates the automatic migration baseline; skipping it." ;;
    *) die "could not read $IMAGE:current (docker exited $knows)" ;;
  esac
}

cmd_up() {
  need_env
  local head
  if [ -n "${1:-}" ]; then
    make_current "$1"
  elif ! image_exists "$IMAGE:current"; then
    head="$(head_sha 2>/dev/null || true)"
    if [ -z "$head" ] || ! image_exists "$IMAGE:$head"; then
      die "no image to start (run: $0 build, then $0 up)"
    fi
    make_current "$head"
  fi
  record_baseline
  compose up -d
  echo "Starting at http://localhost:$(port) ($(current_sha)). Follow with: $0 logs"
}

running_sha() {
  docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \
    relica-appliance-app 2>/dev/null || current_sha
}

current_sha() {
  docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \
    "$IMAGE:current" 2>/dev/null || echo "none"
}

cmd_status() {
  compose ps
  echo
  echo "Running: $(running_sha)   ($IMAGE:current = $(current_sha))"
  if docker exec relica-appliance-app true 2>/dev/null; then
    docker exec relica-appliance-app pm2 status --no-color 2>/dev/null \
      || echo "  (pm2 not answering)"
    if curl -fsS "http://localhost:$(port)/health" >/dev/null; then
      echo "Health: OK"
    else
      echo "Health: no answer"
    fi
  fi
}

cmd_migrate() {
  need_env
  case "${1:-}" in
    --list|--dry-run|--mark-applied|--baseline-if-fresh)
      compose run --rm --no-TTY app "$MIGRATE" "$@" </dev/null
      ;;
    "")
      echo "Stopping the app while migrations run."
      compose stop app
      if compose run --rm --no-TTY app "$MIGRATE" </dev/null; then
        compose up -d app
      else
        die "a migration failed; the app is left stopped. Restore the last backup ($0 restore …) or fix and rerun."
      fi
      ;;
    *) die "migrate takes --list, --dry-run, --mark-applied …, --baseline-if-fresh or nothing" ;;
  esac
}

cmd_backup() {
  need_env
  local dir="${1:-$BACKUP_DIR}" stamp work out last
  docker exec "$PG" true 2>/dev/null || die "$PG is not running ($0 up)"
  mkdir -p "$dir"
  stamp="$(date +%Y%m%d_%H%M%S)"
  work="$(workdir)"

  echo "Dumping Postgres…"
  docker exec "$PG" pg_dump -U postgres -d postgres --clean --if-exists | gzip > "$work/postgres.sql.gz"

  echo "Saving Redis…"
  last="$(redis_cli LASTSAVE)"
  redis_cli BGSAVE >/dev/null
  for _ in $(seq 120); do
    [ "$(redis_cli LASTSAVE)" != "$last" ] && break
    sleep 1
  done
  [ "$(redis_cli LASTSAVE)" != "$last" ] || die "Redis BGSAVE did not finish in 2 minutes"
  docker cp "$REDIS:/data/dump.rdb" "$work/dump.rdb" >/dev/null

  printf 'image=%s\ncreated=%s\n' "$(current_sha)" "$stamp" > "$work/MANIFEST"
  out="$dir/relica-appliance_${stamp}.tar.gz"
  tar -czf "$out" -C "$work" MANIFEST postgres.sql.gz dump.rdb
  echo "Backup: $out ($(du -h "$out" | cut -f1))"
}

cmd_restore() {
  need_env
  local file="${1:-}" work
  [ -f "$file" ] || die "restore needs a backup file"
  if [ "${2:-}" != "--yes" ]; then
    read -r -p "Replace the appliance's data with $file? (a backup of the current data is taken first) [y/N] " ok || ok=""
    [ "$ok" = "y" ] || die "cancelled"
  fi
  work="$(workdir)"
  tar -xzf "$file" -C "$work"
  if [ ! -f "$work/postgres.sql.gz" ] || [ ! -f "$work/dump.rdb" ]; then
    die "$file is not an appliance backup"
  fi

  cmd_backup
  compose stop app

  echo "Restoring Postgres…"
  gunzip -c "$work/postgres.sql.gz" \
    | docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres >/dev/null

  echo "Restoring Redis…"
  compose stop redis
  docker cp "$work/dump.rdb" "$REDIS:/data/dump.rdb" >/dev/null
  compose start redis

  compose up -d app
  echo "Restored $file ($(grep '^image=' "$work/MANIFEST" | cut -d= -f2) was running when it was taken)."
}

cmd_upgrade() {
  need_env
  local ref="${1:-HEAD}" sha running ok
  sha="$(resolve_ref "$ref")"
  running="$(running_sha)"
  [ "$sha" != "$running" ] || { echo "Already running $sha."; return; }

  cmd_backup
  cmd_build "$sha"
  check_image "$sha"
  echo "Dry run of the migrations $sha brings:"
  APPLIANCE_TAG="$sha" cmd_migrate --dry-run
  read -r -p "Apply them and restart on $sha? [y/N] " ok || ok=""
  [ "$ok" = "y" ] || die "cancelled; still running $running ($IMAGE:$sha is built, nothing changed)"

  # Only now does $sha become current: migrate runs it, then up starts it.
  make_current "$sha"
  cmd_migrate
  compose up -d
  echo "Upgraded $running -> $sha. If something is wrong: $0 rollback (and restore the backup if a migration ran)."
}

cmd_rollback() {
  need_env
  image_exists "$IMAGE:previous" || die "no previous image"
  docker tag "$IMAGE:previous" "$IMAGE:current"
  compose up -d
  echo "Back on $(current_sha). Migrations are not undone: restore the pre-upgrade backup if one ran."
}

case "${1:-}" in
  init)     shift; cmd_init "$@" ;;
  build)    shift; cmd_build "$@" ;;
  up)       shift; cmd_up "$@" ;;
  down)     compose down ;;
  status)   cmd_status ;;
  logs)     shift; compose logs -f --tail 200 "$@" ;;
  psql)     docker exec -it "$PG" psql -U postgres -d postgres ;;
  migrate)  shift; cmd_migrate "$@" ;;
  taxonomy|embeddings)
            docker exec -i -w /opt/systema-relica/current relica-appliance-app \
              node - "$@" < "$HERE/archivist-jobs.js" ;;
  backup)   shift; cmd_backup "$@" ;;
  restore)  shift; cmd_restore "$@" ;;
  upgrade)  shift; cmd_upgrade "$@" ;;
  rollback) cmd_rollback ;;
  help|-h|--help) usage ;;
  *)        usage >&2; exit 1 ;;
esac
