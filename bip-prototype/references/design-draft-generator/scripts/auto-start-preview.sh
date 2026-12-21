#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$(bash "$ROOT_DIR/scripts/ensure-bip-runtime.sh" | tail -n 1)"
DIST_DIR="$APP_DIR/dist"
START_PORT="${BIP_PREVIEW_PORT:-5173}"
PORT="$START_PORT"
HOST="${BIP_PREVIEW_HOST:-127.0.0.1}"
LOG_DIR="$APP_DIR/.preview"
DEFAULT_HASH="${BIP_PREVIEW_HASH:-/?preview=design#template-tree-list}"

mkdir -p "$LOG_DIR"

is_running() {
  local port="$1"
  curl -fsS "http://${HOST}:${port}/" >/dev/null 2>&1
}

is_current_dist() {
  local port="$1"
  local local_index="$DIST_DIR/index.html"
  local remote_index="$LOG_DIR/preview-${port}.index.html"

  [ -f "$local_index" ] || return 1
  curl -fsS "http://${HOST}:${port}/index.html" -o "$remote_index" >/dev/null 2>&1 || return 1
  cmp -s "$local_index" "$remote_index"
}

if [ ! -f "$DIST_DIR/index.html" ]; then
  bash "$ROOT_DIR/scripts/ensure-bip-ui-kit-deps.sh" "$APP_DIR"
  (cd "$APP_DIR" && npm run build)
fi

for PORT in $(seq "$START_PORT" $((START_PORT + 10))); do
  URL="http://${HOST}:${PORT}${DEFAULT_HASH}"
  PID_FILE="$LOG_DIR/preview-${PORT}.pid"
  LOG_FILE="$LOG_DIR/preview-${PORT}.log"

  if is_running "$PORT"; then
    if is_current_dist "$PORT"; then
      printf '%s\n' "$URL"
      exit 0
    fi
    continue
  fi

  rm -f "$PID_FILE"
  : > "$LOG_FILE"
  nohup python3 -m http.server "$PORT" --bind "$HOST" --directory "$DIST_DIR" >"$LOG_FILE" 2>&1 &
  echo "$!" > "$PID_FILE"

  for _ in $(seq 1 30); do
    if is_running "$PORT"; then
      printf '%s\n' "$URL"
      exit 0
    fi
    sleep 0.3
  done

  if grep -q "Address already in use" "$LOG_FILE" 2>/dev/null; then
    continue
  fi

  if grep -q "Operation not permitted\\|PermissionError" "$LOG_FILE" 2>/dev/null; then
    printf 'Preview port binding is blocked by the current environment. Run this script outside the restricted sandbox. See %s\n' "$LOG_FILE" >&2
    exit 1
  fi
done

printf 'Preview failed to start on ports %s-%s. See %s\n' "$START_PORT" $((START_PORT + 10)) "$LOG_DIR" >&2
exit 1
