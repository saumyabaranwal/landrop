#!/usr/bin/env bash
# LanDrop — one-click start script for macOS / Linux
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

VENV_DIR=".venv"

echo "==> LanDrop setup"
echo "    Directory: $SCRIPT_DIR"

# Create virtual environment if it doesn't exist
if [ ! -d "$VENV_DIR" ]; then
  echo "==> Creating Python virtual environment..."
  python3 -m venv "$VENV_DIR"
fi

# Activate and install dependencies
# shellcheck source=/dev/null
source "$VENV_DIR/bin/activate"

echo "==> Installing dependencies..."
pip install --upgrade pip --quiet
pip install -r requirements.txt --quiet

# Ensure shared folder exists
mkdir -p shared_folder

echo "==> Starting LanDrop server..."
python app.py
