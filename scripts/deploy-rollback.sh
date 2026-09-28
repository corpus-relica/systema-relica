#!/bin/bash

# =============================================================================
# DEPLOY ROLLBACK - Flip /opt/systema-relica/current to a prior release
# =============================================================================
# Single-symlink-flip rollback. By default, rolls back to the release
# recorded in the current release's .previous file. An explicit SHA can be
# passed as an argument to jump to any retained release directory.
#
# Usage:
#   ./deploy-rollback.sh                     # roll back to .previous
#   ./deploy-rollback.sh abc1234             # roll back to a specific SHA
#
# Retained releases live at /opt/systema-relica-release-<sha>/. List them
# with:
#   ls -1dt /opt/systema-relica-release-*

set -euo pipefail

DEPLOY_ROOT="/opt/systema-relica"
CURRENT_LINK="$DEPLOY_ROOT/current"

TARGET_SHA="${1:-}"

if [ ! -L "$CURRENT_LINK" ]; then
  echo "Error: $CURRENT_LINK is not a symlink — nothing to roll back from." >&2
  exit 1
fi

CURRENT_TARGET=$(readlink -f "$CURRENT_LINK")

# Resolve target SHA
if [ -z "$TARGET_SHA" ]; then
  PREVIOUS_FILE="$CURRENT_TARGET/.previous"
  if [ ! -f "$PREVIOUS_FILE" ]; then
    echo "Error: no .previous file in current release ($CURRENT_TARGET)." >&2
    echo "       Pass an explicit SHA: $0 <sha>" >&2
    exit 1
  fi
  TARGET_SHA=$(cat "$PREVIOUS_FILE" | tr -d '[:space:]')
  if [ -z "$TARGET_SHA" ]; then
    echo "Error: .previous is empty — current release has no prior to roll back to." >&2
    echo "       Pass an explicit SHA: $0 <sha>" >&2
    exit 1
  fi
fi

TARGET_DIR="/opt/systema-relica-release-$TARGET_SHA"
if [ ! -d "$TARGET_DIR" ]; then
  echo "Error: target release dir does not exist: $TARGET_DIR" >&2
  echo "       Available releases:" >&2
  ls -1dt /opt/systema-relica-release-* 2>/dev/null | sed 's/^/         /' >&2
  exit 1
fi

echo "==========================================================================="
echo "Systema Relica - Rollback"
echo "==========================================================================="
echo "  From:  $CURRENT_TARGET"
echo "  To:    $TARGET_DIR"
echo "  Time:  $(date)"
echo ""

# =============================================================================
# Flip symlink
# =============================================================================

echo ">> Flipping current symlink"
ln -sfn "$TARGET_DIR" "$CURRENT_LINK"
echo "  $CURRENT_LINK -> $(readlink "$CURRENT_LINK")"
echo ""

# =============================================================================
# Re-point PM2 at the rolled-back release
# =============================================================================
# Same rationale as deploy-cd-artifact.sh: `pm2 reload` does not update the
# cwd or script path of already-running processes, so flipping the symlink
# alone leaves PM2 pinned to the release we're rolling AWAY from. We have
# to delete and re-start the systema-relica apps by name. Unrelated PM2
# apps on the droplet are left alone.

SR_APPS=(archivist clarity2 aperture shutter prism portal nous)

echo ">> Re-pointing PM2 at the rolled-back release"
cd "$CURRENT_LINK"

for app in "${SR_APPS[@]}"; do
  if pm2 describe "$app" >/dev/null 2>&1; then
    echo "  delete $app"
    pm2 delete "$app" >/dev/null
  fi
done

# Same NOUS interpreter as deploy-cd-artifact.sh (#1093). The venv holds the
# newest release's requirements; a rollback across a requirements change may
# need a manual pip install.
if [ -x "$DEPLOY_ROOT/shared/nous-venv/bin/python" ]; then
  export NOUS_PYTHON="$DEPLOY_ROOT/shared/nous-venv/bin/python"
fi

echo "  start ecosystem.config.js from $CURRENT_LINK"
pm2 start ecosystem.config.js

pm2 save
echo ""

# =============================================================================
# Health check
# =============================================================================

echo ">> Health check"
sleep 5
pm2 status

ONLINE=$(pm2 jlist 2>/dev/null | python3 -c "
import sys, json
try:
    procs = json.load(sys.stdin)
    online = sum(1 for p in procs if p.get('pm2_env', {}).get('status') == 'online')
    total = len(procs)
    print(f'{online}/{total}')
except:
    print('unknown')
" 2>/dev/null || echo "unknown")

echo ""
echo "==========================================================================="
echo "Rollback complete"
echo ""
echo "  Services: $ONLINE online"
echo "  Time:     $(date)"
echo "==========================================================================="
