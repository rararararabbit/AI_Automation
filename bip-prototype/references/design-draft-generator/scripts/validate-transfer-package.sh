#!/usr/bin/env bash
set -euo pipefail

ARCHIVE_PATH="${1:-}"
MODE="${2:-auto}"

if [ -z "$ARCHIVE_PATH" ] || [ ! -f "$ARCHIVE_PATH" ]; then
  echo "Usage: bash scripts/validate-transfer-package.sh <package.tar.gz> [core|lean|offline|auto]" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bip-transfer-validate.XXXXXX")"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

tar -xzf "$ARCHIVE_PATH" -C "$TMP_DIR"
ROOT_ENTRY="$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
if [ -z "$ROOT_ENTRY" ]; then
  echo "Package validation failed: archive root directory not found." >&2
  exit 1
fi

STAGED_VALIDATOR="$ROOT_ENTRY/scripts/validate-staged-workflow.mjs"
if [ ! -f "$STAGED_VALIDATOR" ]; then
  echo "Package validation failed: staged workflow validator is missing." >&2
  exit 1
fi
node "$STAGED_VALIDATOR" "$ROOT_ENTRY"

UNIFIED_VALIDATOR="$ROOT_ENTRY/scripts/validate-all.mjs"
if [ ! -f "$UNIFIED_VALIDATOR" ]; then
  echo "Package validation failed: unified validator is missing." >&2
  exit 1
fi
node "$UNIFIED_VALIDATOR" --root "$ROOT_ENTRY" --profile package --platform workbuddy

MANIFEST_PATH="$ROOT_ENTRY/skill.manifest.json"
if [ ! -f "$MANIFEST_PATH" ]; then
  echo "Package validation failed: skill.manifest.json is missing." >&2
  exit 1
fi
node - "$MANIFEST_PATH" <<'NODE'
const fs = require("fs");
const manifest = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const key of ["name", "skillVersion", "runtimeVersion", "defaultPackageMode"]) {
  if (!manifest[key]) throw new Error(`skill manifest field missing: ${key}`);
}
if (manifest.defaultPackageMode !== "lean") throw new Error("defaultPackageMode must be lean");
NODE

APP_DIR="$ROOT_ENTRY/Tinper-UI-Kit/BIP-UI-Kit"
HAS_RUNTIME=0
if [ -f "$APP_DIR/bip-runtime.manifest.json" ]; then
  HAS_RUNTIME=1
fi

if [ "$MODE" = "core" ] && [ "$HAS_RUNTIME" -eq 1 ]; then
  echo "Package validation failed: core package must not include BIP-UI-Kit runtime." >&2
  exit 1
fi

if [ "$MODE" = "lean" ] || [ "$MODE" = "offline" ]; then
  if [ "$HAS_RUNTIME" -ne 1 ]; then
    echo "Package validation failed: $MODE package must include BIP-UI-Kit runtime." >&2
    exit 1
  fi
fi

if [ "$HAS_RUNTIME" -eq 1 ]; then
  (cd "$APP_DIR" && node scripts/validate-bip-runtime.mjs)
fi

for adapter in codex workbuddy; do
  if [ ! -f "$ROOT_ENTRY/adapters/$adapter.md" ]; then
    echo "Package validation failed: adapters/$adapter.md is missing." >&2
    exit 1
  fi
done

if find "$ROOT_ENTRY" \( -name '._*' -o -name '.DS_Store' -o -name '__MACOSX' \) | grep -q .; then
  echo "Package validation failed: macOS metadata files were packaged." >&2
  exit 1
fi

if find "$ROOT_ENTRY" -path '*/artifacts/*' -o -path '*/outputs/*.html' -o -path '*/public/outputs/*.html' | grep -q .; then
  echo "Package validation failed: generated artifacts or standalone outputs were packaged." >&2
  exit 1
fi

if [ "$MODE" != "offline" ]; then
  if find "$ROOT_ENTRY" -path '*/node_modules/*' -o -path '*/dist/assets/*' | grep -q .; then
    echo "Package validation failed: non-offline package contains node_modules or dist assets." >&2
    exit 1
  fi
fi

if [ "$MODE" = "lean" ] && find "$ROOT_ENTRY" -type l | grep -q .; then
  echo "Package validation failed: lean package contains symlinks." >&2
  exit 1
fi

if find "$ROOT_ENTRY" \
  \( -name '*.html' -o -name '*.tsx' -o -name '*.ts' -o -name '*.js' -o -name '*.mjs' -o -name '*.css' -o -name '*.json' -o -name '*.yaml' -o -name '*.yml' -o -name '*.sh' \) \
  ! -path '*/scripts/validate-transfer-package.sh' \
  -print0 | xargs -0 grep -n -E '/Users/[[:alnum:]_.-]+|file:///Users/[[:alnum:]_.-]+' >/tmp/bip-transfer-local-paths.$$ 2>/dev/null; then
  cat /tmp/bip-transfer-local-paths.$$ >&2
  rm -f /tmp/bip-transfer-local-paths.$$
  echo "Package validation failed: local absolute paths found." >&2
  exit 1
fi
rm -f /tmp/bip-transfer-local-paths.$$

printf '[OK] transfer package valid: %s\n' "$ARCHIVE_PATH"
