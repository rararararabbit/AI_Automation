#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_SOURCE="$(cd "$SCRIPT_DIR/.." && pwd)"
SOURCE="$DEFAULT_SOURCE"
if [ "${1:-}" = "--source" ]; then
  SOURCE="${2:-}"
fi
if [ -z "$SOURCE" ] || [ ! -f "$SOURCE/skill.manifest.json" ]; then
  echo "WorkBuddy install source must contain skill.manifest.json: $SOURCE" >&2
  exit 2
fi

HOME_DIR="${HOME:-}"
WORKBUDDY_HOME_DIR="${WORKBUDDY_HOME:-${HOME_DIR:+$HOME_DIR/.workbuddy}}"
if [ -z "$WORKBUDDY_HOME_DIR" ] && [ -z "${BIP_WORKBUDDY_SKILL_DIR:-}" ]; then
  echo "WorkBuddy install requires HOME, WORKBUDDY_HOME, or BIP_WORKBUDDY_SKILL_DIR." >&2
  exit 2
fi
TARGET="${BIP_WORKBUDDY_SKILL_DIR:-$WORKBUDDY_HOME_DIR/skills/yonbip-ue-design-draft-generator}"
TARGET_PARENT="$(dirname "$TARGET")"
mkdir -p "$TARGET_PARENT"

STAGE="$(mktemp -d "$TARGET_PARENT/.yonbip-install.XXXXXX")"
BACKUP="${TARGET}.backup-$$"
cleanup() {
  rm -rf "$STAGE" "$BACKUP" 2>/dev/null || true
}
trap cleanup EXIT

cp -R "$SOURCE/." "$STAGE/"

if [ ! -f "$STAGE/scripts/validate-all.mjs" ]; then
  echo "WorkBuddy install package is missing scripts/validate-all.mjs." >&2
  exit 1
fi

(cd "$STAGE" && node scripts/validate-all.mjs --root "$STAGE" --profile package --platform workbuddy)

RUNTIME_DIR="$STAGE/Tinper-UI-Kit/BIP-UI-Kit"
if [ "${BIP_AUTO_INSTALL_DEPS:-1}" = "1" ] && [ -f "$RUNTIME_DIR/package.json" ] && [ -f "$STAGE/scripts/ensure-bip-ui-kit-deps.sh" ]; then
  if [ -z "${BIP_NPM_REGISTRY:-}" ] && command -v npm >/dev/null 2>&1; then
    CONFIGURED_REGISTRY="$(npm config get registry 2>/dev/null || true)"
    if [ -n "$CONFIGURED_REGISTRY" ] && [ "$CONFIGURED_REGISTRY" != "undefined" ] && [ "$CONFIGURED_REGISTRY" != "null" ]; then
      export BIP_NPM_REGISTRY="$CONFIGURED_REGISTRY"
    fi
  fi
  BIP_PLATFORM=workbuddy bash "$STAGE/scripts/ensure-bip-ui-kit-deps.sh" "$RUNTIME_DIR"
fi

if [ -e "$TARGET" ]; then
  mv "$TARGET" "$BACKUP"
fi
if ! mv "$STAGE" "$TARGET"; then
  if [ -e "$BACKUP" ]; then mv "$BACKUP" "$TARGET"; fi
  exit 1
fi

if ! node - "$SOURCE/skill.manifest.json" "$TARGET/skill.manifest.json" <<'NODE'
const fs = require("fs");
const source = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const target = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
for (const key of ["name", "skillVersion", "runtimeVersion"]) {
  if (source[key] !== target[key]) process.exit(1);
}
NODE
then
  rm -rf "$TARGET"
  if [ -e "$BACKUP" ]; then mv "$BACKUP" "$TARGET"; fi
  echo "WorkBuddy install manifest verification failed; previous installation restored." >&2
  exit 1
fi

rm -rf "$BACKUP"
trap - EXIT
echo "[OK] WorkBuddy skill installed: $TARGET"
