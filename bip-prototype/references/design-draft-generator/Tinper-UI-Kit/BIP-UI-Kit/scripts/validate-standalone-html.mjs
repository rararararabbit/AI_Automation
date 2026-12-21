#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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

  const file = args.get("file");
  const pageId = args.get("page-id") || "";

  if (!file) {
    console.error("Usage: node scripts/validate-standalone-html.mjs --file <file.html> [--page-id <hash-id>]");
    process.exit(1);
  }

  const filePath = path.resolve(file);
  if (!fs.existsSync(filePath)) {
    console.error(`Standalone HTML not found: ${filePath}`);
    process.exit(1);
  }

  const html = fs.readFileSync(filePath, "utf8");
  const errors = validateStandaloneHtml(html, pageId);

  if (errors.length) {
    console.error(`Standalone HTML validation failed: ${filePath}`);
    for (const error of errors) console.error(`- ${error}`);
    process.exit(1);
  }

  console.log(JSON.stringify({ file: filePath, pageId, valid: true }, null, 2));
}

export function validateStandaloneHtml(html, pageId = "") {
  const errors = [];
  const markupOnly = stripRawTextElements(html);
  const htmlOpenCount = countMatches(markupOnly, /<html\b/gi);
  const htmlCloseCount = countMatches(markupOnly, /<\/html>/gi);
  const moduleScriptCount = countMatches(markupOnly, /<script\b[^>]*type=["']module["'][^>]*>/gi);
  const styleCount = countMatches(markupOnly, /<style\b/gi);

  if (htmlOpenCount !== 1 || htmlCloseCount !== 1) {
    errors.push(`expected exactly one html document, found <html>: ${htmlOpenCount}, </html>: ${htmlCloseCount}`);
  }
  if (/<script\b[^>]*\bsrc=/i.test(markupOnly)) {
    errors.push("script src is not allowed in standalone HTML");
  }
  if (/<link\b[^>]*\brel=["']stylesheet["']/i.test(markupOnly)) {
    errors.push("external stylesheet link is not allowed in standalone HTML");
  }
  if (!styleCount) {
    errors.push("missing inline style block");
  }
  if (!moduleScriptCount) {
    errors.push("missing inline module script");
  }
  if (/\b(?:href|src)=["'](?:\.?\/|dist\/|assets\/|file:|https?:\/\/|localhost|127\.0\.0\.1)/i.test(markupOnly)) {
    errors.push("found external or local runtime resource reference");
  }
  for (const styleContent of extractRawText(html, "style")) {
    if (/url\((?!["']?data:)[^)]+\)/i.test(styleContent)) {
      errors.push("found non-inlined CSS url() reference");
      break;
    }
  }
  for (const scriptContent of extractRawText(html, "script")) {
    if (/new URL\(["'][^"']+\.(?:css|gif|jpe?g|js|png|svg|ttf|webp|woff2?)["']\s*,\s*import\.meta\.url\)/i.test(scriptContent)) {
      errors.push("found non-inlined JavaScript build asset URL");
      break;
    }
    if (hasUnresolvedRelativeModule(scriptContent)) {
      errors.push("found unresolved relative JavaScript module reference");
      break;
    }
  }
  if (pageId && !html.includes(`#${pageId}`) && !html.includes(pageId)) {
    errors.push(`page id not found in standalone HTML: ${pageId}`);
  }

  return errors;
}

function countMatches(value, regex) {
  return [...value.matchAll(regex)].length;
}

function stripRawTextElements(value) {
  return value
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, "<script$1></script>")
    .replace(/<style\b([^>]*)>[\s\S]*?<\/style>/gi, "<style$1></style>");
}

function extractRawText(value, tagName) {
  return [...value.matchAll(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "gi"))].map((match) => match[1]);
}

function hasUnresolvedRelativeModule(scriptContent) {
  const queue = [scriptContent];
  const visited = new Set();

  while (queue.length) {
    const source = queue.shift();
    if (!source || visited.has(source)) continue;
    visited.add(source);

    if (/["']\.\/?[^"']+\.js(?:\?[^"']*)?["']/i.test(source)) return true;

    for (const match of source.matchAll(/data:text\/javascript;base64,([A-Za-z0-9+/=]+)/gi)) {
      try {
        queue.push(Buffer.from(match[1], "base64").toString("utf8"));
      } catch {
        return true;
      }
    }
  }

  return false;
}
