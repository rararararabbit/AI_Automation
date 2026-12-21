#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const projectRoot = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const manifestPath = path.join(projectRoot, "bip-runtime.manifest.json");
const errors = [];

if (!fs.existsSync(manifestPath)) {
  errors.push("bip-runtime.manifest.json not found.");
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.name !== "bip-ui-kit-runtime") errors.push(`unexpected runtime name: ${manifest.name}`);
  if (!manifest.version) errors.push("runtime version is missing.");
  for (const fileName of manifest.requiredFiles || []) {
    if (!fs.existsSync(path.join(projectRoot, fileName))) errors.push(`required runtime file is missing: ${fileName}`);
  }
}

const cssPath = path.join(projectRoot, "src", "standard-runtime.css");
if (fs.existsSync(cssPath)) {
  const css = fs.readFileSync(cssPath, "utf8");
  const rules = [
    {
      name: "standard stage fills available width",
      pattern: /\.bip-standard-scale-stage\s*\{[\s\S]*?width:\s*100%;[\s\S]*?max-width:\s*none;/
    },
    {
      name: "standard canvas no longer proportionally scales",
      pattern: /\.bip-standard-scale-canvas\s*\{[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;[\s\S]*?transform:\s*none;/
    },
    {
      name: "standard frame fills the responsive canvas",
      pattern: /\.bip-standard-frame\s*\{[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;/
    },
    {
      name: "standard top navigation background spans the fluid frame",
      pattern: /\.bip-standard-frame::before\s*\{[\s\S]*?left:\s*0;[\s\S]*?right:\s*0;[\s\S]*?height:\s*64px;/
    },
    {
      name: "standard active tab stays inside the 64px top navigation",
      pattern: /\.bip-standard-shell-active-tab\s*\{[\s\S]*?top:\s*40px;[\s\S]*?height:\s*24px;[\s\S]*?line-height:\s*24px;/
    },
    {
      name: "standard main fills the preview frame",
      pattern: /\.bip-standard-main\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?display:\s*flex;/
    },
    {
      name: "table pagination pins to table bottom",
      pattern: /\.bip-standard-table-panel \.wui-table-page-right,[\s\S]*?\.source-template-table \.wui-table-page-right\s*\{[\s\S]*?position:\s*absolute !important;[\s\S]*?bottom:\s*0;/
    },
    {
      name: "detail page fills the standard main area",
      pattern: /\.bip-detail-page\s*\{[\s\S]*?flex:\s*1 1 auto;[\s\S]*?height:\s*100%;[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;/
    },
    {
      name: "detail tabs consume remaining vertical space",
      pattern: /\.bip-detail-tabs\s*\{[\s\S]*?flex:\s*1 1 auto;[\s\S]*?min-height:\s*0;[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;/
    },
    {
      name: "detail table holds the total row at its bottom",
      pattern: /\.bip-detail-table\s*\{[\s\S]*?position:\s*relative;[\s\S]*?flex:\s*1 1 auto;[\s\S]*?min-height:\s*0;/
    },
    {
      name: "detail total row is pinned to the table bottom",
      pattern: /\.bip-detail-total\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?bottom:\s*0;/
    },
    {
      name: "detail bottom actions stay in the bottom flow",
      pattern: /\.bip-detail-bottom-actions\s*\{[\s\S]*?flex:\s*0 0 50px;[\s\S]*?height:\s*50px;/
    },
    {
      name: "detail audit footer stays in the bottom flow",
      pattern: /\.bip-detail-footer\s*\{[\s\S]*?flex:\s*0 0 30px;[\s\S]*?height:\s*30px;/
    }
  ];

  for (const rule of rules) {
    if (!rule.pattern.test(css)) errors.push(`runtime layout rule is missing: ${rule.name}`);
  }
  if (/scale\(calc\(100cqw \/ 1440px\)\)/.test(css)) {
    errors.push("legacy proportional standard-page scaling is still present.");
  }
} else {
  errors.push("src/standard-runtime.css not found.");
}

const localPathPattern = /\/Users\/yonyou|file:\/\/\/Users\/yonyou/;
for (const relativePath of ["index.html", "src/main.tsx", "src/ListTemplatePages.tsx", "src/DetailTemplatePages.tsx"]) {
  const filePath = path.join(projectRoot, relativePath);
  if (!fs.existsSync(filePath)) continue;
  if (localPathPattern.test(fs.readFileSync(filePath, "utf8"))) {
    errors.push(`local absolute path found in runtime file: ${relativePath}`);
  }
}

if (errors.length) {
  console.error("BIP runtime validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
console.log(JSON.stringify({ name: manifest.name, version: manifest.version, valid: true }, null, 2));
