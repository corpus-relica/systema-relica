#!/bin/bash

# =============================================================================
# VERIFY DROPLET - Health check for a provisioned Systema Relica droplet
# =============================================================================
# SSHs into a droplet and verifies all required software and configuration.
#
# Usage:
#   ./scripts/verify-droplet.sh <host-ip>
#   ./scripts/verify-droplet.sh 192.168.1.100

set -e

DEPLOY_DIR="/opt/systema-relica"

# =============================================================================
# Parse arguments
# =============================================================================

HOST="$1"

if [ -z "$HOST" ]; then
  echo "Usage: $0 <host-ip>"
  echo ""
  echo "Example: $0 192.168.1.100"
  exit 1
fi

# =============================================================================
# Helpers
# =============================================================================

PASS=0
FAIL=0
WARN=0

check() {
  local label="$1"
  local cmd="$2"
  local result

  printf "  %-35s" "$label"
  if result=$(ssh -o ConnectTimeout=10 "root@$HOST" "$cmd" 2>&1); then
    echo "PASS  ($result)"
    PASS=$((PASS + 1))
  else
    echo "FAIL"
    FAIL=$((FAIL + 1))
  fi
}

check_warn() {
  local label="$1"
  local cmd="$2"
  local result

  printf "  %-35s" "$label"
  if result=$(ssh -o ConnectTimeout=10 "root@$HOST" "$cmd" 2>&1); then
    echo "PASS  ($result)"
    PASS=$((PASS + 1))
  else
    echo "WARN  (optional)"
    WARN=$((WARN + 1))
  fi
}

# =============================================================================
# Run checks
# =============================================================================

echo "==========================================================================="
echo "Verifying droplet: $HOST"
echo "==========================================================================="
echo ""

# --- SSH Connectivity ---
echo "Connectivity:"
printf "  %-35s" "SSH access"
if ssh -o ConnectTimeout=10 "root@$HOST" "echo ok" &>/dev/null; then
  echo "PASS"
  PASS=$((PASS + 1))
else
  echo "FAIL - Cannot connect"
  echo ""
  echo "Cannot reach droplet. Aborting."
  exit 1
fi
echo ""

# --- Software Versions ---
echo "Software:"
check "Node.js" "node --version 2>/dev/null | tr -d 'v'"
check "npm" "npm --version 2>/dev/null"
check "Yarn" "yarn --version 2>/dev/null"
check "Python 3" "python3 --version 2>/dev/null | awk '{print \$2}'"
check "pip3" "pip3 --version 2>/dev/null | awk '{print \$2}'"
check "PM2" "pm2 --version 2>/dev/null"
check "Git" "git --version 2>/dev/null | awk '{print \$3}'"
check "Docker" "docker --version 2>/dev/null | awk '{print \$3}' | tr -d ','"
check "Docker Compose" "docker compose version --short 2>/dev/null"
echo ""

# --- Services ---
echo "Services:"
check "Docker daemon running" "systemctl is-active docker 2>/dev/null"
check "PM2 startup configured" "systemctl is-enabled pm2-root 2>/dev/null || ls /etc/systemd/system/pm2-root.service &>/dev/null && echo 'configured'"
echo ""

# --- Firewall ---
echo "Firewall:"
check "UFW active" "ufw status 2>/dev/null | head -1 | grep -q 'active' && echo 'active'"
check "SSH (22) allowed" "ufw status 2>/dev/null | grep '22/tcp' | grep -q 'ALLOW' && echo 'allowed'"
check "HTTP (80) allowed" "ufw status 2>/dev/null | grep '80/tcp' | grep -q 'ALLOW' && echo 'allowed'"
check "HTTPS (443) allowed" "ufw status 2>/dev/null | grep '443/tcp' | grep -q 'ALLOW' && echo 'allowed'"
echo ""

# --- Deploy Directory ---
echo "Deploy directory:"
check "Deploy dir exists" "test -d '$DEPLOY_DIR' && echo 'present'"
check_warn "Repo cloned (via CD)" "test -d '$DEPLOY_DIR/.git' && echo 'present'"
check_warn "node_modules (via CD)" "test -d '$DEPLOY_DIR/node_modules' && echo 'present'"
check_warn ".env.stage exists" "test -f '$DEPLOY_DIR/.env.stage' && echo 'present'"
echo ""

# --- Disk & Memory ---
echo "Resources:"
check "Disk space" "df -h / 2>/dev/null | tail -1 | awk '{print \$4 \" available\"}'"
check "Memory" "free -h 2>/dev/null | grep Mem | awk '{print \$2 \" total, \" \$7 \" available\"}'"
echo ""

# =============================================================================
# Summary
# =============================================================================

echo "==========================================================================="
TOTAL=$((PASS + FAIL + WARN))
echo "Results: $PASS passed, $FAIL failed, $WARN warnings (of $TOTAL checks)"
echo ""

if [ "$FAIL" -eq 0 ]; then
  echo "Droplet is ready for deployment!"
else
  echo "Droplet has issues that need attention."
  echo "Re-run provisioning: ./scripts/provision-droplet.sh $HOST"
fi
echo "==========================================================================="

exit "$FAIL"
