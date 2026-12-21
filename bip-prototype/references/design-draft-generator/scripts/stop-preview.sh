#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCAL_BIP_UI_KIT_DIR="$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit"
SIBLING_BIP_UI_KIT_DIR="$(cd "$ROOT_DIR/.." && pwd)/Tinper-UI-Kit/BIP-UI-Kit"
APP_DIR="${BIP_UI_KIT_DIR:-}"
if [ -z "$APP_DIR" ]; then
  if [ -d "$LOCAL_BIP_UI_KIT_DIR" ]; then
    APP_DIR="$LOCAL_BIP_UI_KIT_DIR"
  else
    APP_DIR="$SIBLING_BIP_UI_KIT_DIR"
  fi
fi
if [ ! -d "$APP_DIR" ]; then
  APP_DIR="$LOCAL_BIP_UI_KIT_DIR"
fi
START_PORT="${BIP_PREVIEW_PORT:-5173}"
LABEL="${BIP_PREVIEW_LAUNCHD_LABEL:-com.yonyou.bip-standard-ui-preview}"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
STOPPED=0

if command -v launchctl >/dev/null 2>&1 && [ -f "$PLIST_PATH" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST_PATH" >/dev/null 2>&1 || true
  rm -f "$PLIST_PATH"
  printf 'Removed preview autostart service %s\n' "$LABEL"
  STOPPED=1
fi

for PORT in $(seq "$START_PORT" $((START_PORT + 10))); do
  PID_FILE="$APP_DIR/.preview/preview-${PORT}.pid"
  if [ ! -f "$PID_FILE" ]; then
    continue
  fi
  PID="$(cat "$PID_FILE")"
  if kill "$PID" >/dev/null 2>&1; then
    rm -f "$PID_FILE"
    printf 'Stopped preview on port %s\n' "$PORT"
    STOPPED=1
  else
    rm -f "$PID_FILE"
  fi
done

if [ "$STOPPED" -eq 0 ]; then
  printf 'No managed preview process found for ports %s-%s\n' "$START_PORT" $((START_PORT + 10))
fi
