#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$(bash "$ROOT_DIR/scripts/ensure-bip-runtime.sh" | tail -n 1)"
DIST_DIR="$APP_DIR/dist"
HOST="${BIP_PREVIEW_HOST:-127.0.0.1}"
PORT="${BIP_PREVIEW_PORT:-5173}"

if [ ! -f "$DIST_DIR/index.html" ]; then
  if [ ! -d "$APP_DIR/node_modules" ]; then
    (cd "$APP_DIR" && npm install --ignore-scripts)
  fi
  (cd "$APP_DIR" && npm run build)
fi

exec python3 -m http.server "$PORT" --bind "$HOST" --directory "$DIST_DIR"
