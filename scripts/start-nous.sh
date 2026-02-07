#!/bin/bash

# =============================================================================
# START NOUS SERVICE LOCALLY
# =============================================================================
# Starts the NOUS AI service on port 3006 with local environment configuration

echo "🤖 Starting NOUS service locally..."
echo ""

# Check if Clarity and Aperture are reachable (dependencies)
if ! curl -s http://localhost:3001/health > /dev/null 2>&1; then
  echo "⚠️  Clarity service not available on http://localhost:3001"
  echo "   NOUS may have limited functionality until Clarity is started."
  echo ""
fi

if ! curl -s http://localhost:3003/health > /dev/null 2>&1; then
  echo "⚠️  Aperture service not available on http://localhost:3003"
  echo "   NOUS may have limited functionality until Aperture is started."
  echo ""
fi

# Navigate to nous directory
cd packages_py/nous

# Check if virtual environment exists, create if not
if [ ! -d "venv" ]; then
  echo "🔧 Creating Python virtual environment..."
  python3 -m venv venv
fi

# Activate virtual environment
source venv/bin/activate

# Check if dependencies are installed
if ! python -c "import rich" 2>/dev/null; then
  echo "📦 Installing Python dependencies..."
  pip install -r requirements.txt
fi

# Set service-specific environment variables
export PORT=3006
export NODE_ENV=development
export CLARITY_HOST=localhost
export CLARITY_PORT=3001
export APERTURE_HOST=localhost
export APERTURE_PORT=3003
export ARCHIVIST_HOST=localhost
export ARCHIVIST_PORT=3000

echo "🚀 Starting NOUS on http://localhost:3006"
echo "🧠 AI service ready for inference"
echo ""

# Start the Python service
python main.py