import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {engineStatus,launchBrowser} from './engine.mjs';
import {readonlyDocumentPlanScope,ReadonlyDocumentScopeError as Uncovered} from '../lib/readonly-document-scope.mjs';
import {normalizeProjectedNumericRecords} from '../lib/numeric-record-values.mjs';
import {assertReadonlyDetailMinimumSources} from '../lib/document-reference-scenarios.mjs';
import {loadParsedRequirementInput,requiresParsedRequirementInput} from '../lib/requirement-input.mjs';
import {assertInitialProjection,assertOriginalFieldDeclaration,clickVisibleDocumentBrowseAction,
  clickVisibleDocumentServiceEntry,verifyEmptyDocumentListBoot} from './static-document.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString(),quote=value=>JSON.stringify(String(value));
const own=(value,key)=>Object.hasOwn(value||{},key);
const empty=value=>value===''||value===null||value===undefined;
const writeChecks=['document.reference-cancel-confirm','document.detail-backfill','document.numeric',
  'document.detail-rows','document.save-reload','document.draft-isolation','document.explicit-empty'];
export const STATIC_READONLY_DOCUMENT_CHECKS=Object.freeze(['readonly.boot','readonly.source-map',
  'readonly.controls','readonly.list-query','readonly.content','readonly.close-reopen',...writeChecks,'offline.integrity']);
const nc=(code,details)=>{throw new Uncovered(code,details);};
const subset=(actual,expected,label)=>{
  if(expected&&typeof expected==='object'){
    assert(actual&&typeof actual==='object',label+' must be an object');
    if(Array.isArray(expected))assert.equal(actual.length,expected.length,label+' length');
    for(const [key,value] of Object.entries(expected))subset(actual[key],value,label+'.'+key);
  }else assert.deepEqual(actual,expected,label);
};

// No-edit is not evidence of read-only intent. Replay the same direct, scoped
// original-source exception and the same standard list-carrier normalization.
export function readonlyDocumentScope({manifest,plan,requirement}){
  if(manifest.platform!=='pc'||(manifest.pageMap?.frame||manifest.frame)!=='workbench')nc('UNSUPPORTED_READONLY_SCOPE');
  if(plan.semanticReview?.status!=='complete'||plan.semanticReview.unresolved?.length||
    manifest.production?.mode!=='reviewed-production'||manifest.production.semanticStatus!=='complete')nc('REVIEWED_READONLY_PLAN_REQUIRED');
  const scope=readonlyDocumentPlanScope({plan,requirement}),{normalized,detail,list}=scope;
  if(manifest.pageMap?.entry!==list.key)nc('READONLY_LIST_DETAIL_ROUTES_REQUIRED');
  const hostKey=manifest.pageMap?.host?.pageKey;
  if(!hostKey)nc('DECLARED_WORKBENCH_HOST_REQUIRED');
  const expected=normalized.pages.map(page=>page.key).sort();
  assert.deepEqual((manifest.pageMap.pages||[]).map(page=>page.pageKey).sort(),expected,'Actual read-only page inventory');
  assert.deepEqual((manifest.pageSpecs||[]).map(page=>page.key).sort(),expected,'No undeclared write surface');
  for(const spec of manifest.pageSpecs)assert.equal(spec.template,spec.key===detail.key?'DetailPageTinperTemplate':'StandardListTinperTemplate','Read-only template');
  return {...scope,hostKey};
}

export function assertReadonlyDocumentModel(model,scope,kind){
  const page=kind==='detail'?scope.detail:scope.list;
  assert.equal(model.key,page.key);assert.equal(model.kind,kind);assert.equal(model.dataset,scope.entityKey);
  assert.equal(model.businessProduction,true);assert.notEqual(model.recordCreateAllowed,true,'No create permission');
  assert.deepEqual(model.requiredActions||[],page.actions||[],'Exact read-only actions');
  assert.deepEqual(model.routes||{},Object.fromEntries(Object.entries(page.routes||{}).map(([key,value])=>[key,value+'.html'])),'Exact read-only routes');
  for(const entry of model.navigation||[])assert(['list','detail'].includes(entry.kind),'No hidden editor in navigation');
  for(const table of Object.values(model.tables||{})){
    assert(!table.columns?.some(column=>column.editable===true),'No writable table column');
    assert((table.rowActions||[]).every(action=>['detail','browse'].includes(action.key)),'No write row action');
  }
  assert(!(model.toolbar?.actionGroups||[]).length&&!model.toolbar?.danger,'No write toolbar groups');
}

