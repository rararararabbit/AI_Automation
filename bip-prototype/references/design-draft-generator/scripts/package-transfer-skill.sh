#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${BIP_SKILL_PACKAGE_DIR:-$ROOT_DIR/packages}"
STAMP="$(date +%Y%m%d-%H%M%S)"
PACKAGE_MODE="${BIP_SKILL_PACKAGE_MODE:-lean}"
RELEASE_VERSION="${BIP_RELEASE_VERSION:-$(node -e 'const fs=require("fs"); const p="skill.manifest.json"; process.stdout.write(fs.existsSync(p) ? JSON.parse(fs.readFileSync(p,"utf8")).skillVersion : "2026.08.11");')}"
PACKAGE_NAME="${BIP_SKILL_PACKAGE_NAME:-yonbip-ue-design-draft-generator-$RELEASE_VERSION-$PACKAGE_MODE}"
STAGE_DIR="$OUT_DIR/$PACKAGE_NAME"
ARCHIVE_PATH="$OUT_DIR/$PACKAGE_NAME.tar.gz"
APP_DIR="$ROOT_DIR/Tinper-UI-Kit/BIP-UI-Kit"
SIBLING_APP_DIR="$(cd "$ROOT_DIR/.." && pwd)/Tinper-UI-Kit/BIP-UI-Kit"

if [ "$PACKAGE_MODE" != "core" ] && [ "$PACKAGE_MODE" != "lean" ] && [ "$PACKAGE_MODE" != "offline" ]; then
  echo "Unsupported BIP_SKILL_PACKAGE_MODE=$PACKAGE_MODE. Use core, lean, or offline." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
rm -rf "$STAGE_DIR" "$ARCHIVE_PATH"
mkdir -p "$STAGE_DIR"

RSYNC_EXCLUDES=(
  --exclude '.DS_Store'
  --exclude '._*'
  --exclude '__MACOSX'
  --exclude '.preview'
  --exclude '.bip-design'
  --exclude '.bip-bootstrap-state.json'
  --exclude 'reports'
  --exclude '*.zip'
  --exclude 'packages'
  --exclude 'releases'
  --exclude 'outputs'
  --exclude 'previews'
  --exclude 'previews/purchase-order-*.html'
  --exclude 'enterprise-ui-system'
  --exclude 'enterprise-ui-system/design-preview-app/node_modules'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/artifacts'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/reports'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/node_modules'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/outputs/*.html'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/outputs/*.zip'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/public/outputs/*.html'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/public/outputs/*.zip'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/dist/outputs/*.html'
  --exclude 'Tinper-UI-Kit/BIP-UI-Kit/dist/outputs/*.zip'
  --exclude 'Tinper-UI-Kit/references/*/demos'
)

if [ "$PACKAGE_MODE" = "core" ]; then
  RSYNC_EXCLUDES+=(--exclude 'Tinper-UI-Kit/BIP-UI-Kit')
fi

rsync -a "${RSYNC_EXCLUDES[@]}" "$ROOT_DIR/" "$STAGE_DIR/"

APP_STAGE_DIR="$STAGE_DIR/Tinper-UI-Kit/BIP-UI-Kit"
HAS_RUNTIME=0
if [ -d "$APP_STAGE_DIR" ]; then
  HAS_RUNTIME=1
fi

find "$STAGE_DIR/outputs" -maxdepth 1 -type f -name '*.html' -delete 2>/dev/null || true

