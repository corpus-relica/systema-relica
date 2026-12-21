#!/bin/bash

# =============================================================================
# APPLIANCE PROBE - run appliance.sh against a stand-in docker and check it
# =============================================================================
# Copies appliance.sh into a throwaway git repository and puts a fake `docker`
# first on PATH: it records every call and keeps its images in a file, so no
# image is built, no container starts and no real appliance is touched. Needs
# git, bash and node, with the repository's dependencies installed (the init
# check runs Shutter's own JWT_SECRET check on the secret init writes).
#
# Usage: docker/appliance/appliance-probe.sh
# Prints one line per check, then "appliance probe: ok"; exits 1 otherwise.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fail() {
  echo "appliance probe: FAILED: $*" >&2
  exit 1
}

REPO="$WORK/repo"
STATE="$WORK/docker-state"
mkdir -p "$REPO/docker/appliance" "$WORK/bin" "$STATE"
cp "$HERE/appliance.sh" "$HERE/compose.yml" "$HERE/appliance.env.example" "$REPO/docker/appliance/"
echo "FROM scratch" > "$REPO/docker/appliance/Dockerfile"
echo "first" > "$REPO/file.txt"
git -C "$REPO" init --quiet
git -C "$REPO" -c user.name=probe -c user.email=probe@example.invalid add -A
git -C "$REPO" -c user.name=probe -c user.email=probe@example.invalid commit --quiet -m first

cat > "$WORK/bin/docker" <<'STUB'
#!/bin/bash
set -u
STATE="$PROBE_STATE"
echo "$*" >> "$STATE/calls"
revision_of() { grep -E "^$1 " "$STATE/images" 2>/dev/null | tail -1 | cut -d' ' -f2; }
has_image() { [ -n "$(revision_of "$1")" ]; }
last="${!#}"
case "$1" in
  image)
    has_image "$last" || exit 1
    case "$*" in
      *relica.appliance.origin*) echo "http://localhost:8204" ;;
      *revision*) revision_of "$last" ;;
    esac
    ;;
  build)
    cat > /dev/null
    tag="" sha=""
    while [ "$#" -gt 0 ]; do
      case "$1" in
        -t) tag="$2"; shift ;;
        --build-arg) case "$2" in RELEASE_SHA=*) sha="${2#RELEASE_SHA=}" ;; esac; shift ;;
      esac
      shift
    done
    echo "$tag $sha" >> "$STATE/images"
    ;;
  tag)
    has_image "$2" || exit 1
    echo "$3 $(revision_of "$2")" >> "$STATE/images"
    ;;
  inspect)
    [ -f "$STATE/running" ] || exit 1
    cat "$STATE/running"
    ;;
  run)
    case "$*" in
      *--entrypoint\ grep*) exit "$(cat "$STATE/knows-baseline" 2>/dev/null || echo 0)" ;;
    esac
    ;;
  compose)
    case "$*" in
      *--baseline-if-fresh*) exit "$(cat "$STATE/baseline-exit" 2>/dev/null || echo 0)" ;;
    esac
    ;;
esac
exit 0
STUB
chmod +x "$WORK/bin/docker"

export PATH="$WORK/bin:$PATH" PROBE_STATE="$STATE"
export APPLIANCE_ENV_FILE="$WORK/appliance.env"
cp "$HERE/appliance.env.example" "$APPLIANCE_ENV_FILE"
APPLIANCE="$REPO/docker/appliance/appliance.sh"

commit() {
  echo "$1" > "$REPO/file.txt"
  git -C "$REPO" -c user.name=probe -c user.email=probe@example.invalid commit --quiet -am "$1"
  git -C "$REPO" rev-parse --short HEAD
}

