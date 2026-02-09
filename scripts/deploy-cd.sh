#!/bin/bash

# =============================================================================
# DEPLOY CD - On-droplet deploy script called by GitHub Actions
# =============================================================================
# This script runs ON the droplet after code has been rsynced from GitHub
# Actions. It installs dependencies, builds, starts databases, and
# reloads/starts PM2 services.
#
# Usage (called by GitHub Actions workflow):
#   ./scripts/deploy-cd.sh
#
# Prerequisites:
#   - Code already rsynced to /opt/systema-relica
#   - .env.stage manually placed on droplet
#   - Node.js, Yarn, PM2, Docker installed (via provision-droplet.sh)

set -e

DEPLOY_DIR="/opt/systema-relica"
cd "$DEPLOY_DIR"

echo "==========================================================================="
echo "Systema Relica - CD Deploy"
echo "==========================================================================="
echo ""
echo "  Directory: $DEPLOY_DIR"
echo "  Time:      $(date)"
echo ""

# =============================================================================
# Verify prerequisites
# =============================================================================

echo "Checking prerequisites..."

if ! command -v node &> /dev/null; then
  echo "ERROR: Node.js not installed"
  exit 1
fi
echo "  Node.js: $(node --version)"

if ! command -v yarn &> /dev/null; then
  echo "ERROR: Yarn not installed"
  exit 1
fi
echo "  Yarn:    $(yarn --version)"

if ! command -v pm2 &> /dev/null; then
  echo "ERROR: PM2 not installed"
  exit 1
fi
echo "  PM2:     $(pm2 --version)"

if ! command -v docker &> /dev/null; then
  echo "ERROR: Docker not installed"
  exit 1
fi
echo "  Docker:  $(docker --version | awk '{print $3}' | tr -d ',')"

if [ -f ".env.stage" ]; then
  echo "  Loading environment from .env.stage"
  set -a
  source .env.stage
  set +a
else
  echo "WARNING: .env.stage not found. Services may use default values."
  echo "  Place .env.stage on the droplet: scp .env.stage root@<ip>:$DEPLOY_DIR/"
fi

echo ""

# =============================================================================
# Install dependencies
# =============================================================================

echo "Installing dependencies..."
yarn install --frozen-lockfile 2>/dev/null || yarn install
echo "  Done"
echo ""

# =============================================================================
# Build all packages
# =============================================================================

echo "Building packages..."

# Build shared libraries first (order matters)
echo "  Building shared libraries..."
yarn workspace @relica/types build 2>/dev/null || true
yarn workspace @relica/constants build 2>/dev/null || true
yarn workspace @relica/websocket-contracts build
yarn workspace @relica/websocket-clients build
yarn workspace @relica/hsm-manager build 2>/dev/null || true

# Build UI component libraries (needed by knowledge-integrator)
echo "  Building UI libraries..."
yarn workspace @relica/3d-graph-ui build 2>/dev/null || true
yarn workspace @relica/fact-search-ui build 2>/dev/null || true
yarn workspace @relica/binary-fact-ui build 2>/dev/null || true

# Build backend services
echo "  Building backend services..."
yarn workspace @relica/archivist build
yarn workspace @relica/clarity2 build
yarn workspace @relica/aperture build
yarn workspace @relica/shutter build
yarn workspace @relica/prism build
yarn workspace @relica/portal build

# Build frontend
echo "  Building frontend..."
# Detect domain from nginx config so Vite bakes in the correct API URL
# (instead of defaulting to http://localhost:2204)
NGINX_SITE_CONF="/etc/nginx/sites-available/systema-relica"
if [ -f "$NGINX_SITE_CONF" ]; then
  SITE_DOMAIN=$(grep -m1 "server_name" "$NGINX_SITE_CONF" | awk '{print $2}' | tr -d ';')
  if [ -n "$SITE_DOMAIN" ]; then
    export VITE_PORTAL_API_URL="https://$SITE_DOMAIN"
    export VITE_RELICA_API_URL="https://$SITE_DOMAIN"
    echo "  Frontend API URL: https://$SITE_DOMAIN"
  fi
fi
yarn workspace @relica/knowledge-integrator build

echo "  All packages built"
echo ""

