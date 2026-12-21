#!/usr/bin/env node
// Exercise the shipped entry in a normal browser, from disk, with the network disabled.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {dashboardRatioChecks,dashboardScopedFilterChecks} from '../packages/bip-support/browser/dashboard-sequences.mjs';
import {engineStatus, launchBrowser} from '../packages/bip-support/browser/engine.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Use: node scripts/verify-dashboard-browser.mjs <delivery directory | exported HTML> <new evidence directory>');
const source = await fs.realpath(input);
const single = (await fs.stat(source)).isFile();
const sourceEntry = single ? source : path.join(source, 'index.html');
const evidence = path.resolve(output);
if (!single && (evidence === source || evidence.startsWith(source + path.sep))) throw Error('Evidence belongs outside the delivery directory');
await fs.mkdir(path.dirname(evidence), {recursive:true});
await fs.mkdir(evidence);
const entry = single ? path.join(evidence, 'isolated', path.basename(sourceEntry)) : sourceEntry;
if (single) {
  await fs.mkdir(path.dirname(entry));
  await fs.copyFile(sourceEntry, entry);
}
const digest = async file => crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
const checks = [], errors = [], network = [], missing = [], warnings = [], outOfScope = [];
const record = (title, detail) => checks.push({title, status:'PASS', detail});
const skip = (title, reason) => checks.push({title, status:'NOT_APPLICABLE', reason});
const check = (title, ok, detail) => { assert(ok,detail ? title+' '+JSON.stringify(detail) : title); record(title,detail); };
let browser, context;
const report = {entry:sourceEntry, entrySha256:await digest(sourceEntry), fileOnly:single, startedServer:false,
  checks, errors, network, missing, warnings, outOfScope};

async function offlineContext() {
  const ctx = await browser.newContext({viewport:{width:1440,height:866},offline:true,serviceWorkers:'block'});
  ctx.setDefaultTimeout(10000);
  ctx.on('request', req => {
    const url = new URL(req.url());
    if (url.protocol !== 'file:') return;
    const name = path.resolve(fileURLToPath(url));
    if (single ? name !== entry : !name.startsWith(source + path.sep)) outOfScope.push(name);
  });
  await ctx.route(/^https?:/i, route => {network.push(route.request().url());return route.abort('blockedbyclient');});
  await ctx.routeWebSocket(/.*/, socket => {network.push(socket.url());socket.close();});
  ctx.on('requestfailed', req => {
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') missing.push({url:req.url().slice(0,256),error:req.failure()?.errorText});
  });
  ctx.on('page', page => {
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
      if (msg.type() === 'warning') warnings.push(msg.text());
    });
  });
  return ctx;
}

async function findDashboard(shell) {
  let opened = false;
  for (let attempt=0; attempt<100; attempt++) {
    for (const frame of shell.frames()) {
      if (frame.isDetached()) continue;
      try {
        const board = frame.locator('[data-ui="dashboard"]');
        if (await board.isVisible() && await board.evaluate(el => typeof el.dashboardSnapshot === 'function')) return frame;
        if (opened) continue;
        const key = await frame.evaluate(() => window.DeliveryUI?.model?.workbench?.pages.find(p => p.kind === 'dashboard')?.key);
        if (key) {
          const button = frame.locator('[data-wb-tabs] [role=tab][data-key="'+key+'"],[data-wb-section=common] [data-key="'+key+'"]').first();
          if (await button.isVisible()) {await button.click();opened=true;}
        }
      } catch (e) {
        if (!/detached|Execution context was destroyed/i.test(e.message)) throw e;
      }
    }
    await shell.waitForTimeout(120);
  }
  throw Error('Dashboard did not become ready through the local entry');
}

async function openEntry(ctx) {
  const shell = await ctx.newPage();
  await shell.goto(pathToFileURL(entry).href);
  return {shell, frame:await findDashboard(shell)};
}

