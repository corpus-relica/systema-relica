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
# Reload PM2
# =============================================================================

echo ">> Reloading PM2"
cd "$CURRENT_LINK"
pm2 reload ecosystem.config.js --update-env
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