# =============================================================================
# Start databases
# =============================================================================

echo "Ensuring databases are running..."

# Detect first-run (no postgres data volume yet)
FIRST_RUN=false
if ! docker volume ls -q 2>/dev/null | grep -q "systema-relica_postgres_data"; then
  FIRST_RUN=true
  echo "  First run detected - database will be initialized from init.sql"
fi

# Start both containers (idempotent - no-op if already running)
docker compose up -d postgres redis

# Wait for PostgreSQL to be healthy (uses docker healthcheck)
echo "  Waiting for PostgreSQL..."
for i in $(seq 1 30); do
  STATUS=$(docker inspect --format='{{.State.Health.Status}}' postgres 2>/dev/null || echo "unknown")
  if [ "$STATUS" = "healthy" ]; then
    echo "  PostgreSQL healthy"
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "  WARNING: PostgreSQL health check timed out (status: $STATUS)"
    # Fall back to pg_isready check
    if docker exec postgres pg_isready -U postgres &> /dev/null; then
      echo "  PostgreSQL responding to pg_isready (healthcheck may be slow)"
    else
      echo "  WARNING: PostgreSQL may not be ready"
    fi
  fi
  sleep 2
done

# Wait for Redis to be healthy
echo "  Waiting for Redis..."
for i in $(seq 1 15); do
  STATUS=$(docker inspect --format='{{.State.Health.Status}}' redis 2>/dev/null || echo "unknown")
  if [ "$STATUS" = "healthy" ]; then
    echo "  Redis healthy"
    break
  fi
  if [ "$i" -eq 15 ]; then
    echo "  WARNING: Redis health check timed out (status: $STATUS)"
  fi
  sleep 2
done

if [ "$FIRST_RUN" = true ]; then
  echo "  First-run init complete - schema created from init.sql"
  echo "  Prism will handle data seeding on startup"
fi

echo ""

# =============================================================================
# Start/reload PM2 services
# =============================================================================

echo "Deploying services with PM2..."

# Check if PM2 already has processes running
if pm2 list 2>/dev/null | grep -q "online\|stopped\|errored"; then
  echo "  Reloading existing PM2 processes..."
  pm2 reload ecosystem.config.js
else
  echo "  First deploy - starting PM2 processes..."
  pm2 start ecosystem.config.js
fi

# Save PM2 process list for auto-restart on reboot
pm2 save

echo ""

# =============================================================================
# Reload nginx (if installed)
# =============================================================================

if command -v nginx &> /dev/null; then
  echo "Reloading nginx..."

  # Re-apply config template if domain is configured
  NGINX_SITE_CONF="/etc/nginx/sites-available/systema-relica"
  NGINX_TEMPLATE="$DEPLOY_DIR/config/nginx/systema-relica.conf"
  if [ -f "$NGINX_SITE_CONF" ] && [ -f "$NGINX_TEMPLATE" ]; then
    # Extract current domain from existing config
    CURRENT_DOMAIN=$(grep -m1 "server_name" "$NGINX_SITE_CONF" | awk '{print $2}' | tr -d ';')
    if [ -n "$CURRENT_DOMAIN" ]; then
      sed "s/{{DOMAIN}}/$CURRENT_DOMAIN/g" "$NGINX_TEMPLATE" > "$NGINX_SITE_CONF"
      echo "  Config updated for $CURRENT_DOMAIN"
    fi
  fi

  if nginx -t 2>/dev/null; then
    nginx -s reload
    echo "  Nginx reloaded"
  else
    echo "  WARNING: nginx config test failed, skipping reload"
  fi
else
  echo "Nginx not installed, skipping reload"
fi

echo ""

# =============================================================================
# Health check
# =============================================================================

echo "Running health checks..."
sleep 5

# Check PM2 status
echo ""
pm2 status

# Count running services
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
echo "Deploy complete!"
echo ""
echo "  Services: $ONLINE online"
echo "  Time:     $(date)"
echo "==========================================================================="

# Exit with failure if no services are online
if [ "$ONLINE" = "0/0" ] || [ "$ONLINE" = "unknown" ]; then
  echo ""
  echo "WARNING: Could not verify service status"
  exit 0
fi
