#!/bin/bash

# =============================================================================
# DEPLOY STAGE - PM2-based deployment for stage/dev environments
# =============================================================================
# Builds all services and starts them with PM2 process management
#
# Prerequisites:
#   - PM2 installed globally: npm install -g pm2
#   - Node.js 22+ and Python 3.10+
#   - Docker for databases
#
# Usage:
#   ./scripts/deploy-stage.sh
#   yarn deploy:stage

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

echo "🚀 Deploying Systema Relica (PM2 Stage Deployment)"
echo ""

# =============================================================================
# Check prerequisites
# =============================================================================

echo "📋 Checking prerequisites..."

# Check PM2
if ! command -v pm2 &> /dev/null; then
  echo "❌ PM2 is not installed."
  echo "   Install with: npm install -g pm2"
  exit 1
fi
echo "   ✓ PM2 installed"

# Check Docker
if ! command -v docker &> /dev/null; then
  echo "❌ Docker is not installed."
  exit 1
fi
echo "   ✓ Docker installed"

if [ -f ".env.stage" ]; then
  ENV_FILE=.env.stage
elif [ -f ".env.local" ]; then
  ENV_FILE=.env.local
else
  echo "❌ No .env.stage or .env.local found."
  echo "   Copy .env.stage.example to .env.stage and fill in its secrets."
  exit 1
fi
echo "   ✓ Using $ENV_FILE"

. "$SCRIPT_DIR/lib/deploy-secrets.sh"
check_deploy_secrets "$ENV_FILE"

echo ""

# =============================================================================
# Build services (only packages that PM2 runs)
# =============================================================================

echo "🔨 Building services..."

# Build shared dependencies first
echo "   Building shared packages..."
yarn workspace @relica/types build 2>/dev/null || true
yarn workspace @relica/constants build 2>/dev/null || true
yarn workspace @relica/websocket-contracts build
yarn workspace @relica/websocket-clients build

# Build backend services
echo "   Building backend services..."
yarn workspace @relica/archivist build
yarn workspace @relica/clarity2 build
yarn workspace @relica/aperture build
yarn workspace @relica/shutter build
yarn workspace @relica/prism build
yarn workspace @relica/portal build

# Build frontend
echo "   Building frontend..."
yarn workspace @relica/viewfinder build

echo "   ✓ All services built"

echo ""

# =============================================================================
# Start databases
# =============================================================================

echo "📦 Starting databases (PostgreSQL, Redis)..."
./scripts/start-databases.sh

echo ""
echo "⏳ Waiting for databases to be ready..."
sleep 8

# Quick health check for PostgreSQL
echo "   Checking PostgreSQL..."
for i in {1..10}; do
  if docker exec postgres pg_isready -U postgres &> /dev/null; then
    echo "   ✓ PostgreSQL is ready"
    break
  fi
  if [ $i -eq 10 ]; then
    echo "   ⚠️  PostgreSQL may not be ready, continuing anyway..."
  fi
  sleep 1
done

# Quick health check for Redis
echo "   Checking Redis..."
if docker exec redis redis-cli ping &> /dev/null; then
  echo "   ✓ Redis is ready"
else
  echo "   ⚠️  Redis may not be ready, continuing anyway..."
fi

echo ""

# =============================================================================
# Stop any existing PM2 processes
# =============================================================================

echo "🛑 Stopping any existing PM2 processes..."
pm2 delete all 2>/dev/null || true

echo ""

# =============================================================================
# Start services with PM2
# =============================================================================

echo "🚀 Starting services with PM2..."
pm2 start ecosystem.config.js

echo ""

# =============================================================================
# Display status
# =============================================================================

echo "📊 Deployment Status:"
echo ""
pm2 status

echo ""
echo "═══════════════════════════════════════════════════════════════════════════"
echo "🎉 Deployment complete!"
echo ""
echo "📊 Service URLs:"
echo "   🗂️  Archivist:             http://localhost:3000"
echo "   🧠 Clarity2:              http://localhost:3001"
echo "   🔭 Aperture:              http://localhost:3003"
echo "   🛡️  Shutter:               http://localhost:3004"
echo "   🔮 Prism:                 http://localhost:3005"
echo "   🌐 Portal:                http://localhost:2204"
echo "   🤖 NOUS:                  http://localhost:3006"
echo "   📺 Viewfinder:            http://localhost:5173"
echo ""
echo "📱 Database URLs:"
echo "   🐘 PostgreSQL: localhost:5432"
echo "   🔴 Redis:      localhost:6379"
echo ""
echo "🔧 PM2 Commands:"
echo "   pm2 status          - View service status"
echo "   pm2 logs            - View all logs"
echo "   pm2 logs <service>  - View specific service logs"
echo "   pm2 monit           - Real-time monitoring dashboard"
echo "   pm2 restart all     - Restart all services"
echo "   pm2 stop all        - Stop all services"
echo "   pm2 delete all      - Remove all services from PM2"
echo ""
echo "📝 Yarn shortcuts:"
echo "   yarn deploy:status  - View status"
echo "   yarn deploy:logs    - View logs"
echo "   yarn deploy:restart - Restart all"
echo "   yarn deploy:stop    - Stop all"
echo "═══════════════════════════════════════════════════════════════════════════"
