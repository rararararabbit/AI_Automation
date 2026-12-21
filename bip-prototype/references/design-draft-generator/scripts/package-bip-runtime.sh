#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="${BIP_UI_KIT_DIR:-$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit}"
OUT_DIR="${BIP_RUNTIME_PACKAGE_DIR:-$ROOT_DIR/packages}"
STAMP="$(date +%Y%m%d-%H%M%S)"
PACKAGE_NAME="${BIP_RUNTIME_PACKAGE_NAME:-bip-ui-kit-runtime-$STAMP}"
PACKAGE_MODE="${BIP_RUNTIME_PACKAGE_MODE:-lean}"
STAGE_DIR="$OUT_DIR/$PACKAGE_NAME"
ARCHIVE_PATH="$OUT_DIR/$PACKAGE_NAME.tar.gz"

if [ "$PACKAGE_MODE" != "lean" ] && [ "$PACKAGE_MODE" != "offline" ]; then
  echo "Unsupported BIP_RUNTIME_PACKAGE_MODE=$PACKAGE_MODE. Use lean or offline." >&2
  exit 1
fi

if [ ! -f "$APP_DIR/bip-runtime.manifest.json" ]; then
  echo "BIP runtime manifest not found: $APP_DIR/bip-runtime.manifest.json" >&2
  exit 1
fi

(cd "$APP_DIR" && node scripts/validate-bip-runtime.mjs)

node - "$APP_DIR" <<'NODE'
const fs = require("fs");
const path = require("path");

const runtimeDir = path.resolve(process.argv[2]);
const forbidden = [
  "采购定标审批",
  "定标审批",
  "多角贸易",
  "purchase-bid",
  "multilateral",
  "staged-sales",
  "sales-contract",
  "unified-writeoff",
  "purchaseOrderReactPage",
  "stagedSalesInvoiceReactPage",
  "multilateralTradeDispatchLogReactPage",
  "salesContractReceiveAgreementReactPage",
  "unifiedWriteoffWorkbenchReactPage",
];
const files = ["index.html", "src/main.tsx", "assets/app.js"];
for (const relativeFile of files) {
  const filePath = path.join(runtimeDir, relativeFile);
  if (!fs.existsSync(filePath)) continue;
  const text = fs.readFileSync(filePath, "utf8");
  const matches = forbidden.filter((marker) => text.includes(marker));
  if (matches.length) {
    throw new Error(`runtime contains historical page instance markers in ${relativeFile}: ${matches.join(", ")}`);
  }
}
NODE

mkdir -p "$OUT_DIR"
rm -rf "$STAGE_DIR" "$ARCHIVE_PATH"
mkdir -p "$STAGE_DIR"

rsync -a \
  --exclude '.DS_Store' \
  --exclude '._*' \
  --exclude '__MACOSX' \
  --exclude '.preview' \
  --exclude 'artifacts' \
  --exclude 'outputs/*.html' \
  --exclude 'outputs/*.zip' \
  --exclude 'public/outputs/*.html' \
  --exclude 'public/outputs/*.zip' \
  --exclude 'dist' \
  --exclude 'node_modules' \
  "$APP_DIR/" "$STAGE_DIR/"

if [ -d "$ROOT_DIR/assets" ]; then
  mkdir -p "$STAGE_DIR/docs/root-assets"
  rsync -a \
    --exclude '.DS_Store' \
    --exclude '._*' \
    --exclude '__MACOSX' \
    "$ROOT_DIR/assets/" "$STAGE_DIR/docs/root-assets/"
fi

REFERENCE_SOURCE_DIR="$ROOT_DIR/Tinper-UI-Kit/references"
if [ -d "$REFERENCE_SOURCE_DIR" ]; then
  shopt -s nullglob
  for demo_dir in "$REFERENCE_SOURCE_DIR"/*/demos; do
    component_name="$(basename "$(dirname "$demo_dir")")"
    mkdir -p "$STAGE_DIR/docs/tinper-reference-demos/$component_name/demos"
    rsync -a \
      --exclude '.DS_Store' \
      --exclude '._*' \
      --exclude '__MACOSX' \
      "$demo_dir/" "$STAGE_DIR/docs/tinper-reference-demos/$component_name/demos/"
  done
  shopt -u nullglob
fi

if [ "$PACKAGE_MODE" = "offline" ]; then
  bash "$ROOT_DIR/scripts/ensure-bip-ui-kit-deps.sh" "$STAGE_DIR"
  (cd "$STAGE_DIR" && npm run build && node scripts/validate-build-output.mjs --forbid-standalone-outputs)
else
  rm -rf "$STAGE_DIR/node_modules" "$STAGE_DIR/dist"
fi

(cd "$OUT_DIR" && tar -czf "$ARCHIVE_PATH" "$PACKAGE_NAME")
rm -rf "$STAGE_DIR"

VERIFY_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bip-runtime-validate.XXXXXX")"
trap 'rm -rf "$VERIFY_DIR"' EXIT
tar -xzf "$ARCHIVE_PATH" -C "$VERIFY_DIR"
(cd "$VERIFY_DIR/$PACKAGE_NAME" && node scripts/validate-bip-runtime.mjs)
if find "$VERIFY_DIR/$PACKAGE_NAME" \( -name '._*' -o -name '.DS_Store' -o -name '__MACOSX' \) | grep -q .; then
  echo "Runtime package validation failed: macOS metadata files were packaged." >&2
  exit 1
fi
if [ -d "$REFERENCE_SOURCE_DIR" ] && find "$REFERENCE_SOURCE_DIR" -path '*/demos/*.md' | grep -q .; then
  if ! find "$VERIFY_DIR/$PACKAGE_NAME/docs/tinper-reference-demos" -path '*/demos/*.md' | grep -q .; then
    echo "Runtime package validation failed: Tinper reference demos were not packaged." >&2
    exit 1
  fi
fi

printf '%s\n' "$ARCHIVE_PATH"
