#!/usr/bin/env node
// Viewport screenshot evidence. The acceptance runner only writes a PNG when an assertion fails, so a
// clean run leaves no image at all - which is a review gap, not a passed comparison. This tool
// captures each page at the same viewports the runner uses, through the same pinned driver, and reads
// the page/viewport definitions from the product's own contract module rather than restating them.
// It captures; it does not judge. Nothing here compares against a product source of truth.
//   node packages/bip-support/browser/capture-viewport-shots.mjs --delivery <dir> --out <dir> [--profile smoke|full]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { attributeRun, captureSourceIdentity } from './source-identity.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const RUNTIME = path.join(ROOT, 'assets/runtime');
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };

const delivery = path.resolve(option('delivery', '') || (console.error('缺 --delivery <交付目录>'), process.exit(2)));
const profile = option('profile', 'smoke');
// Each page is captured more than once on purpose: a screenshot pair is only an equivalence signal if
// the same delivery produces the same image twice. Without this, an unstable page would either be
// silently ignored or would make one side's own jitter look like a legacy-versus-modular difference.
const repeats = Math.max(1, Number(option('repeats', 2)));
if (!['smoke', 'full'].includes(profile)) { console.error('--profile 只能是 smoke 或 full'); process.exit(2); }
const out = path.resolve(option('out', '') || path.join(delivery + '.shots', `${profile}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
// An occupied output directory is refused rather than cleared: caller evidence is never deleted.
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`拒绝写入已存在的输出目录：${out}`); process.exit(2); }
fs.mkdirSync(out, { recursive: true });

const { acceptanceHome, PINNED } = await import(pathToFileURL(path.join(ROOT, 'packages/bip-support/browser/engine.mjs')).href);
const { resolveContract, viewportMatrix, MATRIX_VERSION } = await import(pathToFileURL(path.join(ROOT, 'packages/bip-support/browser/contract.mjs')).href);
const driverRequire = createRequire(path.join(acceptanceHome(), 'capture-probe.cjs'));
const driverPackage = path.join(acceptanceHome(), 'node_modules', 'playwright-core', 'package.json');
if (!fs.existsSync(driverPackage)) {
  console.error(`ENGINE_UNAVAILABLE：缺少 ${driverPackage}（应为 playwright-core@${PINNED.playwrightCore}）`);
  process.exit(2);
}
const playwright = driverRequire('playwright-core');
const contract = await resolveContract(delivery);
const viewports = viewportMatrix(contract.platform, profile);
const pages = profile === 'full' ? contract.pages : contract.pages.filter(page => page.role !== 'catalog');
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const slug = text => String(text).replace(/[^A-Za-z0-9._-]/g, '-');

let browser = null;
const shots = [];
const failures = [];
const startedAt = new Date().toISOString();
// Taken before any page is opened: a snapshot set must say which version it was taken *from*, and an
// identity that moves during the capture has to be reported instead of being back-labelled with whatever
// the tree looks like once the browser closes.
const sourceBefore = captureSourceIdentity({ repoRoot: ROOT });
const t0 = process.hrtime.bigint();
try {
  browser = await playwright.chromium.launch({ headless: true, channel: 'chrome' });
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: viewport.deviceScaleFactor });
    for (const pageSpec of pages) {
      const captured = [];
      try {
        for (let pass = 0; pass < repeats; pass += 1) {
          const file = path.join(out, `${slug([pageSpec.key, viewport.label, pass].join('-'))}.png`);
          const page = await context.newPage();
          try {
            await page.goto(pathToFileURL(path.join(contract.root, pageSpec.file)).href, { waitUntil: 'load', timeout: 60000 });
            await page.screenshot({ path: file });
            captured.push({ file: path.relative(out, file).split(path.sep).join('/'), sha256: sha256(file), bytes: fs.statSync(file).size });
          } finally {
            await page.close().catch(() => {});
          }
        }
        const digests = captured.map(entry => entry.sha256);
        shots.push({
          page: pageSpec.key,
          role: pageSpec.role ?? null,
          viewport: viewport.label,
          passes: captured.length,
          files: captured.map(entry => entry.file),
          digests,
          stable: new Set(digests).size === 1,
          bytes: captured[0]?.bytes ?? 0,
        });
      } catch (error) {
        // A missing screenshot is reported, not silently dropped: absent evidence must be visible.
        failures.push({ page: pageSpec.key, viewport: viewport.label, message: String(error?.message ?? error).split('\n')[0] });
      }
    }
    await context.close();
  }
} finally {
  await browser?.close().catch(() => {});
}

const manifestFile = path.join(delivery, 'delivery-manifest.json');
const report = {
  recorder: 'yondesign.pilot/viewport-shots/v1',
  capturedAt: new Date().toISOString(),
  startedAt,
  durationMs: Math.round(Number(process.hrtime.bigint() - t0) / 1e6),
  // Snapshot sets are only attributable to a version if they say which version they were taken of.
  source: attributeRun({ before: sourceBefore, after: captureSourceIdentity({ repoRoot: ROOT }) }),
  delivery,
  deliveryManifestSha256: fs.existsSync(manifestFile) ? sha256(manifestFile) : null,
  profile,
  platform: contract.platform,
  entry: contract.entry ?? null,
  driver: `playwright-core@${JSON.parse(fs.readFileSync(driverPackage, 'utf8')).version}`,
  channel: 'chrome',
  viewportMatrix: MATRIX_VERSION,
  viewports: viewports.map(viewport => viewport.label),
  pages: pages.map(page => page.key),
  out,
  shots,
  failures,
  stability: { repeats, unstable: shots.filter(shot => !shot.stable).map(shot => `${shot.page}@${shot.viewport}`) },
  // Stated plainly so a local rendering record is never read as restoration parity.
  meaning: '本次仅保存真实浏览器下各页面在各视口的渲染快照；未与任何产品真源比对，parity 仍为 NOT_RUN。',
};
const outFile = path.join(out, 'shots.json');
fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ report: outFile, shots: shots.length, failures: failures.length, viewports: report.viewports.length, pages: report.pages.length, durationMs: report.durationMs }, null, 2));
process.exitCode = failures.length || !shots.length ? 1 : 0;
