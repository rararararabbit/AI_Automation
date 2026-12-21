#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_SOURCE="$(cd "$SCRIPT_DIR/.." && pwd)"
CORE_SOURCE="$DEFAULT_SOURCE"
RUNTIME_SOURCE=""
TARGET="${BIP_INSTALL_TARGET:-}"
PLATFORM="${BIP_PLATFORM:-}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --core) CORE_SOURCE="${2:-}"; shift 2 ;;
    --runtime) RUNTIME_SOURCE="${2:-}"; shift 2 ;;
    --target) TARGET="${2:-}"; shift 2 ;;
    --platform) PLATFORM="${2:-}"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$PLATFORM" ]; then
  if [ -n "${CODEBUDDY_PROJECT_DIR:-}" ] || [ -n "${CODEBUDDY_SESSION_ID:-}" ]; then PLATFORM="workbuddy"; else PLATFORM="codex"; fi
fi

TEMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/bip-two-package-install.XXXXXX")"
cleanup() { rm -rf "$TEMP_ROOT" 2>/dev/null || true; }
trap cleanup EXIT

unpack_or_copy() {
  local input="$1" output="$2"
  if [ -d "$input" ]; then
    cp -R "$input/." "$output/"
  elif [ -f "$input" ]; then
    mkdir -p "$output"
    tar -xzf "$input" -C "$output"
    local root
    root="$(find "$output" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
    if [ -n "$root" ]; then cp -R "$root/." "$output/"; rmdir "$root" 2>/dev/null || true; fi
  else
    echo "Package path does not exist: $input" >&2
    exit 2
  fi
}

if [ -z "$RUNTIME_SOURCE" ]; then
  echo "Usage: bash scripts/install-with-runtime.sh --core <core.tar.gz|dir> --runtime <runtime.tar.gz|dir> [--target <dir>]" >&2
  exit 2
fi

CORE_DIR="$TEMP_ROOT/core"
RUNTIME_DIR="$TEMP_ROOT/runtime"
mkdir -p "$CORE_DIR" "$RUNTIME_DIR"
unpack_or_copy "$CORE_SOURCE" "$CORE_DIR"
unpack_or_copy "$RUNTIME_SOURCE" "$RUNTIME_DIR"

if [ ! -f "$CORE_DIR/package_manifest.json" ] || [ ! -f "$CORE_DIR/skill.manifest.json" ]; then echo "Core package manifest is incomplete." >&2; exit 1; fi
if [ ! -f "$RUNTIME_DIR/bip-runtime.manifest.json" ]; then echo "Runtime package manifest is missing." >&2; exit 1; fi
node "$CORE_DIR/scripts/preflight-runtime.mjs" "$CORE_DIR/package_manifest.json" "$RUNTIME_DIR/bip-runtime.manifest.json"

if [ -z "$TARGET" ]; then
  if [ "$PLATFORM" = "claude-code" ]; then TARGET="${HOME:?}/.claude/skills/yonbip-ue-design-draft-generator"; elif [ "$PLATFORM" = "workbuddy" ]; then TARGET="${WORKBUDDY_HOME:-${HOME:?}/.workbuddy}/skills/yonbip-ue-design-draft-generator"; else TARGET="${CODEX_HOME:-${HOME:?}/.codex}/skills/yonbip-ue-design-draft-generator"; fi
fi

TARGET_PARENT="$(dirname "$TARGET")"
mkdir -p "$TARGET_PARENT"
STAGE="$(mktemp -d "$TARGET_PARENT/.yonbip-two-package.XXXXXX")"
BACKUP="${TARGET}.backup-$$"
trap 'rm -rf "$TEMP_ROOT" "$STAGE" "$BACKUP" 2>/dev/null || true' EXIT
cp -R "$CORE_DIR/." "$STAGE/"
mkdir -p "$STAGE/Tinper-UI-Kit/BIP-UI-Kit"
cp -R "$RUNTIME_DIR/." "$STAGE/Tinper-UI-Kit/BIP-UI-Kit/"

(cd "$STAGE" && node scripts/validate-all.mjs --root "$STAGE" --profile package --platform "$PLATFORM")
if [ "${BIP_AUTO_INSTALL_DEPS:-1}" = "1" ] && [ -f "$STAGE/scripts/ensure-bip-ui-kit-deps.sh" ]; then
  BIP_PLATFORM="$PLATFORM" bash "$STAGE/scripts/ensure-bip-ui-kit-deps.sh" "$STAGE/Tinper-UI-Kit/BIP-UI-Kit"
fi

if [ -e "$TARGET" ]; then mv "$TARGET" "$BACKUP"; fi
if ! mv "$STAGE" "$TARGET"; then [ -e "$BACKUP" ] && mv "$BACKUP" "$TARGET"; exit 1; fi
rm -rf "$BACKUP"
printf '[OK] core + runtime installed: %s\n' "$TARGET"
