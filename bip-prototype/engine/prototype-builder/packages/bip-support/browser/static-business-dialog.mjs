import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {engineStatus,launchBrowser} from './engine.mjs';
import {resolveContract,TREE_NODE_ACTIONS} from './contract.mjs';
import {treeNodeActionSequences,treeActionDeclared} from './tree-node-action-sequences.mjs';
import {businessDialogSequence} from './business-dialog-sequences.mjs';
import {temporalWitness,fillTemporal} from './sequences.mjs';
import {rulesFor} from './evidence-invariants.mjs';
import {compileBusinessDialogs} from '../lib/business-dialogs.mjs';

// Tree saves intentionally select the saved node and update its current record.
// Reuse every ordinary dialog invariant except its unchanged-parent expectation;
// that group is replaced by the recorded Tree transition, never a fabricated flag.
function assertTreeDialogEvidence(row,spec,pageSpec){
 const e=row.evidence,writable=field=>!field.readonly&&!field.disabled&&field.editable!==false;
 const expected={key:spec.key,page:pageSpec.key,title:spec.title,fields:spec.fields.map(({key,label,type})=>({key,label,type})),...spec.layout,appearance:spec.appearance?.mode||'linear',controlCount:spec.fields.filter(field=>!field.readonly&&field.type!=='checkbox').length,checkboxFields:spec.fields.filter(field=>field.type==='checkbox').map(field=>({key:field.key,label:field.label,disabled:!writable(field),required:field.required===true}))};
 assert.deepEqual(e.expected,expected,'Tree dialog expectations differ from the bound reviewed dialog');
 assert.deepEqual(e.trigger,spec.trigger,'Tree dialog trigger differs from the bound reviewed action');
 for(const rule of rulesFor(row.id)){
  if(rule.fields.includes('parentUnchanged')){
   assert.deepEqual(rule.fields,['countCorrect','parentUnchanged','otherRowsUnchanged'],'Unknown ordinary parent invariant cannot be adapted');
   const transition=e.parentTransition,before=transition?.before,after=transition?.after;
   assert(e.countCorrect===true&&e.otherRowsUnchanged===true&&e.parentContextUpdatedToSavedNode===true,'Tree save count or isolation was not observed');
   assert(before&&after&&transition.identity===pageSpec.treeMaintenance.identity&&transition.selectedAfter===e.savedBusinessIdentity&&after.current?.id===e.savedId&&after.current?.[transition.identity]===e.savedBusinessIdentity,'Tree save did not select the saved business identity');
   assert.deepEqual(after.current,after.original,'Tree current and original record differ after save');
   for(const key of ['dirty','editing','creating'])assert.deepEqual(after[key],before[key],'Tree save changed parent edit state: '+key);
  }else assert(rule.ok(e),rule.name);
 }
 assert.equal(e.reloadVia,'offline-host-reload','Tree persistence was not checked through the exported host');
}
function assertTreeActionEvidence(row,pageSpec){
 const e=row.evidence,action=row.action,config=pageSpec.treeMaintenance.config;
 if(['create-sibling','create-child','edit','copy'].includes(action))return;
 assert(typeof e.recordId==='string'&&e.recordId,'Tree action has no observed record identity');
 if(action==='view-log'){
  assert(e.actualMetadataOnly===true&&e.noBusinessMutation===true&&Number.isInteger(e.rows)&&e.rows>=0&&e.pages===Math.max(1,Math.ceil(e.rows/10)),'Tree log read is incomplete');return;
 }
 assert(e.reloadPersisted===true&&e.reloadVia==='offline-host-reload'&&e.reopenedPageKey===pageSpec.key,'Tree action has no bound host reload observation');
 if(action==='toggle-status'){
  const declared=pageSpec.treeMaintenance.actions.find(item=>item.key===action),valid=[config.enabledValue,config.disabledValue];
  assert(Array.isArray(e.transitions)&&e.transitions.length===2,'Tree toggle did not observe both directions');
  for(const step of e.transitions)assert(valid.includes(step.before)&&valid.includes(step.after)&&step.before!==step.after&&step.nextLabel===(step.after===config.disabledValue?(declared.enableLabel||'启用'):(declared.label||'停用')),'Tree toggle state or next label differs from declaration');
  assert(e.transitions[0].after===e.transitions[1].before&&e.transitions[1].after===e.transitions[0].before,'Tree toggle did not return to its original state');
 }else if(action==='delete')assert(e.cancelUnchanged===true&&e.leafDeleted===true&&(e.parentDeletionBlocked===true||e.parentDeletionBlocked==='NOT_APPLICABLE_NO_PARENT_WITH_CHILDREN'),'Tree deletion isolation is incomplete');
 else assert.fail('Unknown Tree action cannot be accepted');
}

