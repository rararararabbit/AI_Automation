#!/usr/bin/env node

import { createRequire } from "node:module";
import path from "node:path";

const sourcePages = [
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

const viewports = [
  { width: 1920, height: 1000 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
];

function readArg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function sourceUrl(baseUrl, pageId) {
  const url = new URL(baseUrl);
  url.hash = pageId;
  return url.href;
}

function loadPlaywright() {
  const moduleDir = process.env.BIP_PLAYWRIGHT_MODULE_DIR;
  const require = moduleDir
    ? createRequire(path.join(path.resolve(moduleDir), "package.json"))
    : createRequire(import.meta.url);
  return require("playwright");
}

const baseUrl = readArg("--base-url", "http://127.0.0.1:5173/?preview=design");
const chromeExecutable =
  process.env.BIP_CHROME_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);

let browser;
try {
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({ headless: true, ...(chromeExecutable ? { executablePath: chromeExecutable } : {}) });
  const results = [];

  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport });
    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));

    for (const pageId of sourcePages) {
      const url = sourceUrl(baseUrl, pageId);
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.locator(".bip-standard-scale-stage").waitFor({ state: "visible", timeout: 10_000 });

      const metrics = await page.evaluate(() => {
        const stage = document.querySelector(".bip-standard-scale-stage");
        const canvas = document.querySelector(".bip-standard-scale-canvas");
        const frame = document.querySelector(".bip-standard-frame");
        const main = document.querySelector(".bip-standard-main");
        const container = stage?.parentElement;
        if (!stage || !canvas || !frame || !main || !container) return null;
        const stageRect = stage.getBoundingClientRect();
        const frameRect = frame.getBoundingClientRect();
        return {
          containerWidth: container.clientWidth,
          stageWidth: stageRect.width,
          frameWidth: frameRect.width,
          canvasTransform: getComputedStyle(canvas).transform,
          frameFontSize: getComputedStyle(frame).fontSize,
          mainWidth: main.getBoundingClientRect().width,
        };
      });

      const valid =
        metrics !== null &&
        Math.abs(metrics.stageWidth - metrics.containerWidth) <= 1 &&
        Math.abs(metrics.frameWidth - metrics.stageWidth) <= 1 &&
        metrics.canvasTransform === "none" &&
        metrics.frameFontSize === "12px" &&
        metrics.mainWidth > 0;

      results.push({ pageId, viewport, url, valid, metrics });
    }

    await page.close();
    if (consoleErrors.length || pageErrors.length) {
      results.push({
        pageId: "runtime-errors",
        viewport,
        valid: pageErrors.length === 0,
        consoleErrors,
        pageErrors,
      });
    }
  }

  const valid = results.every((entry) => entry.valid);
  console.log(JSON.stringify({ valid, results }, null, 2));
  process.exitCode = valid ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
} finally {
  await browser?.close();
}
