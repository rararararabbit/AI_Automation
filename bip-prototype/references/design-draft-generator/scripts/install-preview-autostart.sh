#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$(bash "$ROOT_DIR/scripts/ensure-bip-runtime.sh" | tail -n 1)"
DIST_DIR="$APP_DIR/dist"
HOST="${BIP_PREVIEW_HOST:-127.0.0.1}"
PORT="${BIP_PREVIEW_PORT:-5173}"
LABEL="${BIP_PREVIEW_LAUNCHD_LABEL:-com.yonyou.bip-standard-ui-preview}"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/${LABEL}.plist"
DEPLOY_DIR="$HOME/Library/Application Support/YonyouBIPPreview"
DEPLOY_DIST_DIR="$DEPLOY_DIR/dist"
LOG_DIR="$DEPLOY_DIR/logs"
RUNNER_PATH="$DEPLOY_DIR/run-preview-server.sh"
PREVIEW_PATH="${BIP_PREVIEW_HASH:-/?preview=design#template-tree-list}"

if [ ! -f "$DIST_DIR/index.html" ]; then
  if [ ! -d "$APP_DIR/node_modules" ]; then
    (cd "$APP_DIR" && npm install --ignore-scripts)
  fi
  (cd "$APP_DIR" && npm run build)
fi

mkdir -p "$LOG_DIR"

if command -v launchctl >/dev/null 2>&1 && [ "$(uname -s)" = "Darwin" ]; then
  if ! mkdir -p "$PLIST_DIR" "$DEPLOY_DIR" "$LOG_DIR"; then
    printf 'Preview autostart needs permission to write %s. Run this installer from your local Terminal, not from a restricted sandbox.\n' "$DEPLOY_DIR" >&2
    exit 1
  fi
  rm -rf "$DEPLOY_DIST_DIR"
  cp -R "$DIST_DIR" "$DEPLOY_DIST_DIR"

  cat > "$RUNNER_PATH" <<RUNNER
#!/usr/bin/env bash
set -euo pipefail

HOST="\${BIP_PREVIEW_HOST:-127.0.0.1}"
PORT="\${BIP_PREVIEW_PORT:-5173}"
DIST_DIR="${DEPLOY_DIST_DIR}"

exec python3 -m http.server "\$PORT" --bind "\$HOST" --directory "\$DIST_DIR"
RUNNER
  chmod +x "$RUNNER_PATH"

  cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${RUNNER_PATH}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>BIP_PREVIEW_HOST</key>
    <string>${HOST}</string>
    <key>BIP_PREVIEW_PORT</key>
    <string>${PORT}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/launchd.out.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/launchd.err.log</string>
  <key>WorkingDirectory</key>
  <string>${DEPLOY_DIR}</string>
</dict>
</plist>
PLIST

  launchctl bootout "gui/$(id -u)" "$PLIST_PATH" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
  launchctl kickstart -k "gui/$(id -u)/${LABEL}" >/dev/null 2>&1 || true
else
  bash "$ROOT_DIR/scripts/auto-start-preview.sh"
fi

printf 'Preview autostart installed: http://%s:%s%s\n' "$HOST" "$PORT" "$PREVIEW_PATH"
