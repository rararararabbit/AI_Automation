#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLATFORM="$(node --input-type=module - "$ROOT_DIR" <<'NODE'
import { pathToFileURL } from "node:url";
const { detectPlatform } = await import(pathToFileURL(`${process.argv[2]}/scripts/detect-platform.mjs`));
console.log(detectPlatform());
NODE
)"

# Generation uses a project copy on every platform; the shared catalog stays read-only.
PROJECT_ROOT="$(node "$ROOT_DIR/scripts/resolve-workspace.mjs" --no-create --field projectRoot)"
case "$PROJECT_ROOT/" in
  "$ROOT_DIR/"*)
    printf '页面生成不能使用 Skill 目录作为项目。请设置 BIP_WORKSPACE_DIR 指向当前业务项目。\n' >&2
    exit 1
    ;;
esac
RUNTIME_ROOT="$PROJECT_ROOT/.bip-design/runtime"
node "$ROOT_DIR/scripts/prepare-runtime.mjs" "$ROOT_DIR" "$PROJECT_ROOT" >/dev/null

if [ "${BIP_AUTO_INSTALL_DEPS:-1}" = "1" ]; then
  BIP_PLATFORM="$PLATFORM" bash "$ROOT_DIR/scripts/ensure-bip-ui-kit-deps.sh" "$RUNTIME_ROOT"
fi

mkdir -p "$(dirname "${BIP_BOOTSTRAP_STATE:-$RUNTIME_ROOT/.bip-bootstrap-state.json}")"
node - "$RUNTIME_ROOT" "${BIP_BOOTSTRAP_STATE:-$RUNTIME_ROOT/.bip-bootstrap-state.json}" "$PLATFORM" <<'NODE'
const fs = require("fs");
const runtimeRoot = process.argv[2];
const statePath = process.argv[3];
const platform = process.argv[4];
const manifest = JSON.parse(fs.readFileSync(`${runtimeRoot}/bip-runtime.manifest.json`, "utf8"));
fs.writeFileSync(statePath, `${JSON.stringify({ platform, runtimeRoot, runtimeVersion: manifest.version, initializedAt: new Date().toISOString() }, null, 2)}\n`);
console.log(JSON.stringify({ platform, runtimeRoot, runtimeVersion: manifest.version, initialized: true }, null, 2));
NODE
