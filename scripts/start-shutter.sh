#!/bin/bash

# =============================================================================
# START SHUTTER SERVICE LOCALLY
# =============================================================================
# Starts the Shutter service on port 3004 with local environment configuration

echo "🛡️  Starting Shutter service locally..."
echo ""

# Navigate to shutter directory
cd packages/shutter

# Set service-specific environment variables
export PORT=3004
export NODE_ENV=development

echo "🚀 Starting Shutter on http://localhost:3004"
echo "🔐 Authentication service ready"
echo ""

# Start the service
yarn start:dev