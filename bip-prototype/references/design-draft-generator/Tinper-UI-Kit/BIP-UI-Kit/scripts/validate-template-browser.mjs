#!/usr/bin/env node

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { shellViewports as responsiveViewports, inspectStandardShell, validateStandardShell } from "./standard-shell-geometry.mjs";

const templateIds = [
  "template-standard-list",
  "template-tree-list",
  "template-left-table-right-card",
  "template-job-workbench",
  "template-master-detail-edit",
  "template-master-detail-browse",
  "template-tree-card-edit",
  "template-tree-card-browse",
  "template-flow-detail",
];

function readArg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function loadPlaywright() {
  const moduleDir = process.env.BIP_PLAYWRIGHT_MODULE_DIR;
  const require = moduleDir
    ? createRequire(path.join(path.resolve(moduleDir), "package.json"))
    : createRequire(import.meta.url);
  return require("playwright");
}

function templateUrl(baseUrl, templateId) {
  const url = new URL(baseUrl);
  url.hash = templateId;
  return url.href;
}

function compactMessage(message) {
  return message.replace(/\s+/g, " ").trim().slice(0, 500);
}

function uniqueMessages(messages) {
  const seen = new Set();
  return messages.filter((entry) => {
    const key = `${entry.template}:${entry.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function qaMarkdown(matrix) {
  const rows = matrix.templates
    .map(
      (entry) =>
        `| ${entry.id} | ${entry.mount ? "passed" : "failed"} | ${entry.shell ? "passed" : "failed"} | ${entry.interaction === null ? "skipped" : entry.interaction ? "passed" : "failed"} | ${entry.status} |`
    )
    .join("\n");
  const issues = matrix.console.errors.length + matrix.pageErrors.length;
  return `# Template Browser QA\n\nresult: ${matrix.valid ? "passed" : "failed"}\n\n- generated_at: ${matrix.generated_at}\n- templates: ${matrix.templates.length}\n- console_errors: ${matrix.console.errors.length}\n- page_errors: ${matrix.pageErrors.length}\n- blocking_issues: ${issues}\n\n| Template | Mount | Shell | Interaction | Result |\n| --- | --- | --- | --- | --- |\n${rows}\n\n## Console errors\n\n${
    matrix.console.errors.length
      ? matrix.console.errors.map((entry) => `- ${entry.template}: ${entry.message}`).join("\n")
      : "None."
  }\n\n## Page errors\n\n${
    matrix.pageErrors.length
      ? matrix.pageErrors.map((entry) => `- ${entry.template}: ${entry.message}`).join("\n")
      : "None."
  }\n`;
}

const baseUrl = readArg("--base-url", "http://127.0.0.1:5173/?preview=design");
const requestedPage = readArg("--page-id", "");
const shellOnly = process.argv.includes("--shell-only");
const pageIds = requestedPage ? [requestedPage] : templateIds;
if (pageIds.some((id) => !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id))) throw new Error("Invalid page id");
const outPath = path.resolve(readArg("--out", "reports/template-browser-matrix.json"));
const qaPath = path.resolve(readArg("--qa", "reports/template-browser-qa.md"));
const chromeExecutable =
  process.env.BIP_CHROME_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);

let browser;
try {
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({ headless: true, ...(chromeExecutable ? { executablePath: chromeExecutable } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  let activeTemplate = "startup";

  page.on("console", (message) => {
    const entry = { template: activeTemplate, message: compactMessage(message.text()) };
    if (message.type() === "error") consoleErrors.push(entry);
    if (message.type() === "warning") consoleWarnings.push(entry);
  });
  page.on("pageerror", (error) => {
    pageErrors.push({ template: activeTemplate, message: compactMessage(error.message) });
  });

  const templates = [];
  for (const id of pageIds) {
    activeTemplate = id;
    let mount = false;
    let shell = false;
    const shellViewports = [];
    let interaction = false;
    let error = null;
    try {
      await page.goto(templateUrl(baseUrl, id), { waitUntil: "domcontentloaded", timeout: 30_000 });
      const article = page.locator(`[id="${id}"]`);
      await article.waitFor({ state: "attached", timeout: 10_000 });
      const runtimeRoot = article.locator('[data-source-runtime="react-components"]');
      const standardFrame = article.locator(".bip-standard-frame");
      await runtimeRoot.waitFor({ state: "attached", timeout: 10_000 });
      await standardFrame.waitFor({ state: "visible", timeout: 10_000 });
      mount = (await runtimeRoot.count()) > 0;
      for (const viewport of (shellOnly ? responsiveViewports : [{width:1440,height:900}])) {
        await page.setViewportSize(viewport);
      // A mounted node is not evidence of a visible, complete frame.
      await page.waitForFunction((pageId) => {
        const frame = document.getElementById(pageId)?.querySelector(".bip-standard-frame");
        const visible = (element) => {
          if (!element || !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
          const bounds = element.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0;
        };
        if (!visible(frame)) return false;
        const rail = frame.querySelector(".bip-standard-shell-left-rail");
        if (!visible(rail)) return false;
        const frameBox = frame.getBoundingClientRect();
        const railBox = rail.getBoundingClientRect();
        const topBox = frame.querySelector(".bip-standard-shell-top")?.getBoundingClientRect();
        if (!topBox || Math.abs(railBox.bottom - frameBox.bottom) > 1 || Math.abs(railBox.top - topBox.bottom) > 1) return false;
        for (const selector of [".bip-standard-shell-top", ".bip-standard-shell-left", ".bip-standard-body", ".bip-standard-main", ".bip-standard-shell-active-tab"]) {
          if (!visible(frame.querySelector(selector))) return false;
        }
        return ["img.bip-standard-shell-top-left", "img.bip-standard-shell-left"].every((selector) => {
          const img = frame.querySelector(selector);
          return visible(img) && img.complete && img.naturalWidth > 0;
        });
      }, id, { timeout: 10_000 });
        const geometry = await page.evaluate((pageId) => {
          const frame = document.getElementById(pageId).querySelector(".bip-standard-frame");
          const box = selector => frame.querySelector(selector).getBoundingClientRect();
          const rail = box(".bip-standard-shell-left-rail"), top = box(".bip-standard-shell-top");
          const art = box(".bip-standard-shell-left"), bounds = frame.getBoundingClientRect();
          return { topGap: rail.top - top.bottom, bottomGap: bounds.bottom - rail.bottom,
            railWidth: rail.width, railHeight: rail.height, imageWidth: art.width, imageHeight: art.height };
        }, id);
        if (Math.abs(geometry.railWidth - 48) > 1) throw new Error("Left rail width is not 48px");
        if (shellOnly && (Math.abs(geometry.imageWidth - 96) > 1 || Math.abs(geometry.imageHeight - 848) > 1)) throw new Error("Navigation SVG was stretched");
        if (shellOnly) {
          const metrics = await page.evaluate(inspectStandardShell, id);
          const failures = validateStandardShell(metrics);
          shellViewports.push({ ...viewport, ...geometry, metrics, failures });
          if (failures.length) throw new Error(failures.join("; "));
        } else shellViewports.push({ ...viewport, ...geometry });
      }
      shell = true;
      if (!shellOnly) {
        const action = article.locator("button").first();
        await action.waitFor({ state: "visible", timeout: 10_000 });
        await action.click({ timeout: 5_000 });
      }
      interaction = shellOnly ? null : true;
      await page.waitForTimeout(250);
    } catch (cause) {
      error = compactMessage(cause instanceof Error ? cause.message : String(cause));
    }
    templates.push({ id, mount, shell, shellViewports, interaction, status: mount && shell && (shellOnly || interaction) && !error ? "passed" : "failed", ...(error ? { error } : {}) });
  }

  const matrix = {
    schema_version: "1.0",
    generated_at: new Date().toISOString(),
    base_url: baseUrl,
    scope: shellOnly ? "shell-only" : "shell-and-primary-interaction",
    valid: false,
    templates,
    console: {
      errors: uniqueMessages(consoleErrors),
      warnings: uniqueMessages(consoleWarnings),
    },
    pageErrors: uniqueMessages(pageErrors),
  };
  matrix.valid =
    templates.every((entry) => entry.status === "passed") &&
    matrix.console.errors.length === 0 &&
    matrix.pageErrors.length === 0;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.mkdirSync(path.dirname(qaPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(matrix, null, 2)}\n`);
  fs.writeFileSync(qaPath, qaMarkdown(matrix));
  console.log(`Browser matrix: ${matrix.valid ? "passed" : "failed"} (${templates.length} templates)`);
  console.log(`Report: ${outPath}`);
  process.exitCode = matrix.valid ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
} finally {
  await browser?.close();
}
