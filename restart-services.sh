#!/bin/bash

echo "🛑 Stopping services that need to reload new handlers..."

# Find and kill the services we need to restart
pkill -f "packages/portal.*nest start"
pkill -f "packages/prism.*nest start" 
pkill -f "scripts/start-portal"
pkill -f "scripts/start-prism"

sleep 2

echo "🚀 Starting services with new handlers..."

# Start in background
./scripts/start-portal.sh &
./scripts/start-prism.sh &

echo "✅ Services restarting... Wait 10-15 seconds for them to fully initialize"
echo "💡 Watch for 'Portal WebSocket Gateway listening' and 'Prism WebSocket Gateway listening' messages"