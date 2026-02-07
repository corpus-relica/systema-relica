#!/bin/bash

# =============================================================================
# START CLARITY2 SERVICE FOR LOCAL DEVELOPMENT
# =============================================================================
# Starts the Clarity2 semantic modeling service locally
# Port: 3007

echo "🧠 Starting Clarity2 service..."
echo ""

# Navigate to the clarity2 directory
cd packages/clarity2

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  yarn install
  echo ""
fi

# Build if needed
if [ ! -d "dist" ]; then
  echo "🔨 Building Clarity2..."
  yarn build
  echo ""
fi

# Set environment variables for local development
export NODE_ENV=development
export RELICA_CLARITY2_API_PORT=3001
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000

echo "🌟 Starting Clarity2 on port 3001..."
echo "   Environment: development"
echo "   Archivist: http://localhost:3000"
echo ""
echo "🔗 Service will be available at: http://localhost:3001"
echo ""

# Start the service
yarn start:dev