import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {engineStatus, launchBrowser} from '../packages/bip-support/browser/engine.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const delivery = path.resolve(root, 'assets/runtime/examples/template-demos/data-dashboards');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'packs/bip-web/runtime/bip-tailwind/templates/manifest.json')));
const dashboards = manifest.filter(page => page.kind === 'dashboard');
assert.equal(dashboards.length, 6);
const {browser} = await launchBrowser(engineStatus());
try {
  const context = await browser.newContext({offline:true, viewport:{width:1440,height:1000}, acceptDownloads:true});
  const page = await context.newPage();
  const errors = [], remote = [], results = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {if (/^https?:/.test(request.url())) remote.push(request.url());});
  for (const item of dashboards) {
    await page.goto(pathToFileURL(path.join(delivery, item.key + '.html')).href);
    await page.locator('[data-dash-total]').filter({hasText:'共 24 条记录'}).waitFor();
    assert.equal(await page.title(), item.title);
    assert.equal(await page.locator('[data-dash-rows] tr').count(), 8);
    await page.locator('[data-action="dash-next"]').click();
    assert.equal(await page.locator('[data-dash-page]').innerText(), '2 / 3 页');
    await page.locator('[data-dash-filter="period"]').selectOption('2026-08');
    await page.locator('[data-action="dash-query"]').click();
    assert.equal(await page.locator('[data-dash-total]').innerText(), '共 6 条记录');
    await page.locator('[data-dash-filter="search"]').fill('no-such-dashboard-record');
    await page.locator('[data-dash-filter="search"]').press('Enter');
    assert.equal(await page.locator('[data-dash-total]').innerText(), '共 0 条记录');
    assert.equal(await page.locator('thead th').count(), 7);
    assert.equal(await page.locator('.dash-chart .dash-empty').count(), 2);
    await page.locator('[data-action="dash-reset"]').click();
    const download = page.waitForEvent('download');
    await page.locator('[data-action="dash-export"]').click();
    const file = await download;
    const data = JSON.parse(await fs.readFile(await file.path(), 'utf8'));
    const dataset = Object.keys(data.datasets)[0];
    assert.equal(data.datasets[dataset].records.length, 24);
    data.datasets[dataset].records = [];
    await page.locator('[data-dash-upload]').setInputFiles({name:'empty.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await page.locator('[data-dash-total]').filter({hasText:'共 0 条记录'}).waitFor();
    for (const width of [1280,768]) {
      await page.setViewportSize({width,height:1000});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${item.key}: horizontal overflow`);
    }
    await page.setViewportSize({width:1440,height:1000});
    results.push({key:item.key,offline:true,query:true,pagination:true,empty:true,jsonRoundtrip:true,responsive:true});
  }
  await page.goto(pathToFileURL(path.join(delivery,'index.html')).href);
  await page.frameLocator('iframe').first().locator('[data-ui="dashboard"]').waitFor();
  assert.equal(await page.locator('[data-action="wb-open"]').count(),6);
  await page.getByRole('button',{name:'展开业务功能',exact:true}).click();
  await page.locator('[data-action="wb-open"][data-key="PurchaseRiskAnalysisDashboard"]').click();
  await page.frameLocator('iframe:visible').locator('h1').filter({hasText:'采购风险分析看板'}).waitFor();
  await page.locator('[data-action="wb-close"][data-key="PurchaseRiskAnalysisDashboard"]').click();
  await context.close();
  const online = await browser.newContext();
  const lab = await online.newPage();
  if (process.argv[2]) {
    await lab.goto(process.argv[2]);
    assert.match(await lab.title(),/模板实验室|YonDesign/);
    await lab.getByRole('link',{name:'查看六个看板目录'}).click();
    assert.equal(await lab.locator('a').count(),6);
    await lab.getByRole('link',{name:/企业风险全景看板/}).click();
    await lab.locator('[data-dash-total]').filter({hasText:'共 24 条记录'}).waitFor();
    await lab.screenshot({path:'/private/tmp/yondesign-dashboard-preview.png',fullPage:true});
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  console.log(JSON.stringify({status:'PASS',results,errors,remote,parityStatus:'NOT_RUN'},null,2));
} finally {await browser.close();}
