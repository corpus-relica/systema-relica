#!/bin/bash

# =============================================================================
# START PRISM SERVICE LOCALLY
# =============================================================================
# Starts the Prism service on port 3005 with local environment configuration

echo "🔮 Starting Prism service locally..."
echo ""

# Check if databases are running
if ! docker ps | grep -q postgres; then
  echo "❌ PostgreSQL container not running. Start databases first:"
  echo "   ./scripts/start-databases.sh"
  exit 1
fi

# Navigate to prism directory
cd packages/prism

# Set service-specific environment variables
export PORT=3005
export NODE_ENV=development
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000
export ARCHIVIST_URL=http://localhost:3000

echo "🚀 Starting Prism on http://localhost:3005"
echo "🔧 System initialization service ready"
echo ""

# Start the service
yarn start:dev