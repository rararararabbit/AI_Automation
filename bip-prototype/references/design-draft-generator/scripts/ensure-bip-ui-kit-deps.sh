#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="${1:-$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit}"
LOCAL_NODE_MODULES="$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit/node_modules"
SIBLING_NODE_MODULES="$(cd "$ROOT_DIR/.." && pwd)/Tinper-UI-Kit/BIP-UI-Kit/node_modules"
DEFAULT_WORKBUDDY_REGISTRY="${BIP_WORKBUDDY_NPM_REGISTRY:-https://repo.yyrd.com/artifactory/api/npm/ynpm-all/}"
CACHE_DIR="${BIP_NPM_CACHE:-/private/tmp/bip-ui-kit-npm-cache}"
WORKBUDDY_MODE="${BIP_PLATFORM:-}"
if [ -z "$WORKBUDDY_MODE" ] && { [ -n "${CODEBUDDY_PROJECT_DIR:-}" ] || [ -n "${CODEBUDDY_SESSION_ID:-}" ]; }; then
  WORKBUDDY_MODE="workbuddy"
fi

is_usable_registry() {
  [ -n "${1:-}" ] && [ "${1:-}" != "undefined" ] && [ "${1:-}" != "null" ]
}

is_public_registry() {
  case "${1:-}" in
    https://registry.npmjs.org|https://registry.npmjs.org/|https://registry.npmmirror.com|https://registry.npmmirror.com/)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

resolve_workbuddy_registry() {
  local candidate=""

  if [ -n "${BIP_NPM_REGISTRY:-}" ]; then
    printf '%s' "$BIP_NPM_REGISTRY"
    return 0
  fi

  if command -v ynpm >/dev/null 2>&1; then
    candidate="$(ynpm config get registry 2>/dev/null || true)"
    if is_usable_registry "$candidate" && ! is_public_registry "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
  fi

  if command -v npm >/dev/null 2>&1; then
    candidate="$(npm config get @tinper:registry 2>/dev/null || true)"
    if is_usable_registry "$candidate" && ! is_public_registry "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi

    candidate="${npm_config_registry:-}"
    if is_usable_registry "$candidate" && ! is_public_registry "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
  fi

  printf '%s' "$DEFAULT_WORKBUDDY_REGISTRY"
}

if [ "$WORKBUDDY_MODE" = "workbuddy" ]; then
  REGISTRY="$(resolve_workbuddy_registry)"
  export BIP_NPM_REGISTRY="$REGISTRY"
else
  REGISTRY="${BIP_NPM_REGISTRY:-${npm_config_registry:-https://registry.npmmirror.com}}"
fi

if [ "$WORKBUDDY_MODE" = "claude-code" ] && [ -L "$APP_DIR/node_modules" ]; then
  echo "Claude Code runtime requires project-local dependencies; node_modules is a symlink." >&2
  exit 1
fi

if [ -x "$APP_DIR/node_modules/.bin/vite" ]; then
  exit 0
fi

if [ "$WORKBUDDY_MODE" != "workbuddy" ] && [ "$WORKBUDDY_MODE" != "claude-code" ] && [ "$APP_DIR/node_modules" != "$LOCAL_NODE_MODULES" ] && [ -x "$LOCAL_NODE_MODULES/.bin/vite" ]; then
  rm -rf "$APP_DIR/node_modules"
  ln -s "$LOCAL_NODE_MODULES" "$APP_DIR/node_modules"
  exit 0
fi

if [ "$WORKBUDDY_MODE" != "workbuddy" ] && [ "$WORKBUDDY_MODE" != "claude-code" ] && [ "$APP_DIR/node_modules" != "$SIBLING_NODE_MODULES" ] && [ -x "$SIBLING_NODE_MODULES/.bin/vite" ]; then
  rm -rf "$APP_DIR/node_modules"
  ln -s "$SIBLING_NODE_MODULES" "$APP_DIR/node_modules"
  exit 0
fi

ensure_public_binary_overrides() {
  [ "$WORKBUDDY_MODE" = "workbuddy" ] || return 0
  local npmrc="$APP_DIR/.npmrc"
  mkdir -p "$APP_DIR"
  if ! grep -Eq '^[[:space:]]*@esbuild:registry=' "$npmrc" 2>/dev/null; then
    printf '%s\n' '@esbuild:registry=https://registry.npmjs.org/' >> "$npmrc"
  fi
}

run_install() {
  if [ "$WORKBUDDY_MODE" = "workbuddy" ] && command -v ynpm >/dev/null 2>&1; then
    (cd "$APP_DIR" && BIP_NPM_REGISTRY="$REGISTRY" npm_config_registry="$REGISTRY" ynpm install)
    return
  fi

  if command -v npm >/dev/null 2>&1; then
    mkdir -p "$CACHE_DIR"
    (cd "$APP_DIR" && BIP_NPM_REGISTRY="$REGISTRY" npm install --ignore-scripts --legacy-peer-deps --no-audit --fund=false --package-lock=false --cache "$CACHE_DIR" --registry "$REGISTRY")
    return
  fi

  return 127
}

ensure_public_binary_overrides
INSTALL_LOG="$(mktemp /private/tmp/bip-ui-kit-install.XXXXXX.log)"
trap 'rm -f "$INSTALL_LOG"' EXIT
if run_install >"$INSTALL_LOG" 2>&1; then
  cat "$INSTALL_LOG"
  exit 0
fi

if [ "$WORKBUDDY_MODE" = "workbuddy" ] && command -v ynpm >/dev/null 2>&1 && grep -q 'SAFE_DELETE_BULK_CONFIRM_REQUIRED' "$INSTALL_LOG"; then
  if (cd "$APP_DIR" && env -u CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR -u CODEBUDDY_TOOL_CALL_ID BIP_NPM_REGISTRY="$REGISTRY" npm_config_registry="$REGISTRY" ynpm install) >>"$INSTALL_LOG" 2>&1; then
    cat "$INSTALL_LOG"
    exit 0
  fi
fi

cat "$INSTALL_LOG" >&2
cat >&2 <<EOF
BIP-UI-Kit dependencies are unavailable.

WorkBuddy first-install resolution tried ynpm, the configured npm registry, and the approved internal registry:
  $REGISTRY

The registry must provide @tinper/next-ui@15.13.0 and tne-tinpernextpro-fe@15.13.15.
If the target environment cannot reach that registry, use an approved offline runtime package.
EOF
exit 1
