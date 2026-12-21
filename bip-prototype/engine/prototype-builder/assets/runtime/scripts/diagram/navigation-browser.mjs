import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { engineStatus, launchBrowser } from '../browser/engine.mjs';
import { readJson, requireValue, safeRelative } from './common.mjs';
import { inspectReverseEdgeGeometry } from './edge-overlap.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

async function serve(root) {
  const server = http.createServer(async (req, res) => {
    try {
      const relative = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '') || 'index.html';
      if (relative === 'favicon.ico') { res.writeHead(204); res.end(); return; }
      safeRelative(relative);
      const file = path.resolve(root, relative);
      requireValue(file.startsWith(path.resolve(root) + path.sep), 'request path escapes root');
      const body = await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body);
    } catch { res.writeHead(404); res.end('Not Found'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

export async function verifyNavigationBrowser(root, reverseEdges = { pairs: [], truncated: false }) {
  const navigation = await readJson(path.join(root, 'navigation.json'));
  const checks = [];
  const status = engineStatus();
  if (!status.ok) return { status: 'BLOCKED', generator: 'yondesign/diagram-navigation-browser@1', target: { navigationId: navigation.navigationId }, checks: [{ name: 'browser-engine', status: 'BLOCKED', reason: status.reason }], guidance: status.guidance };
  const { server, base } = await serve(root);
  let browser;
  try {
    ({ browser } = await launchBrowser(status));
    const context = await browser.newContext(); const page = await context.newPage();
    const consoleErrors = []; const external = []; const failedResponses = [];
    const observePage = observed => {
      observed.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
      observed.on('pageerror', error => consoleErrors.push(error.message));
    };
    observePage(page);
    context.on('request', request => { const url = new URL(request.url()); if (!['127.0.0.1', ''].includes(url.hostname)) external.push(request.url()); });
    context.on('response', response => { if (response.status() >= 400) failedResponses.push({ url: response.url(), status: response.status() }); });
    await page.goto(`${base}/index.html`); await page.waitForLoadState('domcontentloaded');
    checks.push({ name: 'navigation-load', status: consoleErrors.length || external.length || failedResponses.length ? 'FAIL' : 'PASS' });
    const renderedPageIds = await page.locator('[data-diagram-page]').evaluateAll(elements => elements.map(element => element.getAttribute('data-diagram-page')));
    for (const pageId of renderedPageIds) {
      await page.locator(`[data-page-tab="${pageId}"]`).click();
      const rendered = await page.locator(`[data-diagram-page="${pageId}"]`).evaluate(element => {
        const svg = element.querySelector('svg');
        const nodes = svg ? [...svg.querySelectorAll('[data-cell-id]')].map(node => {
          const box = node.getBoundingClientRect();
          return { cellId: node.getAttribute('data-cell-id'), width: box.width, height: box.height };
        }) : [];
        const labels = svg ? [...svg.querySelectorAll('text')].map(label => ({ text: label.textContent || '', width: label.getBoundingClientRect().width, height: label.getBoundingClientRect().height })) : [];
        return { pageId: element.getAttribute('data-diagram-page'), hasSvg: Boolean(svg), nodes, labels };
      });
      const invisibleNodes = rendered.nodes.filter(node => node.width <= 0 || node.height <= 0);
      const invisibleLabels = rendered.labels.filter(label => label.text.trim() && (label.width <= 0 || label.height <= 0));
      checks.push({
        name: `render:${rendered.pageId}`,
        status: rendered.hasSvg && rendered.nodes.length > 0 && invisibleNodes.length === 0 && invisibleLabels.length === 0 ? 'PASS' : 'FAIL',
        nodeCount: rendered.nodes.length,
        labelCount: rendered.labels.length,
        invisibleNodes,
        invisibleLabels,
      });
    }
    // A positive result covers only explicitly paired reverse edges with a
    // simple rendered stroke; it does not certify overall layout or labels.
    for(const pair of reverseEdges.pairs){
      try {
        const found=await page.locator('[data-page-tab]').evaluateAll((tabs,id)=>{const tab=tabs.find(t=>t.getAttribute('data-page-tab')===id);if(!tab)return false;tab.click();return true;},pair.pageId);
        const measured=found?await inspectReverseEdgeGeometry(page,pair):{status:'NOT_VERIFIABLE',reason:'page tab missing'};
        const status=measured.status==='OVERLAP'?'FAIL':measured.status==='NO_DEFINITE_OVERLAP'?'PASS':'NOT_VERIFIABLE';
        checks.push({name:'reverse-edge-geometry',status,pageId:pair.pageId,edges:[pair.first,pair.second],measurement:measured,...(status==='FAIL'?{error:`${pair.pageId}: ${pair.first}/${pair.second} 持续共线重合 ${measured.overlapPx}px`}:{})});
      } catch(error){checks.push({name:'reverse-edge-geometry',status:'NOT_VERIFIABLE',pageId:pair.pageId,edges:[pair.first,pair.second],reason:String(error.message).slice(0,160)});}
    }
    if(reverseEdges.truncated)checks.push({name:'reverse-edge-geometry',status:'NOT_VERIFIABLE',reason:'reverse-edge pair limit reached'});
    if(!reverseEdges.pairs.length&&!reverseEdges.truncated)checks.push({name:'reverse-edge-geometry',status:'NOT_APPLICABLE',reason:'no reverse edge pairs'});
    const targets = navigation.nodes.flatMap(node => node.targets.filter(target => target.status === 'resolved').map(target => ({ ...target, pageId: node.pageId, cellId: node.cellId })));
    for (const target of targets) {
      const targetPage = await context.newPage(); observePage(targetPage); const url = `${base}/${target.href}`;
      try {
        await targetPage.goto(url); await targetPage.waitForLoadState('domcontentloaded');
        if (target.shell) await targetPage.locator(`body[data-active-page="${target.pageKey}"]`).waitFor({ timeout: 5000 });
        const observed = await targetPage.locator('body').evaluate(body => body.dataset.activePage || body.dataset.pageKey || body.dataset.mobileKey || '');
        checks.push({ name: `target:${target.prototypeId}:${target.pageKey}`, status: observed === target.pageKey ? 'PASS' : 'FAIL', expected: target.pageKey, observed, url: target.href });
      } catch (error) { checks.push({ name: `target:${target.prototypeId}:${target.pageKey}`, status: 'FAIL', error: error.message, url: target.href }); }
      await targetPage.close();
    }
    const clickable = navigation.nodes.find(node => node.targets.some(target => target.status === 'resolved'));
    if (clickable) {
      try {
        const resolved = clickable.targets.filter(target => target.status === 'resolved');
        const selected = resolved.find(target => target.primary) || resolved[0];
        await page.locator(`[data-page-tab="${clickable.pageId}"]`).click();
        await page.locator(`[data-diagram-page="${clickable.pageId}"] [data-cell-id="${clickable.cellId}"]`).click();
        if (resolved.length > 1 && !resolved.some(target => target.primary)) {
          await page.locator('[data-node-popover]').getByTitle(selected.pageKey, { exact: true }).click();
        }
        const preview = page.frameLocator('[data-page-preview]');
        await preview.locator('body').waitFor({ timeout: 5000 });
        if (selected.shell) await preview.locator(`body[data-active-page="${selected.pageKey}"]`).waitFor({ timeout: 5000 });
        const observed = await preview.locator('body').evaluate(body => body.dataset.activePage || body.dataset.pageKey || body.dataset.mobileKey || '');
        checks.push({ name: 'svg-node-click', status: observed === selected.pageKey ? 'PASS' : 'FAIL', expected: selected.pageKey, observed });
        await page.locator('[data-preview-close]').click();
        const returned = await page.locator('[data-preview-panel]').isHidden() && await page.locator(`[data-diagram-page="${clickable.pageId}"]`).isVisible();
        checks.push({ name: 'preview-return', status: returned ? 'PASS' : 'FAIL' });
      } catch (error) { checks.push({ name: 'svg-node-click', status: 'FAIL', error: error.message }); }
    } else checks.push({ name: 'svg-node-click', status: 'NOT_COVERED', reason: 'no resolved node' });
    await context.close();
    checks.push({ name: 'browser-diagnostics', status: consoleErrors.length || external.length || failedResponses.length ? 'FAIL' : 'PASS', consoleErrors, external, failedResponses });
  } catch (error) { checks.push({ name: 'browser-run', status: 'FAIL', error: error.message }); }
  finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
  const failed = checks.some(check => check.status === 'FAIL');
  return { status: failed ? 'FAIL' : checks.some(check => check.status === 'NOT_COVERED') ? 'NOT_COVERED' : 'PASS', generator: 'yondesign/diagram-navigation-browser@1', target: { navigationId: navigation.navigationId }, checks };
}
