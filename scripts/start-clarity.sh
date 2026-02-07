#!/bin/bash

# =============================================================================
# START CLARITY SERVICE LOCALLY
# =============================================================================
# Starts the Clarity service on port 3001 with local environment configuration

echo "🧠 Starting Clarity service locally..."
echo ""

# Check if Archivist is reachable (dependency)
if ! curl -s http://localhost:3000/health > /dev/null 2>&1; then
  echo "⚠️  Archivist service not available on http://localhost:3000"
  echo "   Clarity may have limited functionality until Archivist is started."
  echo ""
fi

# Navigate to clarity directory
cd packages/clarity

# Set service-specific environment variables
export PORT=3001
export NODE_ENV=development
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000

echo "🚀 Starting Clarity on http://localhost:3001"
echo "🔗 Connected to Archivist at http://localhost:3000"
echo ""

# Start the service
yarn start:dev