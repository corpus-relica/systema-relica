#!/bin/bash

# =============================================================================
# START PORTAL SERVICE LOCALLY
# =============================================================================
# Starts the Portal service on port 2204 with local environment configuration

echo "🌐 Starting Portal service locally..."
echo ""

# Check if other services are running (Portal needs them)
services_ready=true
if ! curl -s http://localhost:3000/health > /dev/null 2>&1; then
  echo "⚠️  Archivist not available on http://localhost:3000"
  services_ready=false
fi
if ! curl -s http://localhost:3001/health > /dev/null 2>&1; then
  echo "⚠️  Clarity not available on http://localhost:3001"
  services_ready=false
fi
if ! curl -s http://localhost:3003/health > /dev/null 2>&1; then
  echo "⚠️  Aperture not available on http://localhost:3003"
  services_ready=false
fi

if [ "$services_ready" = false ]; then
  echo ""
  echo "⚠️  Some backend services are not running."
  echo "   Portal will start but may have limited functionality."
  echo ""
fi

# Navigate to portal directory
cd packages/portal

# Set service-specific environment variables
export PORT=2204
export NODE_ENV=development
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000
export CLARITY_HOST=localhost
export CLARITY_PORT=3001
export APERTURE_HOST=localhost
export APERTURE_PORT=3003
export SHUTTER_HOST=localhost
export SHUTTER_PORT=3004
export PRISM_HOST=localhost
export PRISM_PORT=3005
export NOUS_HOST=localhost
export NOUS_PORT=3006

echo "🚀 Starting Portal on http://localhost:2204"
echo "🌐 API Gateway ready to route requests"
echo ""

# Start the service
yarn start:dev