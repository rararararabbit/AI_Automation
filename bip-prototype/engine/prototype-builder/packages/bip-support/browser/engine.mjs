// D2: the driver lives in a user-level cache, never in the skill package, so the
// "standard generation needs no npm install" contract survives. D9: an absent
// engine is a loud failure — no code path here may degrade into a static PASS.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adoptLegacyEnvironmentAtEntry } from '../../core/src/legacy-compat.mjs';
import { LEGACY_STATE_DIRS, PRODUCT_STATE_DIR } from '../../core/src/product-identity.mjs';
import { closeOwnedBrowserServer, terminateOwnedBrowserServer } from './lifecycle.mjs';

export const PINNED = { playwrightCore: '1.63.0' };
// System Chrome first: the 150MB kernel download is what the intranet cannot do.
export const CHANNELS = ['chrome', 'msedge'];

// Capture these before generic compatibility adoption. An old acceptance-home
// variable is valid evidence to *read* an installed legacy driver, but must
// never become the new BIP write target merely because it was mapped into the
// current variable name below.
const explicitBipAcceptanceHome = (process.env.PROTOTYPE_BUILDER_ACCEPTANCE_HOME ?? process.env.BIP_PROTOTYPE_BUILDER_ACCEPTANCE_HOME) || null;
const legacyAcceptanceHomes = [...new Set([
  process.env.YONDESIGN_ACCEPTANCE_HOME,
  process.env.SMARTBUILDER_ACCEPTANCE_HOME,
].filter(Boolean))];

adoptLegacyEnvironmentAtEntry('bip-support/browser-engine');

// New installs always write under the BIP identity. An explicit current-name
// override remains the one supported way to choose another cache location.
export function acceptanceInstallHome() {
  if (explicitBipAcceptanceHome) return explicitBipAcceptanceHome;
  return path.join(os.homedir(), PRODUCT_STATE_DIR, 'acceptance');
}

export function acceptanceHome() {
  // 旧缓存只读兼容：引擎体积大，迁移时不能把已安装的浏览器驱动静默变成 missing。
  const current = acceptanceInstallHome();
  // A caller that explicitly chooses the current BIP home is asking to test
  // exactly that cache. Falling back to a readable legacy cache would turn an
  // explicitly missing engine into a false browser PASS.
  if (explicitBipAcceptanceHome) return current;
  if (fs.existsSync(path.join(current, 'node_modules', 'playwright-core', 'package.json'))) return current;
  for (const legacy of legacyAcceptanceHomes) {
    if (fs.existsSync(path.join(legacy, 'node_modules', 'playwright-core', 'package.json'))) return legacy;
  }
  for (const stateDir of LEGACY_STATE_DIRS) {
    const legacy = path.join(os.homedir(), stateDir, 'acceptance');
    if (fs.existsSync(path.join(legacy, 'node_modules', 'playwright-core', 'package.json'))) return legacy;
  }
  return current;
}

export function installCommands(home = acceptanceInstallHome()) {
  const dir = home.replace(os.homedir(), '~');
  return [
    `mkdir -p ${home} && cd ${home} && npm init -y >/dev/null 2>&1 && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i playwright-core@${PINNED.playwrightCore} --registry=https://registry.npmjs.org`,
    `node "$SKILL/assets/runtime/scripts/browser/runner.mjs" install --registry https://registry.npmjs.org`,
  ].map((cmd, i) => `${i ? '  或 ' : '  '} ${cmd}`).join('\n') + `\n  （安装目录 ${dir}，技能包内不保留 node_modules）`;
}

export function engineStatus() {
  const home = acceptanceHome();
  const pkg = path.join(home, 'node_modules', 'playwright-core', 'package.json');
  const guidance = installCommands(home);
  if (!fs.existsSync(pkg)) {
    return { ok: false, reason: 'missing', home, guidance };
  }
  let version = null;
  try {
    version = JSON.parse(fs.readFileSync(pkg, 'utf8')).version;
  } catch {
    return { ok: false, reason: 'unreadable', home, guidance };
  }
  if (version !== PINNED.playwrightCore) {
    return { ok: false, reason: 'version-mismatch', home, version, expected: PINNED.playwrightCore, guidance };
  }
  try {
    const require = createRequire(path.join(home, 'acceptance-probe.cjs'));
    return { ok: true, home, version, guidance, playwright: require('playwright-core') };
  } catch (error) {
    return { ok: false, reason: 'load-failed', home, version, message: String(error?.message || error), guidance };
  }
}

// Returns {browser, channel, kernelVersion}; throws code ENGINE_UNAVAILABLE with
// every attempt's first error line so the operator sees why, not just "failed".
export async function launchBrowser(status, { channel, boundedShutdown = false } = {}) {
  if (!status.ok) {
    throw Object.assign(Error('浏览器引擎不可用：' + status.reason), { code: 'ENGINE_UNAVAILABLE', status });
  }
  const requested = channel ? [channel] : [...CHANNELS, null];
  const attempts = [];
  for (const candidate of requested) {
    let server;
    try {
      const options = { headless: true, ...(candidate ? { channel: candidate } : {}) };
      let browser;
      if (boundedShutdown) {
        // Same engine and rendering options as launch(); the loopback server only
        // gives the one-shot runner a public handle to its own shutdown lifecycle.
        server = await status.playwright.chromium.launchServer({ ...options, host: '127.0.0.1' });
        browser = await status.playwright.chromium.connect(server.wsEndpoint(), { timeout: 12000 });
      } else browser = await status.playwright.chromium.launch(options);
      return { browser, channel: candidate || 'bundled-chromium', kernelVersion: browser.version(),
        ...(server ? { close: () => closeOwnedBrowserServer(browser, server), abort: () => terminateOwnedBrowserServer(server) } : {}) };
    } catch (error) {
      if (server) {
        try { await server.kill(); }
        catch (cleanupError) { throw Object.assign(new Error('Browser connection failed and its process could not be cleaned up', { cause: cleanupError }), { code: 'ENGINE_CLEANUP_FAILED' }); }
      }
      attempts.push({ channel: candidate || 'bundled-chromium', message: String(error?.message || error).split('\n')[0] });
    }
  }
  throw Object.assign(
    Error('浏览器引擎无法启动：' + attempts.map(a => `${a.channel}=${a.message}`).join(' ; ')),
    { code: 'ENGINE_UNAVAILABLE', attempts, status },
  );
}

export async function probe() {
  const status = engineStatus();
  if (!status.ok) return { ok: false, ...status, home: status.home };
  const started = Date.now();
  try {
    const { browser, channel, kernelVersion } = await launchBrowser(status);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent('<title>probe</title><p>ok</p>');
    const ok = (await page.title()) === 'probe';
    await context.close();
    await browser.close();
    return { ok, driverVersion: status.version, channel, kernelVersion, home: status.home, ms: Date.now() - started };
  } catch (error) {
    return { ok: false, reason: 'launch-failed', message: String(error?.message || error), attempts: error.attempts, guidance: status.guidance, home: status.home };
  }
}
