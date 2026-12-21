#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PLATFORM="${BIP_PLATFORM:-}"
if [ -z "$PLATFORM" ] && { [ -n "${CODEBUDDY_PROJECT_DIR:-}" ] || [ -n "${CODEBUDDY_SESSION_ID:-}" ]; }; then
  PLATFORM="workbuddy"
fi

if [ "$PLATFORM" = "workbuddy" ]; then
  export BIP_PLATFORM=workbuddy
  PROJECT_ROOT="$(node "$ROOT_DIR/scripts/resolve-workspace.mjs" --field projectRoot)"
  node "$ROOT_DIR/scripts/prepare-runtime.mjs" "$ROOT_DIR" "$PROJECT_ROOT"
  bash "$ROOT_DIR/scripts/ensure-bip-ui-kit-deps.sh" "$PROJECT_ROOT/.bip-design/runtime"
  echo "[OK] WorkBuddy runtime prepared: $PROJECT_ROOT/.bip-design/runtime"
  exit 0
fi

BIP_RUNTIME_DIR="$(bash "$ROOT_DIR/scripts/ensure-bip-runtime.sh" | tail -n 1)"
bash "$ROOT_DIR/scripts/ensure-bip-ui-kit-deps.sh" "$BIP_RUNTIME_DIR" || true
bash "$ROOT_DIR/scripts/install-preview-autostart.sh"
