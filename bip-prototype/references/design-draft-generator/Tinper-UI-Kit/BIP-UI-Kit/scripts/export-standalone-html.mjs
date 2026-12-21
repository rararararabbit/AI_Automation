import { readState, assertReadyForProduction } from "./workflow-state.mjs";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { validateStandaloneHtml } from "./validate-standalone-html.mjs";
import { resolveUserHtmlOutput } from "./resolve-user-html-output.mjs";

const projectRoot = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const distDir = path.join(projectRoot, "dist");
const assetsDir = path.join(distDir, "assets");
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

// User-page export always requires the project-local review receipts.
const workflowPath = path.join(projectRoot, "..", "workflow-state.json");
try { assertReadyForProduction({state: readState(workflowPath)}); }
catch (error) { console.error(`Workflow confirmation blocked: ${error.message}`); process.exit(1); }

const pageId = args.get("page-id") || args.get("hash") || "";
const outName = args.get("out") || args.get("output") || "";
const title = args.get("title") || "BIP 标准页面草案";

if (!pageId || !outName) {
  console.error("Usage: node scripts/export-standalone-html.mjs --page-id <hash-id> --out <file.html>");
  process.exit(1);
}

if (!fs.existsSync(indexPath)) {
  console.error("dist/index.html not found. Run npm run build before exporting standalone HTML.");
  process.exit(1);
}

