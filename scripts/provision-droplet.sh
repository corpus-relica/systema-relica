#!/bin/bash

# =============================================================================
# PROVISION DROPLET - Configure a bare droplet for Systema Relica deployment
# =============================================================================
# SSHs into a droplet and installs all required software, configures firewall,
# and sets up PM2 for process management. Repo cloning and deployment are
# handled by the GitHub Actions CD pipeline (issue #451).
#
# Prerequisites:
#   - Droplet exists and is accessible via SSH (root)
#   - SSH key configured for access
#
# Usage:
#   ./scripts/provision-droplet.sh <host-ip> [options]
#   ./scripts/provision-droplet.sh 192.168.1.100
#
# Options:
#   --dry-run          Show commands without executing

set -e

# =============================================================================
# Configuration
# =============================================================================

DEPLOY_DIR="/opt/systema-relica"

# =============================================================================
# Parse arguments
# =============================================================================

HOST=""
DRY_RUN=false

while [[ $# -gt 0 ]]; do
  case $1 in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      echo "Usage: $0 <host-ip> [options]"
      echo ""
      echo "Options:"
      echo "  --dry-run          Show commands without executing"
      echo ""
      echo "Examples:"
      echo "  $0 192.168.1.100"
      echo "  $0 192.168.1.100 --dry-run"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1"
      exit 1
      ;;
    *)
      HOST="$1"
      shift
      ;;
  esac
done

if [ -z "$HOST" ]; then
  echo "Error: Host IP required"
  echo "Usage: $0 <host-ip> [options]"
  exit 1
fi

# =============================================================================
# Helpers
# =============================================================================

run_remote() {
  if [ "$DRY_RUN" = true ]; then
    echo "[DRY RUN] ssh root@$HOST: $1"
  else
    ssh -o StrictHostKeyChecking=accept-new "root@$HOST" "$1"
  fi
}

echo "==========================================================================="
echo "Provisioning droplet: $HOST"
echo "  Deploy dir: $DEPLOY_DIR"
echo "==========================================================================="
echo ""

# =============================================================================
# Test SSH connectivity
# =============================================================================

echo "Testing SSH connectivity..."
if [ "$DRY_RUN" = false ]; then
  if ! ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 "root@$HOST" "echo 'SSH OK'" 2>/dev/null; then
    echo "Error: Cannot SSH into root@$HOST"
    echo "Check that:"
    echo "  - The droplet is running"
    echo "  - Your SSH key is configured"
    echo "  - The IP address is correct"
    exit 1
  fi
fi
echo "  OK"
echo ""

# =============================================================================
# System updates
# =============================================================================

echo "Updating system packages..."
run_remote "export DEBIAN_FRONTEND=noninteractive && apt-get update -qq && apt-get upgrade -y -qq"
echo "  Done"
echo ""

# =============================================================================
# Install essential packages
# =============================================================================

echo "Installing essential packages..."
run_remote "export DEBIAN_FRONTEND=noninteractive && apt-get install -y -qq \
  curl \
  wget \
  git \
  build-essential \
  ca-certificates \
  gnupg \
  lsb-release \
  software-properties-common \
  unzip"
echo "  Done"
echo ""

# =============================================================================
# Install Node.js 22 LTS (via NodeSource)
# =============================================================================

echo "Installing Node.js 22 LTS..."
run_remote "curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && \
  apt-get install -y -qq nodejs"
echo "  Verifying..."
run_remote "node --version && npm --version"
echo ""

# =============================================================================
# Install Yarn (via corepack)
# =============================================================================

echo "Installing Yarn via corepack..."
run_remote "corepack enable && corepack prepare yarn@stable --activate"
echo "  Verifying..."
run_remote "yarn --version"
echo ""

# =============================================================================
# Install Python 3 + pip
# =============================================================================

echo "Installing Python 3..."
run_remote "export DEBIAN_FRONTEND=noninteractive && apt-get install -y -qq \
  python3 \
  python3-pip \
  python3-venv"
echo "  Verifying..."
run_remote "python3 --version && pip3 --version"
echo ""

# =============================================================================
# Install PM2
# =============================================================================

echo "Installing PM2..."
run_remote "npm install -g pm2"
echo "  Verifying..."
run_remote "pm2 --version"
echo ""

# =============================================================================
# Install Docker CE + Compose plugin
# =============================================================================

echo "Installing Docker CE..."
run_remote "
  # Remove any old Docker packages
  for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
    apt-get remove -y \$pkg 2>/dev/null || true
  done

  # Add Docker GPG key
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc

  # Add Docker repository
  echo \"deb [arch=\$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \$(. /etc/os-release && echo \"\$VERSION_CODENAME\") stable\" | tee /etc/apt/sources.list.d/docker.list > /dev/null

  # Install Docker
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

  # Enable and start Docker
  systemctl enable docker
  systemctl start docker
"
echo "  Verifying..."
run_remote "docker --version && docker compose version"
echo ""

# =============================================================================
# Configure UFW firewall
# =============================================================================

echo "Configuring UFW firewall..."
run_remote "
  # Reset UFW to defaults
  ufw --force reset

  # Default policies
  ufw default deny incoming
  ufw default allow outgoing

  # Allow SSH
  ufw allow 22/tcp

  # Allow HTTP and HTTPS (for nginx in future)
  ufw allow 80/tcp
  ufw allow 443/tcp

  # Enable firewall
  ufw --force enable
"
echo "  Verifying..."
run_remote "ufw status verbose"
echo ""

# =============================================================================
# Create deploy directory
# =============================================================================

echo "Creating deploy directory..."
run_remote "mkdir -p '$DEPLOY_DIR'"
echo "  Done"
echo ""

# =============================================================================
# Configure PM2 startup
# =============================================================================

echo "Configuring PM2 startup..."
run_remote "pm2 startup systemd -u root --hp /root | tail -1"
run_remote "pm2 save"
echo "  Done"
echo ""

# =============================================================================
# Summary
# =============================================================================

echo "==========================================================================="
echo "Provisioning complete!"
echo ""
echo "  Host:     $HOST"
echo "  Deploy:   $DEPLOY_DIR"
echo ""
echo "Installed:"
run_remote "echo \"  Node.js:  \$(node --version)\" && \
  echo \"  Yarn:     \$(yarn --version)\" && \
  echo \"  Python:   \$(python3 --version 2>&1 | awk '{print \$2}')\" && \
  echo \"  PM2:      \$(pm2 --version)\" && \
  echo \"  Docker:   \$(docker --version | awk '{print \$3}' | tr -d ',')\" && \
  echo \"  Compose:  \$(docker compose version --short)\""
echo ""
echo "Next steps:"
echo "  1. Verify the setup:"
echo "     ./scripts/verify-droplet.sh $HOST"
echo ""
echo "  2. Set up GitHub Actions CD pipeline (issue #451)"
echo "     - CD will handle repo clone, build, and deployment"
echo ""
echo "  3. (Optional) Set up nginx + SSL (issue #449)"
echo "==========================================================================="
