#!/usr/bin/env node
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const DEFAULT_URL = "https://yondesign.yonyoucloud.com/website/#/detail/start";

function parseArgs(argv) {
  const result = {
    url: DEFAULT_URL,
    out: "artifacts/yondesign/basic",
    headless: false,
    maxLinks: 40,
    waitMs: 1500,
    componentSet: ""
  };

  for (const arg of argv) {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    const value = rest.join("=");
    if (key === "headless") result.headless = value ? value !== "false" : true;
    if (key === "headed") result.headless = false;
    if (key === "url" && value) result.url = value;
    if (key === "out" && value) result.out = value;
    if (key === "maxLinks" && value) result.maxLinks = Number(value);
    if (key === "waitMs" && value) result.waitMs = Number(value);
    if (key === "componentSet" && value) result.componentSet = value;
  }

  return result;
}

const options = parseArgs(process.argv.slice(2));
const username = process.env.YONDESIGN_USER;
const password = process.env.YONDESIGN_PASSWORD;
const outDir = path.resolve(process.cwd(), options.out);
const usingCDP = Boolean(process.env.PLAYWRIGHT_CDP_URL);
const referencesDir = path.resolve(process.cwd(), "..", "references");

async function getReferenceComponentLinks(componentSet) {
  if (!componentSet) return [];
  const entries = await readdir(referencesDir, { withFileTypes: true }).catch(() => []);
  const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

  if (componentSet === "basic") {
    return dirs
      .filter((name) => name.startsWith("wui-"))
      .map((name) => ({
        text: name,
        href: `https://yondesign.yonyoucloud.com/website/#/detail/component/${name}/other`
      }));
  }

  if (componentSet === "pro") {
    return dirs
      .filter((name) => !name.startsWith("wui-"))
      .map((name) => ({
        text: name,
        href: `https://yondesign.yonyoucloud.com/website/#/pro/component/${name}/examples`
      }));
  }

  return [];
}

function uniqueLinks(links) {
  return links.filter((item, index, list) => list.findIndex((other) => other.href === item.href) === index);
}

async function waitForApp(page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForTimeout(options.waitMs);
  await page.waitForFunction(
    () => document.body && document.body.innerText.trim().length > 40,
    null,
    { timeout: 30000 }
  ).catch(() => {});
}