export async function runStaticBusinessDialogProbe({htmlFile,outputDir,runId,manifest,plan,bindings}){
 const startedAt=new Date().toISOString(),checks=[],requests=[],errors=[],limits=[
  'PC workbench standard list pages with declared business dialogs; other page kinds remain unsupported by this probe.',
  'One 1440x960 offline browser viewport; visible UI actions exercise the real exported runtime.',
  'Input byte binding and isolated test business coverage do not authenticate user requirements or backend behavior.'
 ],report={schemaVersion:'prototype-builder.static-business-dialog-probe/v1',runId,startedAt,checks,limits,coverage:{dialogs:[]},artifacts:[]};
 const specs=plan.pages||[];
 if(manifest.platform!=='pc'||manifest.pageMap?.frame!=='workbench'||specs.length!==1||specs.some(page=>!['list','tree-list'].includes(page.kind)||!page.businessDialogs?.length)){
  checks.push({id:'dialog.scope',status:'NOT_COVERED',code:'STATIC_BUSINESS_DIALOG_SCOPE_UNSUPPORTED'});
  return {...report,status:'NOT_COVERED'};
 }
 const engine=engineStatus();if(!engine.ok)throw Error('Browser engine unavailable: '+engine.reason);
 const original=await fs.readFile(htmlFile),hash=value=>crypto.createHash('sha256').update(value).digest('hex');
 assert.equal(hash(original),bindings.html.sha256,'HTML bytes changed');
 const source=await fs.readFile(bindings.requirement.path,'utf8');assert.equal(hash(source),bindings.requirement.sha256,'Requirement bytes changed');
 const contract=await resolveContract(path.dirname(bindings.deliveryManifest.path));
 const target=path.join(outputDir,'business-dialog-offline.html');await fs.writeFile(target,original,{flag:'wx'});report.artifacts.push({kind:'isolated-html',path:target});
 let launched,context,page;
 try{
  launched=await launchBrowser(engine,{boundedShutdown:true});
  context=await launched.browser.newContext({viewport:{width:1440,height:960},offline:true,serviceWorkers:'block'});
  context.on('request',request=>requests.push(request.url()));
  page=await context.newPage();page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));
  report.environment={driver:'playwright-core',version:engine.version,channel:launched.channel,offline:true,viewport:{width:1440,height:960}};
  await page.goto(pathToFileURL(target).href,{waitUntil:'load'});
  const frameFor=async key=>{
   for(let attempt=0;attempt<100;attempt++){
    for(const frame of page.frames())if(await frame.evaluate(key=>window.DeliveryUI?.model?.key===key&&document.body?.dataset.ready==='true',key).catch(()=>false)){
     if(frame===page.mainFrame()||await (await frame.frameElement()).isVisible())return frame;
    }
    await page.waitForTimeout(50);
   }
   throw Error('Visible offline list frame missing: '+key);
  };
  for(const spec of specs){
   if(spec.key!==plan.entry)throw Error('Offline dialog probe does not yet navigate multiple workbench service entries');
   let frame=await frameFor(spec.key),model=await frame.evaluate(()=>window.DeliveryUI.model);
   const compiled=compileBusinessDialogs(spec.businessDialogs,{page:spec,entity:plan.entities[spec.entity],source});
   assert.deepEqual(model.businessDialogs,compiled,'Exported dialog model differs from reviewed plan');
   checks.push({id:'dialog.source-map.'+spec.key,status:'PASS',details:{page:spec.key,dialogKeys:compiled.map(item=>item.key)}});
   const pageSpec=contract.pages.find(item=>item.key===spec.key);
   if(pageSpec?.treeMaintenance||compiled.some(dialog=>dialog.trigger.scope==='tree')){
    assert(spec.kind==='tree-list'&&pageSpec?.production===true&&pageSpec.kind==='tree-list'&&pageSpec.treeMaintenance,'Static Tree dialogs require a production maintenance contract');
    assert(compiled.every(dialog=>dialog.trigger.scope==='tree'),'Mixed Tree and ordinary dialog scopes are unsupported by this probe');
    assert.deepEqual(model.businessDialogs,pageSpec.businessDialogs,'Static and native bound Tree dialog models differ');
    assert.deepEqual(model.requiredActions,pageSpec.required,'Static Tree action declarations differ from the bound contract');
    const actions=pageSpec.treeMaintenance.actions.map(item=>item.key),required=pageSpec.required.filter(action=>TREE_NODE_ACTIONS.includes(action));
    assert(actions.length&&new Set(actions).size===actions.length&&actions.every(action=>treeActionDeclared(pageSpec,action)),'Tree actions lack unique dual declarations');
    assert.deepEqual([...actions].sort(),[...required].sort(),'A required Tree action lacks a maintenance declaration');
    const writes=actions.filter(action=>['create-sibling','create-child','edit','copy'].includes(action));
    assert.deepEqual(compiled.map(dialog=>dialog.trigger.action).sort(),[...writes].sort(),'Tree write actions do not each have one reviewed dialog');
    limits[0]='PC workbench single-page list dialogs or explicitly declared standard maintenance Tree actions; other page kinds remain unsupported by this probe.';
    const rows=await treeNodeActionSequences({page:frame,pageSpec,target:{page:spec.key,platform:'pc',role:'page',viewport:'1440x960'},temporalWitness,fillTemporal,reopen:async()=>{
     await page.reload({waitUntil:'load'});frame=await frameFor(spec.key);const reopened=await frame.evaluate(()=>window.DeliveryUI.model);
     assert.deepEqual(reopened.businessDialogs,compiled,'Reopened Tree dialog model differs from the reviewed source');assert.deepEqual(reopened.requiredActions,pageSpec.required,'Reopened Tree action declarations changed');return frame;
    }});
    const actionRows=rows.filter(row=>row.id==='sequence-tree-node-action'),dialogRows=rows.filter(row=>row.id==='sequence-business-dialog');
    assert.deepEqual(actionRows.map(row=>row.action).sort(),[...actions].sort(),'Tree action observations are missing, duplicated or unknown');
    assert.deepEqual(dialogRows.map(row=>row.action).sort(),compiled.map(dialog=>dialog.key).sort(),'Tree dialog observations are missing, duplicated or unknown');
    report.coverage.treeActions=[];
    for(const row of actionRows){
     assert(['PASS','FAIL','NOT_COVERED'].includes(row.status),'Invalid Tree action observation status');if(row.status==='PASS')assertTreeActionEvidence(row,pageSpec);
     checks.push({id:'tree.interaction.'+spec.key+'.'+row.action,status:row.status,details:row.evidence,...(row.code?{code:row.code}:{})});report.coverage.treeActions.push({page:spec.key,action:row.action,status:row.status});
    }
    for(const dialog of compiled){
     const row=dialogRows.find(item=>item.action===dialog.key),actionRow=actionRows.find(item=>item.action===dialog.trigger.action);
     assert.equal(row.status,actionRow.status,'Tree dialog and action verdicts disagree');assert.deepEqual(row.evidence,actionRow.evidence,'Tree dialog and action observations disagree');
     if(row.status==='PASS')assertTreeDialogEvidence(row,dialog,pageSpec);
     checks.push({id:'dialog.interaction.'+spec.key+'.'+dialog.key,status:row.status,details:row.evidence,...(row.code?{code:row.code}:{})});report.coverage.dialogs.push({page:spec.key,key:dialog.key,status:row.status});
    }
    const file=path.join(outputDir,'tree-actions-final.png');await page.screenshot({path:file,fullPage:true});report.artifacts.push({kind:'screenshot',path:file});continue;
   }
   for(const dialog of compiled){
    frame=await frameFor(spec.key);
    const row=await businessDialogSequence({page:frame,pageSpec:contract.pages.find(item=>item.key===spec.key),target:{page:spec.key,platform:'pc',role:'page',viewport:'1440x960'},spec:dialog,temporalWitness,fillTemporal,reopen:async()=>{await page.reload({waitUntil:'load'});return frameFor(spec.key);}});
    if(row.status==='PASS')for(const rule of rulesFor(row.id))assert(rule.ok(row.evidence),rule.name);
    checks.push({id:'dialog.interaction.'+spec.key+'.'+dialog.key,status:row.status,details:row.evidence,...(row.code?{code:row.code}:{})});
    report.coverage.dialogs.push({page:spec.key,key:dialog.key,status:row.status});
    const file=path.join(outputDir,'dialog-'+dialog.key+'.png');await page.screenshot({path:file,fullPage:true});report.artifacts.push({kind:'screenshot',path:file});
   }
  }
  const external=requests.filter(url=>/^https?:|^wss?:/i.test(url));
  checks.push({id:'offline.integrity',status:external.length||errors.length?'FAIL':'PASS',details:{externalRequests:external,pageErrors:errors}});
 }catch(error){checks.push({id:'dialog.execution',status:'FAIL',error:{message:error.message,stack:error.stack}});}
 finally{
  try{await context?.close();await launched?.close();}catch(error){
   checks.push({id:'browser.cleanup',status:'FAIL',error:{message:error.message}});try{await launched?.abort();}catch{}
  }
 }
 return {...report,status:checks.some(row=>row.status==='FAIL')?'FAIL':checks.some(row=>row.status==='NOT_COVERED')?'NOT_COVERED':'PASS',finishedAt:new Date().toISOString()};
}