reset_state() {
  rm -f "$STATE"/*
}

built() { grep -q "^build .*RELEASE_SHA=$1 " "$STATE/calls"; }

first="$(git -C "$REPO" rev-parse --short HEAD)"
second="$(commit second)"

reset_state
out="$(bash "$APPLIANCE" build 2>&1)" || fail "build with no ref: $out"
built "$second" || fail "build with no ref did not build HEAD ($second): $(cat "$STATE/calls")"
[[ "$out" == *"the checked-out commit"* ]] || fail "build with no ref does not say it builds the checked-out commit: $out"
[[ "$out" != *"uncommitted"* ]] || fail "build warned about uncommitted changes on a clean checkout: $out"
echo "build defaults to HEAD: ok"

reset_state
out="$(bash "$APPLIANCE" build "$first" 2>&1)" || fail "build $first: $out"
built "$first" || fail "build $first built something else: $(cat "$STATE/calls")"
echo "build takes a named ref: ok"

reset_state
third="$(commit third)"
echo "edited" > "$REPO/file.txt"
out="$(bash "$APPLIANCE" build 2>&1)" || fail "build with uncommitted changes: $out"
[[ "$out" == *"uncommitted changes"*"$third"* ]] || fail "build with uncommitted changes did not warn: $out"
built "$third" || fail "build with uncommitted changes did not build $third"
git -C "$REPO" checkout --quiet -- file.txt
echo "uncommitted changes warn and build: ok"

reset_state
echo "$third" > "$STATE/running"
out="$(bash "$APPLIANCE" upgrade 2>&1)" || fail "upgrade with no ref: $out"
[[ "$out" == *"Already running $third."* ]] || fail "upgrade with no ref did not resolve HEAD ($third): $out"
echo "upgrade defaults to HEAD: ok"

line_of() { grep -n -e "$1" "$STATE/calls" | head -1 | cut -d: -f1; }
started() { grep -q "^compose .* up -d" "$STATE/calls"; }
image_of_head() { echo "relica-appliance:$third $third" > "$STATE/images"; }

reset_state
if out="$(bash "$APPLIANCE" up 2>&1)"; then fail "up with no image at all started: $out"; fi
[[ "$out" == *"no image to start"* ]] || fail "up with no image at all: $out"
started && fail "up with no image at all ran compose up"
reset_state
image_of_head
out="$(bash "$APPLIANCE" up 2>&1)" || fail "up without a sha: $out"
grep -q "^tag relica-appliance:$third relica-appliance:current$" "$STATE/calls" ||
  fail "up without a sha did not make HEAD's image ($third) current: $(cat "$STATE/calls")"
started || fail "up without a sha did not run compose up -d"
echo "up without a sha: ok"

baseline_line="$(line_of " run --rm --no-TTY app .*migrate.sh --baseline-if-fresh")"
up_line="$(line_of " up -d")"
[ -n "$baseline_line" ] || fail "up did not run migrate.sh --baseline-if-fresh: $(cat "$STATE/calls")"
[ "$baseline_line" -lt "$up_line" ] || fail "up ran compose up -d before the baseline"
echo "baseline before up: ok"

reset_state
image_of_head
echo 1 > "$STATE/baseline-exit"
if out="$(bash "$APPLIANCE" up 2>&1)"; then fail "up went on after a failed baseline: $out"; fi
started && fail "up ran compose up -d after a failed baseline"
echo "failed baseline stops up: ok"

reset_state
image_of_head
echo 1 > "$STATE/knows-baseline"
out="$(bash "$APPLIANCE" up 2>&1)" || fail "up on an image without the baseline mode: $out"
[[ "$out" == *"predates the automatic migration baseline"* ]] || fail "up on an older image did not say it skips: $out"
grep -q "migrate.sh --baseline-if-fresh" <(grep "^compose" "$STATE/calls") &&
  fail "up ran the baseline on an image whose migrate.sh lacks it"
started || fail "up on an older image did not start it"
echo "old image skips baseline: ok"

reset_state
image_of_head
echo 125 > "$STATE/knows-baseline"
if out="$(bash "$APPLIANCE" up 2>&1)"; then fail "up went on when docker could not read the image: $out"; fi
started && fail "up ran compose up -d when docker could not read the image"
echo "docker error stops up: ok"

REAL_REPO="$(cd "$HERE/../.." && pwd)"
SHUTTER="$REAL_REPO/packages/shutter"
TS_NODE="$SHUTTER/node_modules/.bin/ts-node"
[ -x "$TS_NODE" ] || TS_NODE="$REAL_REPO/node_modules/.bin/ts-node"
[ -x "$TS_NODE" ] || fail "no ts-node: install the repository's dependencies (yarn install)"
INIT_ENV="$WORK/init/appliance.env"
out="$(APPLIANCE_ENV_FILE="$INIT_ENV" bash "$APPLIANCE" init 2>&1)" || fail "init: $out"
[ "$(stat -c %a "$INIT_ENV")" = 600 ] || fail "init wrote $INIT_ENV with mode $(stat -c %a "$INIT_ENV"), not 600"
out="$(bash -c '. "$1"; check_deploy_secrets "$2"' _ "$REAL_REPO/scripts/lib/deploy-secrets.sh" "$INIT_ENV")" ||
  fail "init wrote secrets the deploy check refuses: $out"
verdict="$(
  set -a
  # shellcheck source=/dev/null
  . "$INIT_ENV"
  set +a
  cd "$SHUTTER"
  NODE_OPTIONS=--max-old-space-size=512 "$TS_NODE" -T -e '
    const shutter = require("../../ecosystem.config.js").apps.find((app) => app.name === "shutter").env;
    const { jwtSecretFrom } = require("./src/auth/jwt-secret");
    const accepted = jwtSecretFrom(shutter, () => { throw new Error("warned"); });
    process.stdout.write(shutter.NODE_ENV === "production" && accepted === process.env.JWT_SECRET ? "accepted" : "changed");
  ' 2>&1
)" || fail "Shutter refuses the JWT_SECRET init writes: $verdict"
[ "$verdict" = "accepted" ] || fail "Shutter under the appliance's ecosystem did not take init's JWT_SECRET: $verdict"
echo "init writes secrets Shutter and the deploy check accept: ok"

echo "appliance probe: ok"
