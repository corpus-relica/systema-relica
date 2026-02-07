#!/bin/bash

# =============================================================================
# START APERTURE SERVICE LOCALLY
# =============================================================================
# Starts the Aperture service on port 3003 with local environment configuration

echo "🔭 Starting Aperture service locally..."
echo ""

# Check if databases are running
if ! docker ps | grep -q postgres; then
  echo "❌ PostgreSQL container not running. Start databases first:"
  echo "   ./scripts/start-databases.sh"
  exit 1
fi

# Check if Archivist is reachable (dependency)
if ! curl -s http://localhost:3000/health > /dev/null 2>&1; then
  echo "⚠️  Archivist service not available on http://localhost:3000"
  echo "   Aperture may have limited functionality until Archivist is started."
  echo ""
fi

# Navigate to aperture directory
cd packages/aperture

# Set service-specific environment variables
export APERTURE_PORT=3003
export NODE_ENV=development
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000
export DB_HOST=localhost
export DB_PORT=5432

echo "🚀 Starting Aperture on http://localhost:3003"
echo "📊 Connected to PostgreSQL and Archivist"
echo ""

# Start the service
yarn start:dev