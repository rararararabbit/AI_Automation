import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {engineStatus,launchBrowser} from './engine.mjs';
import {INTERACTION_PROBE as P,resolveContract} from './contract.mjs';
import {inlineAlertSequences} from './inline-alert-sequences.mjs';
import {inlineAlertEvidenceValid} from './inline-alert-evidence.mjs';
import {compileInlineAlerts} from '../lib/inline-alerts.mjs';
import {compileBusinessDialogs} from '../lib/business-dialogs.mjs';

// Separate from document/business-flow PASS: every declared alert is independently exercised.
export async function runStaticInlineAlertProbe({htmlFile,outputDir,runId,manifest,plan,bindings}){
 const report={schemaVersion:'prototype-builder.static-inline-alert-probe/v1',runId,startedAt:new Date().toISOString(),checks:[],artifacts:[],coverage:{alerts:[]},limits:['One offline 1440x960 browser viewport. Only the actually visible entry page is covered; other declared pages are explicitly NOT_COVERED.','Synthetic independent-browser results do not establish native-host visibility or T1.']},requests=[],errors=[];
 const specs=(plan.pages||[]).filter(p=>p.inlineAlerts?.length||p.businessDialogs?.some(d=>d.inlineAlerts?.length));
 if(!specs.length)return {...report,status:'NOT_COVERED'};
 const hash=v=>crypto.createHash('sha256').update(v).digest('hex'),html=await fs.readFile(htmlFile),source=await fs.readFile(bindings.requirement.path,'utf8');
 assert.equal(hash(html),bindings.html.sha256);assert.equal(hash(source),bindings.requirement.sha256);
 const contract=await resolveContract(path.dirname(bindings.deliveryManifest.path)),target=path.join(outputDir,'inline-alert-offline.html');
 await fs.writeFile(target,html,{flag:'wx'});report.artifacts.push({kind:'isolated-html',path:target});
 const engine=engineStatus();if(!engine.ok)throw Error('Browser engine unavailable: '+engine.reason);
 let launched,context,page;
 const addRows=rows=>{for(const row of rows){if(row.status==='PASS')assert(inlineAlertEvidenceValid(row.evidence));report.checks.push({id:'inline-alert.'+row.page+'.'+row.action,status:row.status,details:row.evidence,...(row.code?{code:row.code}:{})});report.coverage.alerts.push({page:row.page,action:row.action,status:row.status});}};
 try{
  launched=await launchBrowser(engine,{boundedShutdown:true});context=await launched.browser.newContext({viewport:{width:1440,height:960},offline:true,serviceWorkers:'block'});
  context.on('request',request=>requests.push(request.url()));page=await context.newPage();page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));
  await page.goto(pathToFileURL(target).href,{waitUntil:'load'});
  const frameFor=async key=>{
   for(let i=0;i<100;i++){
    for(const frame of page.frames())if(await frame.evaluate(key=>window.DeliveryUI?.model?.key===key&&document.body?.dataset.ready==='true',key).catch(()=>false)){
     if(frame===page.mainFrame()||await(await frame.frameElement()).isVisible())return frame;
    }
    await page.waitForTimeout(50);
   }
   throw Error('Visible inline-alert entry missing: '+key);
  };
  for(const spec of specs){
   if(manifest.platform!=='pc'||spec.key!==plan.entry){report.checks.push({id:'inline-alert.scope.'+spec.key,status:'NOT_COVERED',code:'STATIC_INLINE_ALERT_PAGE_NOT_OPENED'});continue;}
   const frame=await frameFor(spec.key),model=await frame.evaluate(()=>window.DeliveryUI.model),pageSpec=contract.pages.find(p=>p.key===spec.key),targetRow={page:spec.key,platform:'pc',role:'page',viewport:'1440x960'};
   assert.deepEqual(model.inlineAlerts,compileInlineAlerts(spec.inlineAlerts,{source}),'Exported page alerts differ from original reviewed plan');
   addRows(await inlineAlertSequences({page:frame,pageSpec,target:targetRow,alerts:model.inlineAlerts}));
   const dialogs=compileBusinessDialogs(spec.businessDialogs,{page:spec,entity:plan.entities[spec.entity],source})||[];
   assert.deepEqual(model.businessDialogs||[],dialogs,'Exported dialog alerts differ from original reviewed plan');
   for(const dialog of dialogs.filter(d=>d.inlineAlerts?.length)){
    if(dialog.trigger.action==='edit'){const row=frame.locator(P.rows).first();await row.hover();await row.locator(P.businessDialogRowEdit).first().click();}
    else await frame.locator(P.createAction).first().click();
    const visible=frame.locator(P.businessDialog(dialog.key));await visible.waitFor({state:'visible'});
    addRows(await inlineAlertSequences({page:frame,pageSpec,target:targetRow,alerts:dialog.inlineAlerts,dialogKey:dialog.key}));
    await visible.locator(P.businessDialogCancel).click();
   }
   const image=path.join(outputDir,'inline-alert-'+spec.key+'.png');await page.screenshot({path:image,fullPage:true});report.artifacts.push({kind:'screenshot',path:image});
  }
  const external=requests.filter(url=>/^https?:|^wss?:/i.test(url));report.checks.push({id:'inline-alert.offline-integrity',status:external.length||errors.length?'FAIL':'PASS',details:{externalRequests:external,pageErrors:errors}});
 }catch(error){report.checks.push({id:'inline-alert.execution',status:'FAIL',error:{message:error.message}});}
 finally{try{await context?.close();await launched?.close();}catch(error){report.checks.push({id:'inline-alert.cleanup',status:'FAIL',error:{message:error.message}});try{await launched?.abort();}catch{}}}
 return {...report,status:report.checks.some(c=>c.status==='FAIL')?'FAIL':report.checks.some(c=>c.status==='NOT_COVERED')?'NOT_COVERED':'PASS',finishedAt:new Date().toISOString()};
}
