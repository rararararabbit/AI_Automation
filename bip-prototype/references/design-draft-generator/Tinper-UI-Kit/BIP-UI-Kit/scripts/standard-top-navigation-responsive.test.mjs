import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

function loadPlaywright() {
  const moduleDir = process.env.BIP_PLAYWRIGHT_MODULE_DIR;
  const require = moduleDir
    ? createRequire(path.join(path.resolve(moduleDir), "package.json"))
    : createRequire(import.meta.url);
  return require("playwright");
}

const baseUrl = process.env.BIP_TOP_NAV_URL ||
  "http://127.0.0.1:5173/?preview=design#template-tree-list";
const embeddedUrl = process.env.BIP_TOP_NAV_EMBEDDED_URL ||
  "http://127.0.0.1:5173/?preview=design#template-tree-list";
const chromeExecutable = process.env.BIP_CHROME_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);

async function withPage(viewport, verify, url = baseUrl) {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({
    headless: true,
    ...(chromeExecutable ? { executablePath: chromeExecutable } : {}),
  });
  try {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.locator(".bip-standard-frame").waitFor({ state: "visible", timeout: 10_000 });
    await verify(page);
  } finally {
    await browser.close();
  }
}

test("wide standard navigation pins the utility crop to the frame right edge", async () => {
  await withPage({ width: 1920, height: 1000 }, async (page) => {
    const metrics = await page.evaluate(() => {
      const frame = document.querySelector(".bip-standard-frame");
      const top = document.querySelector(".bip-standard-shell-top");
      const leftImage = document.querySelector(".bip-standard-shell-top-left");
      const rightSlot = document.querySelector(".bip-standard-shell-top-right-slot");
      const rightImage = document.querySelector(".bip-standard-shell-top-right");
      if (!frame || !top || !leftImage || !rightSlot || !rightImage) return null;
      const frameRect = frame.getBoundingClientRect();
      const slotRect = rightSlot.getBoundingClientRect();
      return {
        frameWidth: frameRect.width,
        topWidth: top.getBoundingClientRect().width,
        rightDelta: Math.abs(frameRect.right - slotRect.right),
        rightDisplay: getComputedStyle(rightSlot).display,
        leftImageWidth: leftImage.getBoundingClientRect().width,
        rightImageWidth: rightImage.getBoundingClientRect().width,
      };
    });

    assert.notEqual(metrics, null);
    assert.equal(metrics.rightDisplay, "block");
    assert.ok(metrics.rightDelta <= 1, `right utility delta was ${metrics.rightDelta}px`);
    assert.ok(Math.abs(metrics.topWidth - metrics.frameWidth) <= 1);
    assert.equal(metrics.leftImageWidth, 1470);
    assert.equal(metrics.rightImageWidth, 1470);
  });
});

test("baseline standard navigation hides the duplicate utility crop", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    const metrics = await page.evaluate(() => {
      const leftImage = document.querySelector(".bip-standard-shell-top-left");
      const rightSlot = document.querySelector(".bip-standard-shell-top-right-slot");
      if (!leftImage || !rightSlot) return null;
      return {
        rightDisplay: getComputedStyle(rightSlot).display,
        leftImageWidth: leftImage.getBoundingClientRect().width,
      };
    });

    assert.notEqual(metrics, null);
    assert.equal(metrics.rightDisplay, "none");
    assert.equal(metrics.leftImageWidth, 1470);
  });
});

test("standard active tab stays inside the top navigation and above the body", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    const metrics = await page.evaluate(() => {
      const top = document.querySelector(".bip-standard-shell-top");
      const activeTab = document.querySelector(".bip-standard-shell-active-tab");
      const body = document.querySelector(".bip-standard-body");
      if (!top || !activeTab || !body) return null;
      const topRect = top.getBoundingClientRect();
      const activeTabRect = activeTab.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      return {
        tabTop: activeTabRect.top,
        tabHeight: activeTabRect.height,
        tabBottom: activeTabRect.bottom,
        topBottom: topRect.bottom,
        bodyTop: bodyRect.top,
      };
    });

    assert.notEqual(metrics, null);
    assert.equal(metrics.tabTop, 40);
    assert.equal(metrics.tabHeight, 24);
    assert.equal(metrics.tabBottom, metrics.topBottom);
    assert.equal(metrics.tabBottom, metrics.bodyTop);
  });
});

test("embedded standard navigation uses its container width for the split breakpoint", async () => {
  await withPage({ width: 1700, height: 900 }, async (page) => {
    const metrics = await page.evaluate(() => {
      const frame = document.querySelector(".bip-standard-frame");
      const rightSlot = document.querySelector(".bip-standard-shell-top-right-slot");
      if (!frame || !rightSlot) return null;
      return {
        frameWidth: frame.getBoundingClientRect().width,
        rightDisplay: getComputedStyle(rightSlot).display,
      };
    });

    assert.notEqual(metrics, null);
    assert.ok(metrics.frameWidth < 1471);
    assert.equal(metrics.rightDisplay, "none");
  }, embeddedUrl);
});
