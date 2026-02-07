#!/bin/bash

# =============================================================================
# START ALL SERVICES FOR LOCAL DEVELOPMENT
# =============================================================================
# Starts all services in the correct order for local CLI development
# Uses tmux to run each service in a separate pane for easy monitoring

echo "🚀 Starting full Systema Relica stack locally..."
echo ""

# Check if tmux is installed
if ! command -v tmux &> /dev/null; then
  echo "❌ tmux is required for running all services."
  echo "   Install with: brew install tmux (macOS) or apt-get install tmux (Ubuntu)"
  echo ""
  echo "Alternative: Start services manually in separate terminals:"
  echo "   ./scripts/start-databases.sh"
  echo "   ./scripts/start-archivist.sh"
  echo "   ./scripts/start-clarity2.sh"
  echo "   ./scripts/start-aperture.sh"
  echo "   ./scripts/start-shutter.sh"
  echo "   ./scripts/start-prism.sh"
  echo "   ./scripts/start-portal.sh"
  echo "   ./scripts/start-nous.sh"
  echo "   ./scripts/start-knowledge-integrator.sh"
  exit 1
fi

# Start databases first
echo "📦 Starting databases..."
./scripts/start-databases.sh

# Wait a moment for databases to be ready
echo "⏳ Waiting for databases to initialize..."
sleep 5

# Create tmux session for services
SESSION_NAME="systema-relica"

# Kill existing session if it exists
tmux kill-session -t $SESSION_NAME 2>/dev/null || true

# Create new session with first window for backend services
echo "🖥️  Creating tmux session for services..."
tmux new-session -d -s $SESSION_NAME -n "backend"

# Enable mouse support for easier pane navigation
tmux set-option -t $SESSION_NAME -g mouse on

# Create a 3x2 grid layout for backend services (6 services total)
# Split horizontally first
tmux split-window -h
tmux split-window -h
tmux select-pane -t 0
tmux split-window -v
tmux select-pane -t 2
tmux split-window -v
tmux select-pane -t 4
tmux split-window -v

# Start backend services in each pane with proper timing
echo "🗂️  Starting Archivist..."
tmux send-keys -t $SESSION_NAME:0.0 './scripts/start-archivist.sh' Enter

# Wait for Archivist to start before starting dependent services
sleep 3

echo "🧠 Starting Clarity2..."
tmux send-keys -t $SESSION_NAME:0.1 './scripts/start-clarity2.sh' Enter

echo "🔭 Starting Aperture..."
tmux send-keys -t $SESSION_NAME:0.2 './scripts/start-aperture.sh' Enter

echo "🛡️  Starting Shutter..."
tmux send-keys -t $SESSION_NAME:0.3 './scripts/start-shutter.sh' Enter

echo "🔮 Starting Prism..."
tmux send-keys -t $SESSION_NAME:0.4 './scripts/start-prism.sh' Enter

# Wait for backend services to initialize
sleep 3

echo "🌐 Starting Portal..."
tmux send-keys -t $SESSION_NAME:0.5 './scripts/start-portal.sh' Enter

# Create second window for AI and frontend
tmux new-window -t $SESSION_NAME -n "ai-frontend"
tmux split-window -h

# Wait for Portal to be ready
sleep 2

echo "🤖 Starting NOUS..."
tmux send-keys -t $SESSION_NAME:1.0 './scripts/start-nous.sh' Enter

sleep 2

echo "🎨 Starting Knowledge Integrator..."
tmux send-keys -t $SESSION_NAME:1.1 './scripts/start-knowledge-integrator.sh' Enter

# Switch back to the backend window
tmux select-window -t $SESSION_NAME:0

echo ""
echo "🎉 All services starting!"
echo ""
echo "📊 Service URLs:"
echo "   🗂️  Archivist: http://localhost:3000"
echo "   🧠 Clarity2: http://localhost:3001"
echo "   🔭 Aperture: http://localhost:3003"
echo "   🛡️  Shutter: http://localhost:3004"
echo "   🔮 Prism: http://localhost:3005"
echo "   🤖 NOUS: http://localhost:3006"
echo "   🌐 Portal: http://localhost:2204"
echo "   🎨 Knowledge Integrator: http://localhost:5173"
echo ""
echo "📱 Database URLs:"
echo "   🐘 PostgreSQL: localhost:5432"
echo "   🔗 Neo4j: http://localhost:7474"
echo "   🔴 Redis: localhost:6379"
echo ""
echo "🖥️  tmux commands:"
echo "   Attach to session: tmux attach-session -t $SESSION_NAME"
echo "   Switch windows: Ctrl+b then 0 (backend) or 1 (ai-frontend)"
echo "   Switch panes: Click with mouse or Ctrl+b then arrow keys"
echo "   Scroll: Use mouse wheel or Ctrl+b then [ for copy mode"
echo "   Resize panes: Drag pane borders with mouse"
echo "   Detach: Ctrl+b then d"
echo "   Stop all: tmux kill-session -t $SESSION_NAME"
echo ""
echo "💡 Tip: The services are starting in the background."
echo "   Use 'tmux attach-session -t $SESSION_NAME' to view them."