async function loginIfNeeded(page) {
  const bodyText = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
  const passwordInputs = page.locator('input[type="password"]').filter({ visible: true });
  const passwordInputCount = await passwordInputs.count().catch(() => 0);
  if (passwordInputCount === 0) return false;

  if (!username || !password) {
    console.log("页面看起来需要登录，但未设置 YONDESIGN_USER / YONDESIGN_PASSWORD。保留浏览器窗口供手动登录。");
    await page.waitForTimeout(45000);
    return true;
  }

  const userInputs = page
    .locator('input[type="text"], input[type="tel"], input:not([type])')
    .filter({ visible: true });
  const userInputCount = await userInputs.count().catch(() => 0);
  if (userInputCount === 0) {
    console.log("检测到密码框，但没有找到可见账号输入框，请在浏览器中手动登录。");
    await page.waitForTimeout(45000);
    await waitForApp(page);
    return true;
  }

  const userInput = userInputs.first();
  const passInput = passwordInputs.first();

  await userInput.fill(username, { timeout: 15000 });
  await passInput.fill(password, { timeout: 15000 });

  const loginButton = page
    .getByRole("button")
    .filter({ hasText: /登录|登 录|Login|SIGN IN/i })
    .first();

  if ((await loginButton.count()) > 0) {
    await Promise.all([
      page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {}),
      loginButton.click({ timeout: 15000 })
    ]);
  } else {
    await passInput.press("Enter", { timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  }

  await waitForApp(page);
  return true;
}

async function collectPage(page, label) {
  await waitForApp(page);

  const data = await page.evaluate(() => {
    const clean = (text) => text.replace(/\s+/g, " ").trim();
    const text = clean(document.body.innerText || "");
    const title = document.title;
    const url = location.href;

    const headings = [...document.querySelectorAll("h1,h2,h3,h4")]
      .map((node) => clean(node.textContent || ""))
      .filter(Boolean);

    const codeBlocks = [...document.querySelectorAll("pre, code, .hljs, [class*='code'], [class*='Code']")]
      .map((node) => clean(node.textContent || ""))
      .filter((item) => item.length > 20)
      .slice(0, 20);

    const links = [...document.querySelectorAll("a[href]")]
      .map((node) => ({
        text: clean(node.textContent || ""),
        href: node.href
      }))
      .filter((item) => item.href && item.text);

    const previews = [...document.querySelectorAll(".demo, [class*='demo'], [class*='preview'], [class*='example']")]
      .map((node) => clean(node.textContent || ""))
      .filter((item) => item.length > 0)
      .slice(0, 30);

    return { url, title, headings, text, codeBlocks, links, previews };
  });

  await writeFile(path.join(outDir, `${label}.json`), JSON.stringify(data, null, 2), "utf8");
  await writeFile(
    path.join(outDir, `${label}.md`),
    [
      `# ${data.title || label}`,
      "",
      `URL: ${data.url}`,
      "",
      "## Headings",
      ...data.headings.map((item) => `- ${item}`),
      "",
      "## Preview Text",
      ...data.previews.map((item) => `- ${item}`),
      "",
      "## Code Blocks",
      ...data.codeBlocks.map((item, index) => `### Code ${index + 1}\n\n\`\`\`tsx\n${item}\n\`\`\``),
      "",
      "## Body Text",
      data.text
    ].join("\n"),
    "utf8"
  );

  await page.screenshot({ path: path.join(outDir, `${label}.png`), fullPage: true });
  return data;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  await rm(path.join(outDir, "last-error.log"), { force: true }).catch(() => {});

  let browser;
  try {
    browser = usingCDP
      ? await chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_URL)
      : await chromium.launch({
          headless: options.headless,
          channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
          executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
          args: [
            "--disable-crash-reporter",
            "--disable-crashpad",
            "--disable-breakpad",
            "--no-sandbox"
          ],
          slowMo: options.headless ? 0 : 60
        });
  } catch (error) {
    const message = String(error?.message || error);
    if (message.includes("Executable doesn't exist") || message.includes("playwright install")) {
      throw new Error(
        [
          "Playwright 浏览器未安装到项目指定缓存目录。",
          "请先运行：npm run setup:playwright-browser",
          "如果网络 DNS 不稳定，可临时加镜像源：",
          "PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright npm run setup:playwright-browser",
          "",
          message
        ].join("\n")
      );
    }
    throw error;
  }
  const context = usingCDP
    ? browser.contexts()[0] || await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        locale: "zh-CN"
      })
    : await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        locale: "zh-CN"
      });
  const page = context.pages()[0] || await context.newPage();
  await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});

  console.log(`打开：${options.url}`);
  await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitForApp(page);
  await loginIfNeeded(page);

  const start = await collectPage(page, "start");
  const referenceLinks = await getReferenceComponentLinks(options.componentSet);
  const candidateLinks = uniqueLinks([
    ...start.links.filter((item) => /component|detail|pro|examples|\/website\/#/i.test(item.href)),
    ...referenceLinks
  ]).slice(0, options.maxLinks);

  await writeFile(path.join(outDir, "links.json"), JSON.stringify(candidateLinks, null, 2), "utf8");

  for (let index = 0; index < candidateLinks.length; index += 1) {
    const link = candidateLinks[index];
    const label = `page-${String(index + 1).padStart(2, "0")}-${link.text.replace(/[^\p{Script=Han}a-z0-9]+/giu, "-").slice(0, 32) || "component"}`;
    console.log(`读取 ${index + 1}/${candidateLinks.length}：${link.text} ${link.href}`);
    await page.goto(link.href, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((error) => {
      console.warn(`跳转失败：${link.href}`, error.message);
    });
    await collectPage(page, label).catch((error) => {
      console.warn(`读取失败：${link.href}`, error.message);
    });
  }

  if (!usingCDP) await browser.close();
  console.log(`读取完成：${outDir}`);
}

main().catch((error) => {
  mkdir(outDir, { recursive: true })
    .then(() => writeFile(path.join(outDir, "last-error.log"), String(error?.stack || error), "utf8"))
    .catch(() => {});
  console.error(error);
  process.exitCode = 1;
});
