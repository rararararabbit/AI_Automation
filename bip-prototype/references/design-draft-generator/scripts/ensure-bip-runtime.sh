#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCAL_BIP_UI_KIT_DIR="$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit"
SIBLING_BIP_UI_KIT_DIR="$(cd "$ROOT_DIR/.." && pwd)/Tinper-UI-Kit/BIP-UI-Kit"
APP_DIR="${BIP_UI_KIT_DIR:-}"

if [ -z "$APP_DIR" ]; then
  if [ -f "$LOCAL_BIP_UI_KIT_DIR/bip-runtime.manifest.json" ]; then
    APP_DIR="$LOCAL_BIP_UI_KIT_DIR"
  elif [ -f "$SIBLING_BIP_UI_KIT_DIR/bip-runtime.manifest.json" ]; then
    APP_DIR="$SIBLING_BIP_UI_KIT_DIR"
  else
    APP_DIR="$LOCAL_BIP_UI_KIT_DIR"
  fi
fi

if [ ! -d "$APP_DIR" ] || [ ! -f "$APP_DIR/bip-runtime.manifest.json" ]; then
  cat >&2 <<EOF
BIP-UI-Kit runtime is unavailable.

Install or unpack a compatible runtime, then rerun:
  BIP_UI_KIT_DIR=<path-to-BIP-UI-Kit> bash install.sh

If you are packaging for another computer, create a lean package with the runtime:
  BIP_SKILL_PACKAGE_MODE=lean bash scripts/package-transfer-skill.sh

Or create the runtime as a separate package:
  bash scripts/package-bip-runtime.sh
EOF
  exit 1
fi

(cd "$APP_DIR" && node scripts/validate-bip-runtime.mjs)
printf '%s\n' "$APP_DIR"
