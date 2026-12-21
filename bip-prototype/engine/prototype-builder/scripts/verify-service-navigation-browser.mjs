#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {engineStatus, launchBrowser} from '../packages/bip-support/browser/engine.mjs';

const args=process.argv.slice(2), opts={};
for(let i=0;i<args.length;i+=2){
  if(!['--html','--delivery','--qa','--kind'].includes(args[i])||!args[i+1]) throw Error('Use --html ABS_HTML --delivery ABS_DELIVERY --qa ABS_NEW_QA --kind simple|complex');
  opts[args[i]]=args[i+1];
}
const input=opts['--html'], delivery=opts['--delivery'], qa=opts['--qa'], kind=opts['--kind'];
if(![input,delivery,qa].every(x=>x&&path.isAbsolute(x))||!['simple','complex'].includes(kind)) throw Error('Absolute inputs and simple|complex kind are required');
if(fs.existsSync(qa)) throw Error('QA directory must be new');
fs.mkdirSync(qa,{recursive:true});
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const boot=JSON.parse(fs.readFileSync(path.join(delivery,'index.html'),'utf8').match(/<script\b[^>]*\bid=["']delivery-data["'][^>]*>([\s\S]*?)<\/script>/i)[1]);
const homeKey=boot.model.key, expected=kind==='simple'
  ? [{key:'PurchaseOrderList',title:'采购订单'},{key:'SupplierDetail',title:'供应商'}]
  : [{key:'PurchaseOrderList',title:'采购订单'},{key:'PurchaseReceiptList',title:'收货单'}];
const standalone=path.resolve(input)!==path.join(path.resolve(delivery),'index.html');
let file=input;
if(standalone){
  fs.mkdirSync(path.join(qa,'file-only'));
  file=path.join(qa,'file-only','prototype.html');
  fs.copyFileSync(input,file);
}
const report={schemaVersion:'prototype-builder.service-navigation-browser/v1',status:'RUNNING',kind,
  input,delivery,file,standalone,startedAt:new Date().toISOString(),inputSha256:hash(input),
  driver:{path:fileURLToPath(import.meta.url),sha256:hash(fileURLToPath(import.meta.url))},
  scope:'SOURCE_REGRESSION; independent browser evidence, not native host or final-package acceptance',
  checks:[],screenshots:[],errors:[],consoleErrors:[],networkRequests:[],serverStarted:false};
let browser,context,page,host;
const save=()=>fs.writeFileSync(path.join(qa,'RESULT.json'),JSON.stringify(report,null,2)+'\n');
const attr=value=>JSON.stringify(value);
async function visibleFrame(key){
  const end=Date.now()+20000;
  while(Date.now()<end){
    for(const f of page.frames()){
      try {
        if(!await f.evaluate(k=>window.DeliveryUI?.model?.key===k&&document.body?.dataset.ready==='true',key)) continue;
        let visible=true;
        for(let p=f;p!==page.mainFrame();p=p.parentFrame()) if(!await(await p.frameElement()).isVisible()){visible=false;break;}
        if(visible) return f;
      } catch {}
    }
    await new Promise(resolve=>setTimeout(resolve,70));
  }
  throw Error('No visible ready frame: '+key);
}
async function active(key){await host.waitForFunction(k=>document.body.dataset.activePage===k,key);return visibleFrame(key);}
async function home(){await host.locator('.wb-homeButton').click();await active(homeKey);}
async function entries(){
  return host.locator('[data-wb-section="common"] > [data-action="wb-home-open"]').evaluateAll(nodes=>nodes.filter(n=>!n.hidden).map(n=>({
    key:n.dataset.key,title:n.querySelector('.wb-appMenuTitle')?.textContent.trim()||n.textContent.trim(),
    icon:n.querySelector('.wb-appMenuIcon')?.innerHTML||null,
    generated:n.hasAttribute('data-rail-common-generated')
  })));
}
async function assertServices(){const rows=await entries();assert.deepEqual(rows.map(({key,title})=>({key,title})),expected);return rows;}
async function navigationState(){return host.evaluate(()=>({
  active:document.body.dataset.activePage,home:document.querySelector('.wb-homeButton')?.getAttribute('aria-current'),
  homeSelected:DeliveryUI.workbenchState.homeSelected,top:DeliveryUI.workbenchState.top,
  selected:[...document.querySelectorAll('[data-nav-menu].wb-navActive')].map(n=>n.dataset.key)
}));}
async function screenshot(name){
  const target=path.join(qa,name+'.png');await page.screenshot({path:target});
  report.screenshots.push({path:target,sha256:hash(target)});
}
async function check(label,run){
  const start=Date.now();
  try{const evidence=await run();report.checks.push({label,status:'PASS',ms:Date.now()-start,evidence});console.log('PASS '+label);}
  catch(error){report.checks.push({label,status:'FAIL',ms:Date.now()-start,error:String(error.stack||error)});await screenshot('FAIL-'+label).catch(()=>{});throw error;}
  finally{save();}
}
async function service(key,via='common'){
  await home();
  if(via==='common') await host.locator('.wb-rail').hover();
  const selector=via==='common'?'[data-wb-section="common"] > [data-action="wb-home-open"]':'.wb-quickApp';
  await host.locator(selector+'[data-key='+attr(key)+']').click();
  return active(key);
}
async function physicalClick(frame,selector){
  const button=frame.locator(selector).first();
  const box=await button.boundingBox();assert(box,'button must have a visible box');
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
}
const watchdog=setTimeout(()=>{report.totalTimeout=true;report.status='FAIL';save();browser?.close().catch(()=>{});},180000);
try{
  const launched=await launchBrowser(engineStatus(),{channel:'chrome'});
  browser=launched.browser;report.browser={channel:launched.channel,version:launched.kernelVersion};
  context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  await context.setOffline(true);
  await context.route(/^https?:/i,route=>{report.networkRequests.push(route.request().url());return route.abort();});
  page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',error=>report.errors.push(String(error)));
  page.on('console',message=>{if(message.type()==='error')report.consoleErrors.push(message.text());});
  page.on('websocket',socket=>report.networkRequests.push(socket.url()));
  await page.goto(pathToFileURL(file).href,{waitUntil:'load'});
  host=await visibleFrame(homeKey);
  await home();
  await check('hydrated-common-has-two-services',async()=>{
    const rows=await assertServices();
    assert(rows.every(row=>!row.generated),'retain generated service buttons and original icons');
    await host.locator('.wb-rail').hover();
    await screenshot('common-two-services-1440');
    return rows;
  });
  await check('top-demonstration-navigation-stays-at-home',async()=>{
    const controls=await host.locator('[data-nav-menu]').evaluateAll(nodes=>nodes.map(n=>({label:n.textContent.trim(),disabled:n.disabled,aria:n.getAttribute('aria-disabled')})));
    assert(controls.length&&controls.every(n=>n.disabled&&n.aria==='true'));
    const before=await navigationState();assert.equal(before.home,'page');assert.equal(before.homeSelected,true);assert.deepEqual(before.selected,[]);
    await physicalClick(host,'[data-nav-menu]:visible');
    assert.deepEqual(await navigationState(),before);
    return {controls,before,after:await navigationState()};
  });
  await check('both-common-service-entries-open',async()=>{
    const opened=[];
    for(const item of expected){await service(item.key);opened.push((await navigationState()).active);await assertServices();}
    return opened;
  });
  await check('both-home-quick-apps-open',async()=>{
    const opened=[];
    for(const item of expected){await service(item.key,'quick');opened.push((await navigationState()).active);await assertServices();}
    return opened;
  });
  await check('detail-and-editor-stay-inside-service',async()=>{
    const list=await service('PurchaseOrderList');
    await list.locator('[data-action="record-open"][data-key="orderNo"]').first().click();
    const detail=await active('PurchaseOrderDetail');
    await detail.locator('.bip-detail-actions [data-action="record-edit"]:visible').first().click();
    await active('PurchaseOrderEdit');
    const after=await navigationState();assert.equal(after.home,'page');assert.equal(after.homeSelected,true);assert.deepEqual(after.selected,[]);
    await assertServices();await home();await assertServices();
    return after;
  });
  await check('recent-apps-use-service-entries',async()=>{
    await home();
    await host.locator('[data-action="wb-quick-tab"][data-key="最近常用"]').click();
    const rows=await host.locator('[data-wb-quick-grid] .wb-quickApp').evaluateAll(nodes=>nodes.filter(n=>!n.hidden).map(n=>({key:n.dataset.key,title:n.querySelector('em')?.textContent.trim()})));
    assert.deepEqual(rows,expected);
    await host.locator('[data-wb-quick-grid] .wb-quickApp[data-key='+attr(expected[1].key)+']:visible').click();
    await active(expected[1].key);await assertServices();await home();
    await host.locator('[data-action="wb-quick-tab"][data-key="快捷应用"]').click();
    return rows;
  });
  await check('legacy-page-favorites-do-not-add-detail-or-edit',async()=>{
    const legacy=kind==='simple'?['SupplierEdit','PurchaseOrderDetail','PurchaseOrderEdit']:['PurchaseReceiptEdit','PurchaseOrderDetail','PurchaseReceiptDetail'];
    // Controlled legacy cache fixture; business records and dirty guards are untouched.
    await host.evaluate(keys=>DeliveryUI.write('workbench-menu-favorites:'+DeliveryUI.model.key,keys),legacy);
    await page.reload({waitUntil:'load'});host=await visibleFrame(homeKey);await home();
    const rows=await assertServices();
    for(const item of expected){await service(item.key);await assertServices();}
    return {seededLegacyFavorites:legacy,services:rows};
  });
  await check('responsive-navigation-cannot-switch-workspace',async()=>{
    const widths=[];
    for(const width of [960,540]){
      await page.setViewportSize({width,height:1000});await home();
      await host.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const visible=await host.locator('[data-nav-menu]:visible').evaluateAll(nodes=>nodes.map(n=>({label:n.textContent.trim(),disabled:n.disabled,aria:n.getAttribute('aria-disabled')})));
      assert(visible.every(n=>n.disabled&&n.aria==='true'));
      const before=await navigationState(),more=host.locator('[data-nav-more]');
      const overflowVisible=await more.isVisible();
      let overflow=[];
      if(overflowVisible){
        await more.hover();const menu=host.locator('.wb-navMoreMenu');await menu.waitFor({state:'visible'});
        overflow=await menu.locator('[data-action="wb-top-menu"]').evaluateAll(nodes=>nodes.map(n=>({label:n.textContent.trim(),disabled:n.disabled,aria:n.getAttribute('aria-disabled')})));
        assert(overflow.length&&overflow.every(n=>n.disabled&&n.aria==='true'));
        await physicalClick(host,'.wb-navMoreMenu [data-action="wb-top-menu"]');
      }else if(visible.length) await physicalClick(host,'[data-nav-menu]:visible');
      assert.deepEqual(await navigationState(),before);
      await screenshot('navigation-inert-'+width);
      widths.push({width,visible,overflowVisible,overflow,before,after:await navigationState()});
    }
    return widths;
  });
  await check('offline-no-external-network-or-page-errors',async()=>{
    assert.deepEqual(report.networkRequests,[]);assert.deepEqual(report.errors,[]);assert.deepEqual(report.consoleErrors,[]);
    assert.equal(hash(input),report.inputSha256);
    return {networkRequests:0,pageErrors:0,consoleErrors:0,inputUnchanged:true,standalone};
  });
  report.status='PASS';
}catch(error){report.status='FAIL';report.error=String(error.stack||error);process.exitCode=1;}
finally{
  clearTimeout(watchdog);
  if(browser){await browser.close();report.browserClosed=true;}
  report.finishedAt=new Date().toISOString();report.sourceUnchanged=hash(input)===report.inputSha256;save();
  console.log(JSON.stringify({status:report.status,checks:report.checks.length,report:path.join(qa,'RESULT.json')}));
}