let outputFile;
try {
  outputFile = resolveUserHtmlOutput(projectRoot, outName);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const mimeByExt = {
  ".css": "text/css",
  ".gif": "image/gif",
  ".html": "text/html",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

const assetDataUrlCache = new Map();

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mimeFor(filePath) {
  return mimeByExt[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function dataUrlFor(filePath) {
  const normalizedPath = path.resolve(filePath);
  if (!assetDataUrlCache.has(normalizedPath)) {
    const mime = mimeFor(normalizedPath);
    const content = fs.readFileSync(normalizedPath);
    assetDataUrlCache.set(normalizedPath, `data:${mime};base64,${content.toString("base64")}`);
  }
  return assetDataUrlCache.get(normalizedPath);
}

function assetPathFromRef(ref, baseDir) {
  if (/^(data:|https?:|blob:|#)/.test(ref)) return null;
  const cleanRef = ref.split("#")[0].split("?")[0];
  if (cleanRef.startsWith("/assets/")) {
    return path.join(distDir, cleanRef.slice(1));
  }
  if (cleanRef.startsWith("assets/")) {
    return path.join(distDir, cleanRef);
  }
  return path.resolve(baseDir, cleanRef);
}

function inlineCssUrls(css, cssFilePath) {
  const cssDir = path.dirname(cssFilePath);
  return css.replace(/url\(([^)]+)\)/g, (full, rawValue) => {
    const ref = rawValue.trim().replace(/^['"]|['"]$/g, "");
    const assetPath = assetPathFromRef(ref, cssDir);
    if (!assetPath || !fs.existsSync(assetPath)) return full;
    return `url("${dataUrlFor(assetPath)}")`;
  });
}

function inlineJsAssetRefs(js) {
  if (!fs.existsSync(assetsDir)) return js;
  const assets = fs.readdirSync(assetsDir).filter((asset) => fs.statSync(path.join(assetsDir, asset)).isFile());
  let output = js;

  for (const assetName of assets) {
    const assetPath = path.join(assetsDir, assetName);
    const dataUrl = dataUrlFor(assetPath);
    const refs = [`./${assetName}`, `/assets/${assetName}`, `assets/${assetName}`, assetName];
    for (const ref of refs) {
      output = output.replace(new RegExp(escapeRegExp(ref), "g"), dataUrl);
    }
  }

  return output;
}

function readAssetFromDistRef(ref) {
  const cleanRef = ref.replace(/^\.\//, "");
  const filePath = path.join(distDir, cleanRef);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Referenced build asset not found: ${ref}`);
  }
  return filePath;
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function extractPageSection(sourceHtml, targetPageId) {
  const sectionPattern = new RegExp(
    `<(section|article)\\b(?=[^>]*\\bid=["']${escapeRegExp(targetPageId)}["'])[\\s\\S]*?<\\/\\1>`,
    "i"
  );
  const match = sourceHtml.match(sectionPattern);
  if (!match) {
    throw new Error(`Page section or article not found in dist/index.html: ${targetPageId}`);
  }
  return match[0];
}

function extractRuntimeMount(sectionHtml) {
  const runtimeNodeMatch = sectionHtml.match(/<([a-z0-9-]+)\b([^>]*\bdata-source-runtime=["']react-components["'][^>]*)>/i);
  if (!runtimeNodeMatch) {
    throw new Error(`React runtime mount node not found for page: ${pageId}`);
  }

  const tagName = runtimeNodeMatch[1];
  const attrs = runtimeNodeMatch[2];
  const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
  if (!idMatch) {
    throw new Error(`React runtime mount node is missing id for page: ${pageId}`);
  }

  const classMatch = attrs.match(/\bclass=["']([^"']+)["']/i);
  const classAttr = classMatch ? ` class="${escapeHtml(classMatch[1])}"` : "";
  return { tagName, id: idMatch[1], classAttr };
}

let sourceHtml = fs.readFileSync(indexPath, "utf8");
const pageSection = extractPageSection(sourceHtml, pageId);
const runtimeMount = extractRuntimeMount(pageSection);

const moduleScriptMatches = [...sourceHtml.matchAll(/<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["']([^"']+)["'])[^>]*><\/script>/g)];
const stylesheetMatches = [...sourceHtml.matchAll(/<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["']([^"']+)["'])[^>]*>/g)];

if (!moduleScriptMatches.length) {
  throw new Error("No module script entry found in dist/index.html.");
}

let inlineStyles = "";
for (const match of stylesheetMatches) {
  const cssFile = readAssetFromDistRef(match[1]);
  const css = fs.readFileSync(cssFile, "utf8");
  inlineStyles += `\n/* ${path.basename(cssFile)} */\n${inlineCssUrls(css, cssFile)}\n`;
}

let inlineModules = "";
for (const match of moduleScriptMatches) {
  const jsFile = readAssetFromDistRef(match[1]);
  const js = fs.readFileSync(jsFile, "utf8");
  inlineModules += `\n/* ${path.basename(jsFile)} */\n${inlineJsAssetRefs(js)}\n`;
}

// Inline module text may contain HTML examples or template strings. Escape raw
// closing script tags so the browser does not terminate the standalone script
// early and parse the remaining JavaScript as extra HTML documents.
inlineModules = inlineModules.replace(/<\/script/gi, "<\\/script");

const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <script>
      window.__BIP_STANDALONE_PAGE_ID__ = ${JSON.stringify(pageId)};
      if (!location.hash) {
        history.replaceState(null, "", location.pathname + location.search + "#${pageId}");
      }
    </script>
    <style>${inlineStyles}
    </style>
  </head>
  <body data-page-id="${escapeHtml(pageId)}" data-standalone="true">
    <${runtimeMount.tagName} id="${escapeHtml(runtimeMount.id)}"${runtimeMount.classAttr} data-source-runtime="react-components"></${runtimeMount.tagName}>
    <script type="module">${inlineModules}
    </script>
  </body>
</html>
`;

const validationErrors = validateStandaloneHtml(html, pageId);
if (validationErrors.length) {
  console.error("Standalone HTML export validation failed:");
  for (const error of validationErrors) console.error(`- ${error}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, html);

const primaryOutput = outputFile;
const stats = fs.statSync(primaryOutput);

console.log(JSON.stringify(
  {
    pageId,
    output: primaryOutput,
    sizeMB: Number((stats.size / 1024 / 1024).toFixed(2)),
    deliveryMode: "external-file",
    standalone: true
  },
  null,
  2
));
