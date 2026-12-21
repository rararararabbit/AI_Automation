#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { findRuntimeHtmlMirrors } from "./find-runtime-html-mirrors.mjs";

const projectRoot = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const distDir = path.join(projectRoot, "dist");
const indexPath = path.join(distDir, "index.html");

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (arg.startsWith("--")) {
    const key = arg.slice(2);
    const next = process.argv[index + 1];
    if (next && !next.startsWith("--")) {
      args.set(key, next);
      index += 1;
    } else {
      args.set(key, "true");
    }
  }
}

const pageId = args.get("page-id") || "";
const mustContain = collectArgs("must-contain");
const forbidStandaloneOutputs = args.has("forbid-standalone-outputs");
const errors = [];
let assetRefs = [];

if (!fs.existsSync(indexPath)) {
  errors.push("dist/index.html not found. Run npm run build first.");
} else {
  const html = fs.readFileSync(indexPath, "utf8");
  assetRefs = [
    ...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/g)
  ].map((match) => match[1]);

  for (const ref of assetRefs) {
    if (/^(https?:|data:|blob:|#)/.test(ref)) continue;
    const cleanRef = ref.replace(/^\.\//, "").split("?")[0].split("#")[0];
    const assetPath = path.join(distDir, cleanRef);
    if (!fs.existsSync(assetPath)) errors.push(`build asset referenced by index.html is missing: ${ref}`);
  }

  if (pageId && !html.includes(`id="${pageId}"`) && !html.includes(`#${pageId}`)) {
    errors.push(`page id not found in dist/index.html: ${pageId}`);
  }
}

writeBundleBudget(assetRefs);

const jsBundle = readJsBundle();
for (const expected of mustContain) {
  if (!jsBundle.includes(expected)) {
    errors.push(`expected build JS to contain: ${expected}`);
  }
}

if (forbidStandaloneOutputs) {
  const staleHtml = findRuntimeHtmlMirrors(projectRoot);
  if (staleHtml.length) {
    errors.push(`runtime contains user HTML that must stay in project .bip-design/outputs: ${staleHtml.join(", ")}`);
  }
}

if (errors.length) {
  console.error("Build output validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(JSON.stringify({ dist: distDir, pageId, valid: true }, null, 2));

function collectArgs(name) {
  const values = [];
  for (let index = 2; index < process.argv.length; index += 1) {
    if (process.argv[index] === `--${name}` && process.argv[index + 1]) {
      values.push(process.argv[index + 1]);
      index += 1;
    }
  }
  return values;
}

function readJsBundle() {
  const assetsDir = path.join(distDir, "assets");
  if (!fs.existsSync(assetsDir)) return "";
  return fs
    .readdirSync(assetsDir)
    .filter((fileName) => fileName.endsWith(".js"))
    .map((fileName) => fs.readFileSync(path.join(assetsDir, fileName), "utf8"))
    .join("\n");
}

function writeBundleBudget(initialRefs) {
  const assetsDir = path.join(distDir, "assets");
  if (!fs.existsSync(assetsDir)) return;
  const initialNames = new Set(
    initialRefs.map((ref) => path.basename(ref.split("?")[0].split("#")[0]))
  );
  const assets = fs
    .readdirSync(assetsDir)
    .filter((fileName) => /\.(?:js|css)$/.test(fileName))
    .map((fileName) => {
      const content = fs.readFileSync(path.join(assetsDir, fileName));
      return {
        file: fileName,
        type: path.extname(fileName).slice(1),
        initial: initialNames.has(fileName),
        raw_bytes: content.byteLength,
        gzip_bytes: gzipSync(content).byteLength,
      };
    })
    .sort((left, right) => right.raw_bytes - left.raw_bytes);
  const initialJs = assets.filter((asset) => asset.initial && asset.type === "js");
  const initialCss = assets.filter((asset) => asset.initial && asset.type === "css");
  const thresholds = {
    largest_initial_js_raw_bytes: 3_000_000,
    largest_initial_css_raw_bytes: 1_250_000,
    total_initial_gzip_bytes: 1_150_000,
  };
  const observed = {
    largest_initial_js_raw_bytes: Math.max(0, ...initialJs.map((asset) => asset.raw_bytes)),
    largest_initial_css_raw_bytes: Math.max(0, ...initialCss.map((asset) => asset.raw_bytes)),
    total_initial_gzip_bytes: [...initialJs, ...initialCss].reduce((sum, asset) => sum + asset.gzip_bytes, 0),
  };
  const valid = Object.entries(thresholds).every(([key, limit]) => observed[key] <= limit);
  const report = {
    schema_version: "1.0",
    generated_at: new Date().toISOString(),
    valid,
    thresholds,
    observed,
    accepted_constraints: [
      "TinperNext and TinperNextPro base styles remain a shared initial CSS dependency.",
      "Template previews, reference gallery, and business examples are emitted as on-demand chunks.",
    ],
    assets,
  };
  const reportDir = path.join(projectRoot, "reports");
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "bundle-budget.json"), `${JSON.stringify(report, null, 2)}\n`);
  if (!valid) errors.push("bundle budget exceeded; see reports/bundle-budget.json");
}
