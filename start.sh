#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  if [ -f "dist/index.html" ]; then
    echo "Node.js not found. Opening standalone browser version dist/index.html ..."
    (open "dist/index.html" 2>/dev/null || xdg-open "dist/index.html" 2>/dev/null || true)
    exit 0
  fi
  echo "Please install Node.js 18+ from https://nodejs.org/"
  exit 1
fi

echo "Starting CounterPulse at http://localhost:${PORT:-3000} ..."
(sleep 1 && (open "http://localhost:${PORT:-3000}" 2>/dev/null || xdg-open "http://localhost:${PORT:-3000}" 2>/dev/null || true)) &
exec node server.js
