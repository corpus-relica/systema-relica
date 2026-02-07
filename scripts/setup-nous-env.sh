#!/bin/bash

# =============================================================================
# SETUP NOUS PYTHON ENVIRONMENT
# =============================================================================
# One-time setup script to create virtual environment and install dependencies

echo "🤖 Setting up NOUS Python environment..."
echo ""

# Navigate to nous directory
cd packages_py/nous

# Remove existing venv if it exists
if [ -d "venv" ]; then
  echo "🗑️  Removing existing virtual environment..."
  rm -rf venv
fi

# Create new virtual environment
echo "🔧 Creating Python virtual environment..."
python3 -m venv venv

# Activate virtual environment
source venv/bin/activate

# Upgrade pip
echo "⬆️  Upgrading pip..."
pip install --upgrade pip

# Install dependencies
echo "📦 Installing Python dependencies..."
pip install -r requirements.txt

echo ""
echo "✅ NOUS environment setup complete!"
echo ""
echo "The virtual environment is ready. NOUS will now start properly from tmux."