if [ "$HAS_RUNTIME" -eq 1 ]; then
  if [ -d "$ROOT_DIR/assets" ]; then
    mkdir -p "$APP_STAGE_DIR/docs/root-assets"
    rsync -a \
      --exclude '.DS_Store' \
      --exclude '._*' \
      --exclude '__MACOSX' \
      "$ROOT_DIR/assets/" "$APP_STAGE_DIR/docs/root-assets/"
  fi

  REFERENCE_SOURCE_DIR="$ROOT_DIR/Tinper-UI-Kit/references"
  if [ -d "$REFERENCE_SOURCE_DIR" ]; then
    shopt -s nullglob
    for demo_dir in "$REFERENCE_SOURCE_DIR"/*/demos; do
      component_name="$(basename "$(dirname "$demo_dir")")"
      mkdir -p "$APP_STAGE_DIR/docs/tinper-reference-demos/$component_name/demos"
      rsync -a \
        --exclude '.DS_Store' \
        --exclude '._*' \
        --exclude '__MACOSX' \
        "$demo_dir/" "$APP_STAGE_DIR/docs/tinper-reference-demos/$component_name/demos/"
    done
    shopt -u nullglob
  fi

node - "$APP_STAGE_DIR" <<'NODE'
const fs = require("fs");
const path = require("path");

const appDir = process.argv[2];
const srcDir = path.join(appDir, "src");
const generatedComponents = fs.existsSync(srcDir)
  ? fs
      .readdirSync(srcDir)
      .filter((fileName) => /^[A-Z].*Page\.tsx$/.test(fileName))
      .map((fileName) => fileName.replace(/\.tsx$/, ""))
  : [];

for (const componentName of generatedComponents) {
  const filePath = path.join(srcDir, `${componentName}.tsx`);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

const mainPath = path.join(srcDir, "main.tsx");
if (fs.existsSync(mainPath)) {
  let main = fs.readFileSync(mainPath, "utf8");
  const generatedMounts = new Set();
  for (const componentName of generatedComponents) {
    main = main.replace(new RegExp(`^import ${componentName} from "\\./${componentName}";\\n`, "m"), "");
    main = main.replace(
      new RegExp(`^const ${componentName} = React\\.lazy\\(\\(\\) => import\\("\\./${componentName}"\\)\\);\\n`, "m"),
      ""
    );
    const mountEntryPattern = new RegExp(
      `^\\s*\\{[^\\n]*node: (\\w+),\\s*render: \\(\\) => <${componentName} \\/>[^\\n]*\\n`,
      "m"
    );
    const mountEntry = main.match(mountEntryPattern);
    if (mountEntry) generatedMounts.add(mountEntry[1]);
    main = main.replace(mountEntryPattern, "");
    main = main.replace(
      new RegExp(`\\nif \\((\\w+)\\) \\{[\\s\\S]*?<${componentName}\\b[\\s\\S]*?\\n\\}\\n`, "g"),
      (_block, mount) => {
        generatedMounts.add(mount);
        return "\n";
      }
    );
  }
  for (const mount of generatedMounts) {
    main = main.replace(new RegExp(`^const ${mount} = document\\.querySelector\\("[^"]+"\\);\\n`, "m"), "");
  }
  fs.writeFileSync(mainPath, main);
}

const indexPath = path.join(appDir, "index.html");
if (fs.existsSync(indexPath)) {
  let html = fs.readFileSync(indexPath, "utf8");
  const generatedSections = new Set([
    "generated-pages",
    // Historical instances that were previously embedded in the runtime shell.
    "purchase-order-page",
    "purchase-bid-approval-page",
    "purchase-bid-approval-detail-page",
    "sales-contract-receive-agreement-page",
    "staged-sales-invoice-page",
    "unified-writeoff-workbench-page",
    "multilateral-trade-dispatch-log-page",
  ]);
  const generatedNavStart = html.indexOf('href="#generated-pages"');
  if (generatedNavStart >= 0) {
    const generatedNavHtml = html.slice(generatedNavStart);
    for (const match of generatedNavHtml.matchAll(/<a href="#([^"]+)" class="nav-sub">/g)) {
      generatedSections.add(match[1]);
    }
  }
  for (const id of generatedSections) {
    html = html.replace(new RegExp(`\\n\\s*<a href="#${id}"[^>]*>[\\s\\S]*?<\\/a>`, "g"), "");
    html = html.replace(new RegExp(`\\n\\s*<section id="${id}" class="section">[\\s\\S]*?\\n\\s*<\\/section>`, "g"), "");
  }
  fs.writeFileSync(indexPath, html);
}

const legacyAssetScriptPath = path.join(appDir, "assets", "app.js");
if (fs.existsSync(legacyAssetScriptPath)) {
  let script = fs.readFileSync(legacyAssetScriptPath, "utf8");
  script = script.replace(/const generatedPageSeeds = \[[\s\S]*?\];/, "const generatedPageSeeds = [];");
  fs.writeFileSync(legacyAssetScriptPath, script);
}

const legacyAssetStylePath = path.join(appDir, "assets", "styles.css");
if (fs.existsSync(legacyAssetStylePath)) {
  let style = fs.readFileSync(legacyAssetStylePath, "utf8");
  style = style.replace(/\.section#[a-z0-9-]+-page,\n/g, "");
  fs.writeFileSync(legacyAssetStylePath, style);
}

const publicLegacyAssetStylePath = path.join(appDir, "public", "assets", "styles.css");
if (fs.existsSync(publicLegacyAssetStylePath)) {
  let style = fs.readFileSync(publicLegacyAssetStylePath, "utf8");
  style = style.replace(/\.section#[a-z0-9-]+-page,\n/g, "");
  fs.writeFileSync(publicLegacyAssetStylePath, style);
}

const packageJsonPath = path.join(appDir, "package.json");
if (fs.existsSync(packageJsonPath)) {
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  if (packageJson.scripts) {
    const keptExportScripts = new Set(["export:page", "export:standalone"]);
    for (const scriptName of Object.keys(packageJson.scripts)) {
      if (scriptName.startsWith("export:") && !keptExportScripts.has(scriptName)) {
        delete packageJson.scripts[scriptName];
      }
    }
  }
  fs.writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
}

for (const dir of ["outputs", "public/outputs", "dist/outputs"]) {
  const outputDir = path.join(appDir, dir);
  if (!fs.existsSync(outputDir)) continue;
  for (const entry of fs.readdirSync(outputDir)) {
    if (entry.endsWith(".html")) fs.unlinkSync(path.join(outputDir, entry));
  }
}

const distDir = path.join(appDir, "dist");
if (fs.existsSync(distDir)) fs.rmSync(distDir, { recursive: true, force: true });
NODE

  (cd "$APP_STAGE_DIR" && node scripts/validate-bip-runtime.mjs)
fi

node - "$STAGE_DIR/skill.manifest.json" "$PACKAGE_MODE" <<'NODE'
const fs = require("fs");
const [manifestPath, mode] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.name !== "yonbip-ue-design-draft-generator") throw new Error("skill manifest name mismatch");
if (!manifest.skillVersion || !manifest.runtimeVersion) throw new Error("skill manifest versions are required");
if (mode === "lean" && manifest.defaultPackageMode !== "lean") throw new Error("lean package must be the default mode");
NODE

if [ "$PACKAGE_MODE" = "core" ]; then
  node - "$STAGE_DIR/package_manifest.json" "$STAGE_DIR/skill.manifest.json" <<'NODE'
const fs = require("fs");
const packageManifest = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const skillManifest = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
if (packageManifest.packageType !== "skill-core") throw new Error("core package manifest type mismatch");
if (packageManifest.skill !== skillManifest.name) throw new Error("core package skill mismatch");
if (packageManifest.skillVersion !== skillManifest.skillVersion) throw new Error("core package version mismatch");
if (!packageManifest.runtimeVersion || !packageManifest.installer || !packageManifest.firstUseBootstrap) throw new Error("core package runtime installer metadata missing");
NODE
fi

if [ "$PACKAGE_MODE" = "offline" ]; then
  if [ "$HAS_RUNTIME" -ne 1 ]; then
    echo "Offline package mode requires BIP-UI-Kit runtime." >&2
    exit 1
  fi
  NODE_MODULES_SOURCE=""
  if [ -x "$APP_DIR/node_modules/.bin/vite" ]; then
    NODE_MODULES_SOURCE="$(cd "$APP_DIR/node_modules" && pwd -P)"
  elif [ -x "$SIBLING_APP_DIR/node_modules/.bin/vite" ]; then
    NODE_MODULES_SOURCE="$(cd "$SIBLING_APP_DIR/node_modules" && pwd -P)"
  fi

  if [ -n "$NODE_MODULES_SOURCE" ]; then
    mkdir -p "$APP_STAGE_DIR"
    rsync -a \
      --exclude '.DS_Store' \
      --exclude '._*' \
      --exclude '__MACOSX' \
      --exclude '.cache' \
      --exclude 'playwright' \
      --exclude 'playwright-core' \
      "$NODE_MODULES_SOURCE/" "$APP_STAGE_DIR/node_modules/"
    if [ -d "/private/tmp/bip-vite5-toolchain/node_modules" ]; then
      rsync -a \
        --exclude '.DS_Store' \
        --exclude '._*' \
        --exclude '__MACOSX' \
        "/private/tmp/bip-vite5-toolchain/node_modules/" "$APP_STAGE_DIR/node_modules/"
    fi
    if [ -L "$APP_STAGE_DIR/node_modules/vite" ]; then
      VITE_SOURCE="$(cd "$(dirname "$NODE_MODULES_SOURCE/vite")" && pwd)/$(readlink "$NODE_MODULES_SOURCE/vite")"
      if [ -d "$VITE_SOURCE" ]; then
        rm -f "$APP_STAGE_DIR/node_modules/vite"
        cp -R "$VITE_SOURCE" "$APP_STAGE_DIR/node_modules/vite"
      fi
    fi
    mkdir -p "$APP_STAGE_DIR/node_modules/.bin"
    rm -f "$APP_STAGE_DIR/node_modules/.bin/vite"
    cat > "$APP_STAGE_DIR/node_modules/.bin/vite" <<'EOF'
#!/usr/bin/env node
import("../vite/bin/vite.js");
EOF
    chmod +x "$APP_STAGE_DIR/node_modules/.bin/vite"
    PNPM_DIR="$APP_STAGE_DIR/node_modules/.pnpm"
    ROOT_NODE_MODULES="$APP_STAGE_DIR/node_modules"
    if [ -d "$PNPM_DIR" ]; then
      for package_node_modules in "$PNPM_DIR"/*/node_modules; do
        [ -d "$package_node_modules" ] || continue
        for dep in "$package_node_modules"/*; do
          [ -e "$dep" ] || continue
          dep_name="$(basename "$dep")"
          if [ "$dep_name" = ".bin" ]; then
            continue
          fi
          if [ "${dep_name#@}" != "$dep_name" ]; then
            mkdir -p "$ROOT_NODE_MODULES/$dep_name"
            for scoped_dep in "$dep"/*; do
              [ -e "$scoped_dep" ] || continue
              scoped_name="$(basename "$scoped_dep")"
              if [ ! -e "$ROOT_NODE_MODULES/$dep_name/$scoped_name" ]; then
                ln -s "$(realpath --relative-to="$ROOT_NODE_MODULES/$dep_name" "$scoped_dep" 2>/dev/null || python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))' "$scoped_dep" "$ROOT_NODE_MODULES/$dep_name")" "$ROOT_NODE_MODULES/$dep_name/$scoped_name"
              fi
            done
          elif [ ! -e "$ROOT_NODE_MODULES/$dep_name" ]; then
            ln -s "$(realpath --relative-to="$ROOT_NODE_MODULES" "$dep" 2>/dev/null || python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))' "$dep" "$ROOT_NODE_MODULES")" "$ROOT_NODE_MODULES/$dep_name"
          fi
        done
      done
    fi
    (cd "$APP_STAGE_DIR" && npm run build && node scripts/validate-build-output.mjs --forbid-standalone-outputs)
  else
    echo "Warning: node_modules not found. The package will require BIP_NPM_REGISTRY on the target computer." >&2
  fi
else
  if [ "$HAS_RUNTIME" -eq 1 ]; then
    rm -rf "$APP_STAGE_DIR/node_modules" "$APP_STAGE_DIR/dist"
    if [ ! -f "$APP_STAGE_DIR/package.json" ] || [ ! -f "$APP_STAGE_DIR/src/main.tsx" ]; then
      echo "$PACKAGE_MODE package validation failed: BIP-UI-Kit runtime source is incomplete." >&2
      exit 1
    fi
    node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))" "$APP_STAGE_DIR/package.json"
  fi
  if [ "$PACKAGE_MODE" = "core" ]; then
    echo "Core package mode: skipped BIP-UI-Kit runtime. Target computers must install a compatible runtime separately." >&2
  else
    echo "Lean package mode: skipped node_modules and dist. Target computers install dependencies via install.sh or BIP_NPM_REGISTRY." >&2
  fi
fi

if [ -d "$APP_STAGE_DIR/dist" ]; then
  rm -rf "$APP_STAGE_DIR/dist/outputs"
  mkdir -p "$APP_STAGE_DIR/dist/outputs"
fi

find "$STAGE_DIR" \
  \( -name '.DS_Store' -o -name '._*' -o -name '__MACOSX' \) \
  -delete

(cd "$OUT_DIR" && tar -czf "$ARCHIVE_PATH" "$PACKAGE_NAME")
rm -rf "$STAGE_DIR"

bash "$ROOT_DIR/scripts/validate-transfer-package.sh" "$ARCHIVE_PATH" "$PACKAGE_MODE" >&2

printf '%s\n' "$ARCHIVE_PATH"