export function readonlyNumericText(value,field){
  if(empty(value))return '--';
  assert(['string','number'].includes(typeof value)&&/^-?\d+(?:\.\d+)?$/.test(String(value))&&Number.isFinite(Number(value)),'Valid decimal: '+field.key);
  const text=String(value),negative=text.startsWith('-'),[whole,fraction='']=text.replace(/^-/,'').split('.');
  if(field.min!==undefined)assert(Number(value)>=field.min,'Declared minimum: '+field.key);
  if(field.max!==undefined)assert(Number(value)<=field.max,'Declared maximum: '+field.key);
  const precision=field.precision??(field.type==='money'?2:null);
  if(precision===null)return text;
  assert(Number.isSafeInteger(precision)&&precision>=0&&precision<=8,'Supported precision: '+field.key);
  assert(fraction.length<=precision,'Declared precision must not round: '+field.key);
  return (negative&&/[1-9]/.test(whole+fraction)?'-':'')+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(precision?'.'+fraction.padEnd(precision,'0'):'');
}

async function readBoot(binding){
  assert(binding,'Bound page source required');const bytes=await fs.readFile(binding.path);
  assert.equal(sha(bytes),binding.sha256,'Bound page bytes unchanged');
  const scripts=[...bytes.toString('utf8').matchAll(/<script\b[^>]*\bid=["']delivery-data["'][^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1,'Exactly one sealed boot model');return JSON.parse(scripts[0][1]);
}
const fieldProps=['type','control','precision','scale','percentage','required','readonly','readOnly','editable','disabled',
  'options','reference','multiple','backfill','unit','unitSource','min','max','formula','visibleWhen','optionSource','default','minimumSourceQuote'];

/** A narrow read-only profile. It observes original data; it never creates a witness record. */
export async function runStaticReadonlyDocumentProbe({htmlFile,outputDir,runId,manifest,plan,bindings}){
  const startedAt=now(),start=Date.now(),checks=[],artifacts=[],coverage={profile:'explicit-readonly'};
  const report={schemaVersion:'prototype-builder.static-document-probe/v1',runId,startedAt,checks,artifacts,coverage,
    sourceStatuses:{requirementAttestation:plan.requirementAttestation||null,semanticReview:plan.semanticReview||null},
    limits:['PC workbench, one explicitly read-only entity, a list/detail pair and at most one owned detail table.',
      'Only visible UI navigation and query input; no record injection, hidden action invocation or business writes.',
      'An empty declared record set proves the empty list and query state; no value-bearing detail or matching-record query is invented.',
      'Initial projection and scoped read-only evidence do not certify complete requirement semantics, source identity, native T1 or a backend.']};
  const original=await fs.readFile(htmlFile),source=await fs.readFile(bindings.requirement.path);
  assert.equal(sha(original),bindings.html.sha256);assert.equal(sha(source),bindings.requirement.sha256);
  const requirement=source.toString('utf8');let scope;
  try{scope=readonlyDocumentScope({manifest,plan,requirement});}
  catch(error){
    if(!(error instanceof Uncovered))throw error;
    for(const id of STATIC_READONLY_DOCUMENT_CHECKS)checks.push({id,status:'NOT_COVERED',at:now(),code:error.code,details:error.details});
    return {...report,status:'NOT_COVERED',finishedAt:now(),elapsedMs:Date.now()-start};
  }
  coverage.scope={entity:scope.entityKey,listPage:scope.list.key,detailPage:scope.detail.key,hostPage:scope.hostKey,editPage:null};
  const boots={};
  for(const mapping of manifest.pageMap.pages)boots[mapping.pageKey]=await readBoot(bindings.sourceFiles[mapping.file]);
  const listModel=boots[scope.list.key].model,detailModel=boots[scope.detail.key].model;
  const header=(detailModel.groups||[]).flatMap(group=>group.fields||[]),columns=scope.tableKey?detailModel.tables?.[scope.tableKey]?.columns||[]:[];
  const projectedPlan=structuredClone(scope.normalized);
  normalizeProjectedNumericRecords(projectedPlan,{datasets:{},pages:Object.values(boots).map(boot=>({dataset:boot.model.dataset,config:boot.model}))});
  const expected=projectedPlan.entities[scope.entityKey].records;
  const single=path.join(outputDir,'single-file'),evidence=path.join(outputDir,'evidence'),screenshots=path.join(outputDir,'screenshots');
  await fs.mkdir(single);await fs.mkdir(evidence);await fs.mkdir(screenshots);
  const target=path.join(single,'prototype.html'),url=pathToFileURL(target).href;await fs.writeFile(target,original,{flag:'wx'});
  let storagePrefix=null;
  const write=async(name,data)=>{const file=path.join(evidence,name+'.json');await fs.writeFile(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});artifacts.push({kind:'evidence',path:file});};
  const requests=[],errors=[],failures=[],sockets=[],storageWrites=[],cleanupErrors=[];let browser,context,page,list,baseline,bootReady=false,contractReady=false,browserClosed=false;
  const observed=frame=>frame.evaluate(()=>({key:DeliveryUI.model.key,dataset:DeliveryUI.model.dataset,records:DeliveryUI.records,
    current:DeliveryUI.current,editing:DeliveryUI.editing,dirty:DeliveryUI.dirty,model:DeliveryUI.model,
    businessStorageKey:DeliveryUI.namespace+':records:'+DeliveryUI.model.dataset,
    businessStorage:localStorage.getItem(DeliveryUI.namespace+':records:'+DeliveryUI.model.dataset)}));
  async function frame(key){
    const end=Date.now()+10000;
    do{for(const item of page.frames()){
      if(!await item.evaluate(k=>document.readyState==='complete'&&document.body?.dataset.ready==='true'&&window.DeliveryUI?.model?.key===k,key).catch(()=>false))continue;
      let visible=item!==page.mainFrame();for(let current=item;visible&&current!==page.mainFrame();current=current.parentFrame())visible=await(await current.frameElement()).isVisible();
      if(visible)return item;
    }await page.waitForTimeout(40);}while(Date.now()<end);
    throw Error('Visible ready page unavailable: '+key);
  }
  const businessStorageCall=call=>call.method==='clear'||baseline&&[baseline.businessStorageKey,storagePrefix+baseline.businessStorageKey].includes(call.key);
  async function noStorageWrites(){
    for(const item of page.frames()){
      if(item.isDetached())continue;
      await item.evaluate(async()=>{
        if(!globalThis.__bipReadonlyStorageAudit)throw Error('Read-only storage observer missing');
        globalThis.__bipReadonlyStorageAudit.observe(localStorage);
        await globalThis.__bipReadonlyStorageAudit.flush();
      });
    }
    const writes=storageWrites.filter(businessStorageCall);
    if(writes.length)throw Object.assign(new Error('Read-only business storage write attempted'),{
      code:'READONLY_BUSINESS_STORAGE_WRITE',details:{key:baseline.businessStorageKey,calls:writes}});
  }
  async function unchanged(item){await noStorageWrites();const state=await observed(item);assert.deepEqual(state.records,baseline.records,'Business records unchanged');assert.equal(state.businessStorage,baseline.businessStorage,'Business storage unchanged');assert.equal(state.editing,false,'Read-only state');assert(!state.dirty,'No dirty business draft');return state;}
  const visibleIds=item=>item.locator('#main-table tbody tr[data-row]:visible').evaluateAll(rows=>rows.map(row=>row.dataset.row));
  async function expectIds(item,ids){
    await item.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('#main-table tbody tr[data-row]')].filter(row=>row.getClientRects().length).map(row=>row.dataset.row))===JSON.stringify(expected),ids,{timeout:5000});
    assert.deepEqual(await visibleIds(item),ids);await unchanged(item);
  }
  async function emptyList(item){
    assert.equal(await item.locator('#main-table tbody tr[data-row]').count(),0,'No phantom business rows');
    const empty=item.locator('#main-table tbody .bip-table-empty[data-ui="empty"][role="status"]:visible');
    assert.equal(await empty.count(),1);assert.equal((await empty.innerText()).trim(),'暂无数据');
  }
  async function noWriteControls(item){
    const names=['create','record-create','record-edit','record-save','record-save-next','record-delete','save','save-next','delete','draft','record-draft','record-save-draft','import','record-copy','record-duplicate','record-submit','record-approve','record-reject','record-revoke','detail-row-add','detail-row-insert','detail-row-delete','row-add','row-delete'];
    const selector=names.map(name=>'[data-action='+quote(name)+']').concat(['[data-row-action="edit"]','[data-row-action="delete"]','[data-native-row-operation="edit"]','[data-native-row-operation="delete"]']).join(',');
    const inspect=async()=>{for(const control of await item.locator(selector).all())assert(!(await control.isVisible()&&await control.isEnabled()),'No executable write control');};
    await inspect();
    for(const row of await item.locator('tbody tr[data-row]:visible').all()){
      await row.hover();await inspect();
      const check=row.locator('[data-change="select-row"]');if(await check.count()===1&&await check.isEnabled()){const previous=await check.isChecked();await check.setChecked(!previous);await inspect();await check.setChecked(previous);}
    }
    const menus=item.locator('[data-ui="dropdown"],.bip-detail-header-overflow,.bip-list-toolbar-overflow').filter({has:item.locator(selector)});
    for(const menu of await menus.all()){
      const trigger=menu.locator(':scope > [data-action="dropdown"]:visible');
      if(await trigger.count()===1&&await trigger.isEnabled()){await trigger.click();await inspect();await trigger.press('Escape');}
    }
    const writable=item.locator('#main-form :is(input,textarea,select):not([type="hidden"]),[data-ui="datatable"] :is(input,textarea,select)[data-document-field],[data-ui="datatable"] [contenteditable="true"]');
    for(const control of await writable.all())assert(!(await control.isVisible()&&await control.isEditable()),'No writable business field');
    await unchanged(item);
  }
  async function service(){const host=await frame(scope.hostKey);await host.locator('.wb-homeButton:visible').click();await clickVisibleDocumentServiceEntry(host,scope.list.key);return frame(scope.list.key);}
  async function content(){
    list=await service();await expectIds(list,expected.map(record=>record.id));
    if(!expected.length){await emptyList(list);await noWriteControls(list);return {branch:'declared-empty-list',records:0,detailValueDisplayExercised:false,recordBrowseExpected:false,noPhantomRecord:true};}
    const observations=[];
    for(const record of expected){
      assert(await clickVisibleDocumentBrowseAction(list,record.id,{browseDeclared:scope.list.actions.includes('browse')}),'Declared visible browse entry');
      const detail=await frame(scope.detail.key),state=await unchanged(detail);
      assertReadonlyDocumentModel(state.model,scope,'detail');
      for(const property of ['groups','tabs','tables'])subset(state.model[property],detailModel[property],'Observed detail '+property);
      assert.deepEqual(state.current,baseline.records.find(item=>item.id===record.id),'Same original record in detail');await noWriteControls(detail);
      for(const field of header){
        const value=detail.locator('[id='+quote('field-'+field.key)+']');
        assert.equal(await value.count(),1,'One visible value: '+field.key);assert(await value.isVisible(),'Visible value: '+field.key);
        if(field.control||field.options||field.formula||field.protectedDisplay)nc('READONLY_RICH_VALUE_NOT_IMPLEMENTED',{field:field.key});
        const raw=state.current[field.key],wanted=empty(raw)?'--':field.type==='checkbox'?(raw?'是':'否'):['number','money'].includes(field.type)?readonlyNumericText(raw,field):String(raw);
        assert.equal((await value.innerText()).trim(),wanted,'Original field display: '+field.key);
      }
      const rows=scope.tab?state.current.details?.[scope.tab.source]:[];
      if(scope.tableKey){
        const table=detail.locator('[id='+quote(scope.tableKey)+']');assert(await table.isVisible());assert.equal(await table.getAttribute('data-editable'),'false');
        assert.deepEqual(await table.locator('tbody tr[data-row]:visible').evaluateAll(items=>items.map(row=>row.dataset.row)),(rows||[]).map(row=>row.id),'All original detail rows');
        for(const row of rows||[]){
          const cells=table.locator('tbody tr[data-row='+quote(row.id)+'] > td:not([data-select]):not([data-sequence]):not([data-operation]):not([data-settings-gutter]):not([data-spacer])');
          assert.equal(await cells.count(),columns.length,'Exact original detail columns');
          for(let i=0;i<columns.length;i++){
            const field=columns[i],raw=row[field.key];if(field.control||field.options||field.formula)nc('READONLY_RICH_DETAIL_NOT_IMPLEMENTED',{field:field.key});
            const wanted=empty(raw)?'--':['number','money'].includes(field.type)?readonlyNumericText(raw,field):String(raw);
            assert.equal((await cells.nth(i).innerText()).trim(),wanted,'Original detail value: '+field.key);
          }
        }
      }
      observations.push({recordId:record.id,headerValues:header.length,detailRows:rows?.length||0,current:state.current});
      const back=detail.locator('[data-action="record-back"]:visible');assert.equal(await back.count(),1);await back.click();
      list=await frame(scope.list.key);await expectIds(list,expected.map(record=>record.id));
    }
    return {branch:'declared-records',records:expected.length,observations,browseAndReturn:true};
  }
  async function run(id,fn,{always=false}={}){
    if(!always&&id!=='readonly.boot'&&!bootReady){checks.push({id,status:'NOT_COVERED',at:now(),code:'READONLY_BOOT_NOT_READY'});return;}
    try{const details=await fn();checks.push({id,status:'PASS',at:now(),details:details||{}});}
    catch(error){checks.push({id,status:error instanceof Uncovered?'NOT_COVERED':'FAIL',at:now(),code:error.code,error:{message:error.message,stack:error.stack},details:error.details});}
  }
  try{
    const engine=engineStatus(),launched=await launchBrowser(engine);browser=launched.browser;
    report.environment={driver:'playwright-core',version:engine.version,channel:launched.channel,kernelVersion:launched.kernelVersion,viewport:{width:1440,height:960},offline:true};
    context=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1440,height:960}});
    await context.exposeBinding('__bipReadonlyStorageWrite',(source,call)=>{
      storageWrites.push({method:call.method,key:call.key,layer:call.layer,frameUrl:source.frame.url()});
    });
    await context.addInitScript(()=>{
      const pending=new Set(),watched=new WeakSet();let failure=null,nativeLocalStorage;
      try{nativeLocalStorage=localStorage;}catch{}
      const note=(method,args,layer)=>{
        const call=Promise.resolve(globalThis.__bipReadonlyStorageWrite({method,key:method==='clear'?null:String(args[0]),layer}));
        pending.add(call);call.then(()=>pending.delete(call),error=>{failure=String(error);pending.delete(call);});
      };
      Object.defineProperty(globalThis,'__bipReadonlyStorageAudit',{value:{
        async flush(){await Promise.all([...pending]);if(failure)throw Error(failure);},
        observe(store){
          if(store instanceof Storage||watched.has(store))return;
          watched.add(store);
          // Exported documents use a scoped adapter, including a no-op clear().
          for(const method of ['setItem','removeItem','clear']){
            const original=store[method];
            store[method]=function(...args){note(method,args,'adapter');return Reflect.apply(original,this,args);};
          }
        }
      }});
      for(const method of ['setItem','removeItem','clear']){
        const original=Storage.prototype[method];
        Storage.prototype[method]=function(...args){
          if(this===nativeLocalStorage)note(method,args,'native');
          return Reflect.apply(original,this,args);
        };
      }
    });
    context.on('request',request=>requests.push(request.url()));context.on('requestfailed',request=>failures.push(request.url()));
    const open=async()=>{page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});page.on('websocket',socket=>sockets.push(socket.url()));await page.goto(url,{waitUntil:'load'});
      // file: origins differ between Node and Chromium; use the actual owner
      // document's URL semantics, exactly as the scoped runtime adapter does.
      storagePrefix=await page.evaluate(manifestSha=>{
        const address=new URL(location.href);
        return 'prototype-static:'+manifestSha+':'+encodeURIComponent(address.origin+address.pathname)+':';
      },bindings.deliveryManifest.sha256);
    };
    await run('readonly.boot',async()=>{
      await open();const host=await frame(scope.hostKey);assert.equal(await host.evaluate(()=>document.body.dataset.activePage),scope.list.key,'Actual default list entry');
      list=await frame(scope.list.key);baseline=await observed(list);assert.equal(baseline.dataset,scope.entityKey);assert.equal(baseline.editing,false);
      assertInitialProjection(baseline.records,expected,{},'Explicit original records after standard numeric projection');
      if(!expected.length)await verifyEmptyDocumentListBoot(list,{pageKey:scope.list.key,entityKey:scope.entityKey,declaredRecords:scope.entity.records});
      await expectIds(list,expected.map(record=>record.id));await write('initial',baseline);bootReady=true;return {entry:scope.list.key,records:expected.length};
    });
    await run('readonly.source-map',async()=>{
      const sourceProof={requirement:bindings.requirement,models:manifest.pageMap.pages.map(mapping=>({page:mapping.pageKey,binding:bindings.sourceFiles[mapping.file]})),stage:'original-plan'};
      try{
        const input=await loadParsedRequirementInput({requirementFile:bindings.requirement.path,source:requirement,required:requiresParsedRequirementInput(plan,requirement)});
        const sourceContext={source:requirement,parsedInput:input?.parsedInput};
        assertReadonlyDetailMinimumSources(plan.pages,sourceContext);
        sourceProof.stage='actual-bound-model';
        assertReadonlyDetailMinimumSources([{key:detailModel.key,title:detailModel.title,kind:detailModel.kind,template:detailModel.templateKey,
          config:{tabs:detailModel.tabs,tables:detailModel.tables}}],sourceContext);
        await write('source-constraints',{...sourceProof,status:'PASS',freshParsedInput:!!input});
      }catch(cause){
        await write('source-constraints',{...sourceProof,status:'FAIL',message:cause.message});
        throw Object.assign(new Error(cause.message,{cause}),{code:'READONLY_SOURCE_CONSTRAINT'});
      }
      assertReadonlyDocumentModel(listModel,scope,'list');assertReadonlyDocumentModel(detailModel,scope,'detail');assertReadonlyDocumentModel(baseline.model,scope,'list');
      for(const property of ['tables','queryFields'])subset(baseline.model[property],listModel[property],'Observed list '+property);
      const plannedHeader=(scope.entity.fields||[]).filter(field=>!scope.detail.fieldKeys||scope.detail.fieldKeys.includes(field.key)),plannedColumns=scope.table?.columns||[];
      for(const [actual,planned,label] of [[header,plannedHeader,'header'],[columns,plannedColumns,'detail']]){
        assert.deepEqual(actual.map(field=>({key:field.key,label:field.label})),planned.map(field=>({key:field.key,label:field.label})),label+' fields and order');
        for(let i=0;i<planned.length;i++){
          assert.deepEqual(actual[i].source,planned[i].source,'Field source preserved');
          for(const prop of fieldProps)if(own(planned[i],prop))subset(actual[i][prop],planned[i][prop],'Field contract '+planned[i].key+'.'+prop);
          if(planned[i].source?.kind==='text')assertOriginalFieldDeclaration(requirement,planned[i],label);
          if(planned[i].sourceQuote)assert(requirement.includes(planned[i].sourceQuote),'Original field quote');
        }
      }
      for(const boot of Object.values(boots))assertInitialProjection(boot.mock?.datasets?.[scope.entityKey]?.records,expected,{},'Sealed initial records');
      const queries=scope.list.query||scope.list.config?.queryFields||[];subset(listModel.queryFields,queries,'Standard list queries');
      await write('source-map',{readonlyQuote:scope.detail.detailEditPolicy.sourceQuote,header,columns,queries,originalPlanRecords:scope.entity.records,standardProjectedRecords:expected});
      return {originalSourceBound:true,directScopedReadonly:true,readonlyMinimumSourceValidated:true,standardCarrierReplayed:true,originalRecordsMatched:true,rawBusinessCompletenessCertified:false};
    });
    await run('readonly.controls',async()=>{assertReadonlyDocumentModel(listModel,scope,'list');assertReadonlyDocumentModel(detailModel,scope,'detail');await noWriteControls(list);contractReady=true;return {writeActions:[],writeRoutes:[],listUiInspected:true,detailUiInspectedWhenRecordExists:expected.length>0};});
    await run('readonly.list-query',async()=>{
      const queries=listModel.queryFields||[],cases=[];
      if(!queries.length)nc('READONLY_NO_QUERY_DECLARATION');
      for(const field of queries){
        if(field.control||field.options||!['text','dateRange'].includes(field.type||'text'))nc('READONLY_QUERY_KIND_NOT_IMPLEMENTED',{field:field.key});
        const fill=async values=>{for(const [name,value] of Object.entries(values)){const input=list.locator('[data-ui="searchform"] input[name='+quote(name)+']:visible');assert.equal(await input.count(),1);await input.fill(value);}await list.locator('[data-action="source-query"]:visible').click();};
        const isDate=field.type==='dateRange',raw=expected.find(record=>!empty(record[field.key]))?.[field.key];
        const values=isDate?[raw||'2000-01-01',raw==='2099-12-31'?'2098-12-31':'2099-12-31']:[raw==null?'readonly-empty-query':String(raw),'readonly-unmatched-'+runId];
        for(const value of values){
          const inputs=isDate?{[field.key+':from']:String(value),[field.key+':to']:String(value)}:{[field.key]:String(value)};
          await fill(inputs);
          const ids=expected.filter(record=>isDate?record[field.key]===value:String(record[field.key]??'').toLowerCase().includes(String(value).toLowerCase())).map(record=>record.id);
          await expectIds(list,ids);if(!ids.length)await emptyList(list);
          const applied=await list.evaluate(()=>{const table=DeliveryUI.tables.get('main-table');return {query:table.query,advanced:table.advanced};});
          assert((applied.advanced||[]).some(condition=>condition.field===field.key&&condition.value===String(value))||applied.query[field.key]===String(value)||applied.query[field.key+':from']===String(value),'Query was actually applied');
          cases.push({field:field.key,inputs,visibleIds:ids,applied});
          await fill(Object.fromEntries(Object.keys(inputs).map(key=>[key,''])));await expectIds(list,expected.map(record=>record.id));
        }
      }
      await write('query',cases);return {queries:queries.length,cases:cases.length,matchingRecordWitness:expected.length>0,businessRecordsUnchanged:true,businessStorageWriteCalls:0};
    });
    await run('readonly.content',async()=>{const result=await content();await write('content',result);const file=path.join(screenshots,'readonly-content.png');await page.screenshot({path:file,fullPage:true});artifacts.push({kind:'screenshot',path:file});return result;});
    await run('readonly.close-reopen',async()=>{
      await page.close();assert(page.isClosed());await open();list=await service();await unchanged(list);
      const result=await content();await write('reopened',result);return {closedActualPage:true,reopenedSameFile:true,businessStorageUnchanged:true,businessStorageWriteCalls:0,...result};
    });
    for(const id of writeChecks)checks.push({id,status:contractReady?'NOT_APPLICABLE':'NOT_COVERED',at:now(),code:contractReady?'EXPLICIT_READONLY_NO_WRITE_CONTRACT':'READONLY_CONTRACT_NOT_PROVEN',details:{scope:'Write operation only; actual reads, query, navigation and close/reopen have separate checks.'}});
    await run('offline.integrity',async()=>{
      assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);assert.deepEqual(sockets,[]);
      assert.deepEqual(requests.filter(request=>/^https?:|^wss?:/i.test(request)),[]);assert(requests.filter(request=>request.startsWith('file:')).every(request=>request===url));
      assert.deepEqual(await fs.readdir(single),['prototype.html']);assert.equal(sha(await fs.readFile(target)),bindings.html.sha256);assert.equal(sha(await fs.readFile(htmlFile)),bindings.html.sha256);
      try{if(bootReady)await noStorageWrites();}
      finally{await write('storage-writes',{key:baseline?.businessStorageKey??null,physicalKey:baseline?storagePrefix+baseline.businessStorageKey:null,calls:storageWrites.filter(businessStorageCall)});}
      return {singleFile:true,networkRequests:0,browserErrors:0,sourceHtmlUnchanged:true,businessStorageWriteCalls:0};
    },{always:true});
  }finally{try{await context?.close();}catch(error){cleanupErrors.push(error.message);}try{if(browser){await browser.close();browserClosed=true;}}catch(error){cleanupErrors.push(error.message);}}
  assert.deepEqual(checks.map(check=>check.id),STATIC_READONLY_DOCUMENT_CHECKS);
  return {...report,status:checks.some(check=>check.status==='FAIL')||cleanupErrors.length?'FAIL':checks.some(check=>check.status==='NOT_COVERED')?'NOT_COVERED':'PASS',
    finishedAt:now(),elapsedMs:Date.now()-start,cleanupErrors,browserClosed,requestCount:requests.length};
}