try {
  ({browser} = await launchBrowser(engineStatus()));
  context = await offlineContext();
  const opened = await openEntry(context), shell = opened.shell;
  let frame = opened.frame;
  // Read the configuration actually booted by either the directory or the standalone exporter.
  const boot = await frame.locator('#delivery-data').evaluate(el => JSON.parse(el.textContent));
  const config = boot.model.dashboard;
  for(const ratio of await dashboardRatioChecks(frame)){
    if(ratio.status==='NOT_COVERED')checks.push({title:'ratio '+ratio.id,status:ratio.status,detail:ratio});
    else check('ratio '+ratio.id+' handles weighted facts, zero, null and absence',ratio.status==='PASS',ratio);
  }
  for(const scoped of await dashboardScopedFilterChecks(frame)){
    if(scoped.status==='NOT_COVERED')checks.push({title:'local filter '+scoped.key,status:scoped.status,detail:scoped});
    else check('local filter subscriptions '+scoped.key,scoped.status==='PASS',scoped);
  }
  const globalFilters=config.filters.filter(f=>!f.scope);
  const snapshot = () => frame.locator('[data-ui=dashboard]').evaluate(el => el.dashboardSnapshot());
  const switchView = async view => {
    if (config.views.length>1) await frame.locator('.db-tinper-tabs [role=tab][nodekey="'+view.key+'"]').click();
    await frame.waitForFunction(key => document.querySelector('.db-board').dashboardSnapshot().view === key,view.key);
  };
  const submitQuery = () => frame.locator('[data-dashboard-query-mount] .wui-button-dark').click();
  const reset = () => frame.locator('[data-dashboard-query-mount]').getByRole('button',{name:'重置',exact:true}).click();
  check('file entry boots into exactly one workbench and dashboard', shell.url().startsWith('file:') &&
    (await Promise.all(shell.frames().map(f=>f.locator('[data-ui=source-workbench]').count()))).reduce((a,b)=>a+b,0)===1 &&
    await frame.locator('[data-startup],[data-delivery-tools],.wb-rail').count()===0);

  for (const size of [{width:1440,height:866},{width:1280,height:800},{width:960,height:720},{width:768,height:1024}]) {
    await shell.setViewportSize(size);
    for (const view of config.views) {
      await switchView(view);
      const boardView=frame.locator('[data-db-view="'+view.key+'"]');
      const state=await snapshot();
      const geometry=await boardView.evaluate(grid=>{
        const panel=grid.closest('[role=tabpanel]'),bar=document.querySelector('.db-tinper-tabs>.wui-tabs-bar');
        const tabs=bar?.offsetHeight ? bar.getBoundingClientRect() : null;
        return {width:document.documentElement.scrollWidth,viewport:innerWidth,height:innerHeight,
          panelBottom:panel.getBoundingClientRect().bottom,tabTop:tabs?.top,tabBottom:tabs?.bottom};
      });
      check('viewport and tabs '+view.key+' '+size.width,geometry.width<=geometry.viewport+1 &&
        (geometry.tabTop==null || geometry.panelBottom<=geometry.tabTop+1 && geometry.tabBottom<=geometry.height+1),geometry);
      check('visible blocks '+view.key+' '+size.width,await boardView.locator('[data-db-block]').count()===view.blocks.length);
      for (const block of view.blocks.filter(b=>b.type==='chart')) {
        const selected=block.variants?.[0]||block;
        if (!state.results[selected.query]?.length) continue;
        const chart=boardView.locator('[data-db-block="'+block.key+'"] .db-chart');
        await frame.waitForFunction(({v,b})=>{
          const el=document.querySelector('[data-db-view="'+v+'"] [data-db-block="'+b+'"] .db-chart');
          const canvas=el?.querySelector('canvas');return canvas?.width>0 && canvas.height>0 && window.echarts?.getInstanceByDom(el)?.getWidth()>0;
        },{v:view.key,b:block.key});
        const actual=await chart.evaluate(el=>{
          const instance=window.echarts?.getInstanceByDom(el),canvas=el.querySelector('canvas');
          return {width:canvas?.width,height:canvas?.height,series:instance?.getOption()?.series?.length};
        });
        check('chart draws '+block.key+' '+size.width,actual.width>0 && actual.height>0 && actual.series>0,actual);
      }
      await shell.screenshot({path:path.join(evidence,view.key+'-'+size.width+'.png')});
    }
  }
  await shell.setViewportSize({width:1440,height:866});
  await switchView(config.views[0]);

  const select=globalFilters.find(f=>f.type!=='dateRange' && f.options.length);
  if (select) {
    await frame.locator('.db-query-item-'+select.key+' [role=combobox]').click();
    const option=select.options.find(o=>o.value!==select.default)||select.options[0];
    await frame.locator('.wui-select-item-option:visible').filter({has:frame.getByText(option.label,{exact:true})}).first().click();
    await submitQuery();
    check('select filter applies',(await snapshot()).filters[select.key]===option.value);
    if(config.views.length>1){await switchView(config.views[1]);check('filter survives view switch',(await snapshot()).filters[select.key]===option.value);}
  }
  if(globalFilters.length || config.comparison) await reset();

  const sum=config.queries.find(q=>q.metrics?.some(m=>m.op==='sum'&&!m.where?.length) && !q.where?.length && !q.lastDays && !q.window && !q.windows && !q.bucket && !q.groupBy?.length);
  if(sum){
    const state=await snapshot(),metric=sum.metrics.find(m=>m.op==='sum'&&!m.where?.length);
    const rows=boot.mock.datasets[sum.dataset].records.filter(row=>globalFilters.every(f=>{
      const field=sum.filters[f.key],value=state.filters[f.key];if(field===false || field==null)return true;
      if(f.type==='dateRange')return row[field]>=value[0] && row[field]<=value[1];
      return value==='' || row[field]===value;
    }));
    if(rows.length&&!sum.factPolicy?.identity&&!sum.factPolicy?.kindField){
      const nums=rows.map(r=>r[metric.field]).filter(Number.isFinite);
      const expected=!nums.length||sum.factPolicy?.missingValues==='propagate'&&nums.length!==rows.length?null:nums.reduce((a,v)=>a+v,0);
      const actual=state.results[sum.key]?.[0]?.[metric.key];
      check('sum matches source rows',expected===null?actual===null:Number.isFinite(actual)&&Math.abs(actual-expected)<1e-7,{expected,actual});
    }
  }

  const date=globalFilters.find(f=>f.type==='dateRange');
  if(date){
    const mapped=config.queries.filter(q=>typeof q.filters?.[date.key]==='string');
    const seenDates=new Set(mapped.flatMap(q=>boot.mock.datasets[q.dataset].records.map(r=>r[q.filters[date.key]])));
    if(mapped.length){
      // RangePicker exposes readonly inputs: choose an actual day with no source facts.
      await frame.locator('.db-query-item-'+date.key+' .wui-picker input').first().click();
      const dropdown=frame.locator('.wui-picker-dropdown:visible');
      const days=dropdown.locator('td.wui-picker-cell-in-view[title]:not(.wui-picker-cell-disabled)');
      let day;
      for(let month=0;month<=Math.ceil(seenDates.size/28)+1;month++){
        const dates=await days.evaluateAll(xs=>xs.map(x=>x.title));
        day=dates.find(value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!seenDates.has(value));
        if(day)break;
        await dropdown.locator('.wui-picker-header-next-btn:visible').last().click();
      }
      assert(day,'No unoccupied test date available');
      const d=days.locator('xpath=self::td[@title="'+day+'"]').first();
      await d.click();await d.click();await submitQuery();
      const state=await snapshot();
      check('date range applied',state.filters[date.key].every(value=>value===day),state.filters[date.key]);
      check('queries bound to the empty period have no rows',mapped.every(q=>state.results[q.key].length===0));
      await reset();
    }
  }

  for(const view of config.views){
    await switchView(view);
    for(const block of view.blocks){
      const card=frame.locator('[data-db-view="'+view.key+'"] [data-db-block="'+block.key+'"]');
      if(block.variants?.length){await card.locator('[data-db-variant]').selectOption(block.variants.at(-1).key);check('card variant '+block.key,await card.locator('[data-db-variant]').inputValue()===block.variants.at(-1).key);}
      if(block.type==='table' && await card.locator('tbody tr').count()){
        const sort=card.locator('[data-db-sort]').first();await sort.click();check('table sorting '+block.key,(await sort.textContent()).includes('↑'));
        const next=card.getByRole('button',{name:'下一页',exact:true});if(await next.isEnabled()){await next.click();check('table pagination '+block.key,await card.locator('[aria-current=page]').innerText()==='2');}
      }
      if(block.definition){
        const button=card.locator('[data-db-definition]');
        const toolState=()=>button.evaluate(el=>{
          const style=getComputedStyle(el),bounds=el.getBoundingClientRect();
          const hit=el.ownerDocument.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
          return {opacity:style.opacity,pointerEvents:style.pointerEvents,hovered:el.closest('.db-card').matches(':hover'),
            receivesPointer:Boolean(hit&&(hit===el||el.contains(hit))),hitTag:hit?.tagName,hitClass:hit?.className,
            bounds:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height}};
        });
        const beforeHover=await toolState();
        // Card tools are intentionally revealed on hover/focus; perform that real user step before clicking.
        await card.hover();
        await frame.waitForFunction(([v,b])=>{
          const el=document.querySelector('[data-db-view="'+v+'"] [data-db-block="'+b+'"] [data-db-definition]');
          return el&&getComputedStyle(el).opacity==='1'&&getComputedStyle(el).pointerEvents!=='none';
        },[view.key,block.key]);
        const afterHover=await toolState(),screenshot=path.join(evidence,view.key+'-'+block.key+'-definition-hover.png');
        await shell.screenshot({path:screenshot});
        (report.cardToolObservations??=[]).push({view:view.key,block:block.key,beforeHover,afterHover,screenshot});
        check('definition tool receives pointer after card hover '+block.key,afterHover.hovered&&afterHover.receivesPointer,afterHover);
        await button.click();
        check('definition dialog '+block.key,await frame.locator('dialog[open]').isVisible());
        await shell.keyboard.press('Escape');
      }
      const row=card.locator('[data-db-row]').first();
      if(block.action && await row.count()){
        const before=(await snapshot()).filters;
        await row.click();
        if(block.action.type==='filter'){
          assert.notDeepEqual((await snapshot()).filters,before);
          await frame.locator('[data-db-back]').click();assert.deepEqual((await snapshot()).filters,before);
          record('drill and return '+block.key);
        } else if(block.action.type==='detail'){
          check('object detail '+block.key,await frame.locator('dialog[open]').isVisible());await shell.keyboard.press('Escape');
        } else if(block.action.type==='local'){
          await frame.locator('[data-db-confirm-local]').click();check('session action '+block.key,(await snapshot()).processed>0);
        }
      }
    }
  }
  if(config.thresholds.length){
    const before=(await snapshot()).thresholds,t=config.thresholds[0];
    const settings=()=>frame.locator('[data-db-settings]').click(),input=()=>frame.locator('[data-db-threshold="'+t.key+'"]'),save=()=>frame.locator('[data-db-save]').click();
    await settings();await input().fill(String(t.max+1));await save();check('invalid threshold rejected',await frame.locator('dialog[open]').isVisible());
    await frame.getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual((await snapshot()).thresholds,before);record('cancel keeps threshold');
    await settings();await input().fill(String(t.min));await save();
    check('threshold saved',(await snapshot()).thresholds[t.key]===t.min);
    await shell.reload();frame=await findDashboard(shell);check('threshold survives reload',(await snapshot()).thresholds[t.key]===t.min);
    await settings();await frame.locator('[data-db-defaults]').click();await save();
    assert.deepEqual((await snapshot()).thresholds,Object.fromEntries(config.thresholds.map(t=>[t.key,t.default])));record('threshold defaults restored');
  } else skip('threshold persistence','no thresholds configured');

  for(let i=0;i<12;i++){await switchView(config.views[i%config.views.length]);await frame.locator('[data-db-refresh]').click();}
  const last=await snapshot();check('chart instances bounded',last.charts<=config.views.find(v=>v.key===last.view).blocks.filter(b=>b.type==='chart').length);
  if(config.views.length>1){
    await switchView(config.views[0]);
    const tablist=frame.locator('.db-tinper-tabs [role=tablist]');
    // Tinper focuses the tab list, then the first arrow can initialize its keyboard cursor.
    const transitions=[];
    for(let i=0;i<=config.views.length;i++){
      await tablist.press('ArrowRight');
      await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      transitions.push((await snapshot()).view);
      if(transitions.at(-1)===config.views[1].key)break;
    }
    check('keyboard selects adjacent tab',transitions.includes(config.views[1].key),transitions);
  }
  if(await frame.locator('[data-db-fullscreen]').count()){
    const button=frame.locator('[data-db-fullscreen]');await button.click();
    await frame.waitForFunction(()=>document.fullscreenElement || document.querySelector('[data-db-status]').textContent.includes('操作未完成'));
    if(await frame.evaluate(()=>!!document.fullscreenElement)){
      check('fullscreen enters board',await frame.evaluate(()=>document.fullscreenElement.classList.contains('db-board')));
      await button.click();await frame.waitForFunction(()=>!document.fullscreenElement);record('fullscreen exits');
    } else record('fullscreen rejection visible',{outcome:'environment-rejected',reason:await frame.locator('[data-db-status]').innerText()});
    await frame.evaluate(()=>{document.querySelector('.db-board').requestFullscreen=()=>Promise.reject(Error('test unavailable'));});
    await button.click();check('fullscreen failure feedback',(await frame.locator('[data-db-status]').innerText()).includes('test unavailable'));
  }
  await context.close();context=await offlineContext();
  await context.addInitScript(()=>{const fail=()=>{throw Error('unavailable');};Storage.prototype.getItem=fail;Storage.prototype.setItem=fail;});
  const unavailable=await openEntry(context);
  check('storage failure permits session operation',await unavailable.frame.locator('[data-startup]').count()===0);
  if(config.thresholds.length){
    await unavailable.frame.locator('[data-db-settings]').click();await unavailable.frame.locator('[data-db-save]').click();
    check('failed save preserves inputs',await unavailable.frame.locator('dialog[open]').isVisible() && (await unavailable.frame.locator('[data-db-status]').innerText()).includes('保存失败'));
  }
  if(!single&&config.views.some(v=>v.blocks.some(b=>b.type==='chart'))){
    const fault=await browser.newContext({offline:true,serviceWorkers:'block'});
    try{
      await fault.route('**/echarts.min.js',route=>route.abort('failed'));
      const broken=await openEntry(fault),view=config.views.find(v=>v.blocks.some(b=>b.type==='chart'));
      const allowedMetrics=await broken.frame.locator('.db-metric-value:visible').allTextContents();
      if(config.views.length>1)await broken.frame.locator('.db-tinper-tabs [role=tab][nodekey="'+view.key+'"]').click();
      const errors=await broken.frame.locator('[data-db-content] [role=alert]:visible').allTextContents();
      if(errors.some(t=>t.includes('图表资源不可用'))){
        await fault.unroute('**/echarts.min.js');
        const reopened=await openEntry(fault);
        if(config.views.length>1)await reopened.frame.locator('.db-tinper-tabs [role=tab][nodekey="'+view.key+'"]').click();
        await reopened.frame.locator('.db-chart canvas:visible').first().waitFor();
        check('restoring the shipped chart resource recovers a real chart on reopen',true,{unavailable:errors,readableMetricCount:allowedMetrics.length});
      }else checks.push({status:'NOT_COVERED',title:'chart vendor failure and recovery',reason:'No visible populated chart in the chosen view exercised the missing resource'});
    }finally{await fault.close();}
  }
  check('zero network, file, or browser failures',![network,missing,errors,outOfScope].some(items=>items.length));
  check('entry unchanged',await digest(sourceEntry)===report.entrySha256);
} catch(e) {
  checks.push({title:e.message,status:'FAIL'});
  process.exitCode=1;
} finally {
  await context?.close();
  await browser?.close();
  report.status=checks.some(row=>row.status==='FAIL') || [network,missing,errors,outOfScope].some(list=>list.length) ? 'FAIL' : checks.some(row=>row.status==='NOT_COVERED')?'NOT_COVERED':'PASS';
  if(report.status!=='PASS')process.exitCode=1;
  await fs.writeFile(path.join(evidence,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({status:report.status,passed:checks.filter(x=>x.status==='PASS').length,skipped:checks.filter(x=>x.status==='NOT_APPLICABLE').length,evidence}));
}
