import {result,STATUS} from './judgements.mjs';
import {watchPage} from './assertions.mjs';
import {prepareTreeRequiredProbe} from './tree-node-action-sequences.mjs';
import {temporalWitness,fillTemporal} from './sequences.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
// Install before navigation in a fresh context with serviceWorkers blocked.
export async function installRequiredProbeNetworkPolicy(context,url){
  const stats={blockedRequests:0,blockedSockets:0,unsupportedRequests:0};
  const base=new URL(url);if(base.protocol!=='file:')throw Error('必填验收仅支持本地文件交付；HTTP 入口不能证明无重定向或写接口');
  const root=fs.realpathSync(fileURLToPath(new URL('.',base)));
  await context.route('**/*',async route=>{
    try{
      const method=route.request().method();if(!['GET','HEAD'].includes(method)){stats.blockedRequests++;return route.abort('blockedbyclient');}
      const request=new URL(route.request().url());if(request.protocol==='data:'||request.protocol==='blob:')return route.continue();
      if(request.protocol==='file:'){
        const candidate=fs.realpathSync(fileURLToPath(request));
        if(candidate===root||candidate.startsWith(root+path.sep))return route.continue();
      }
    }catch{}
    stats.blockedRequests++;return route.abort('blockedbyclient');
  });
  if(typeof context.routeWebSocket!=='function')throw Error('无法阻断 WebSocket，不能安全验收');await context.routeWebSocket('**/*',socket=>{stats.blockedSockets++;socket.close({code:1008,reason:'offline verification'});});
  return stats;
}
// Observe transient storage mutations as well as before/after snapshots. CDP
// emits only counters here: user keys and values never enter the evidence.
async function observePersistentWrites(context,page){
  let session=null,events=0,complete=false;
  try{
    session=await context.newCDPSession(page);
    for(const name of ['DOMStorage.domStorageItemAdded','DOMStorage.domStorageItemUpdated','DOMStorage.domStorageItemRemoved','DOMStorage.domStorageItemsCleared','Storage.indexedDBListUpdated','Storage.indexedDBContentUpdated','Storage.cacheStorageListUpdated','Storage.cacheStorageContentUpdated'])session.on(name,data=>{const origin=data?.storageId?.securityOrigin||data?.origin;if(origin==='file://')events++;});
    await session.send('DOMStorage.enable');
    await session.send('Storage.trackIndexedDBForOrigin',{origin:'file://'});
    await session.send('Storage.trackCacheStorageForOrigin',{origin:'file://'});
    // Discard notifications queued during tracker setup, before we touch the field.
    await session.send('Runtime.evaluate',{expression:'0'});await new Promise(resolve=>setTimeout(resolve,50));await session.send('Runtime.evaluate',{expression:'0'});events=0;
    complete=true;
  }catch{if(session)await session.detach().catch(()=>{});session=null;}
  return {get complete(){return complete},get events(){return events},async flush(){if(!session)return;try{await session.send('Runtime.evaluate',{expression:'0'});await new Promise(resolve=>setTimeout(resolve,50));await session.send('Runtime.evaluate',{expression:'0'});}catch{complete=false;}},async close(){if(session)await session.detach().catch(()=>{});}};
}
// Exercise only explicit structured mappings. Passing this sequence is a bounded
// browser observation, not proof of source authenticity or semantic completeness.
async function otherStores(page){return page.evaluate(async()=>{try{const snapshot=store=>JSON.stringify(Object.keys(store).sort().map(key=>[key,store.getItem(key)]));const databases=typeof indexedDB?.databases==='function'?await indexedDB.databases():null;const cacheNames=typeof caches==='undefined'?[]:await caches.keys();return {readable:true,local:snapshot(localStorage),session:snapshot(sessionStorage),databases:databases===null?null:databases.map(item=>item.name).sort(),caches:cacheNames.sort()};}catch{return {readable:false};}}).catch(()=>({readable:false}));}
async function requiredRuleAttempt({page,pageSpec,target,url,treeDialogKey=null}){
  const out=[];
  for(const field of pageSpec.requiredFields||[]){
    const here={...target,sequence:'required-field',action:field,...(treeDialogKey?{dialogKey:treeDialogKey}:{})};let original=null,storageKey=null,navigated=false,context=null,probe=null,storageWatch=null;const sink={consoleErrors:[],externalRequests:[],failedRequests:[],foreignRequests:[]};
    const onNavigation=frame=>{if(frame===probe?.mainFrame())navigated=true;};
    try{
      const browser=page.context().browser();if(!browser)throw Error('无法创建独立浏览器上下文');context=await browser.newContext({viewport:page.viewportSize()||{width:1280,height:800},serviceWorkers:'block'});
      const network=await installRequiredProbeNetworkPolicy(context,url);
      await context.addInitScript(()=>{let blocked=0,unavailable=false;for(const key of ['RTCPeerConnection','webkitRTCPeerConnection','WebTransport','WebSocketStream','Worker','SharedWorker'])if(key in window){try{Object.defineProperty(window,key,{configurable:true,value:class{constructor(){blocked++;throw new Error('offline verification blocked realtime network');}}});}catch{unavailable=true;}}window.__requiredProbeRealtime=()=>({blocked,unavailable});});
      await context.addInitScript(()=>{const pending=new Set(),originalSet=window.setTimeout,originalClear=window.clearTimeout,originalInterval=window.setInterval,originalClearInterval=window.clearInterval;let untracked=false;window.setTimeout=function(fn,delay,...args){if(typeof fn!=='function'){untracked=true;return originalSet.call(window,fn,delay,...args);}let id;id=originalSet.call(window,(...items)=>{pending.delete(id);fn(...items);},delay,...args);pending.add(id);return id;};window.clearTimeout=function(id){pending.delete(id);return originalClear.call(window,id);};window.setInterval=function(fn,delay,...args){if(typeof fn!=='function')untracked=true;const id=originalInterval.call(window,fn,delay,...args);pending.add(id);return id;};window.clearInterval=function(id){pending.delete(id);return originalClearInterval.call(window,id);};window.__requiredProbeTimers=()=>({pending:[...pending],untracked});});
      probe=await context.newPage();watchPage(context,probe,sink);const requests=new Set();probe.on('request',request=>requests.add(request));probe.on('requestfinished',request=>requests.delete(request));probe.on('requestfailed',request=>requests.delete(request));
      await probe.goto(url,{waitUntil:'load',timeout:12000});await probe.waitForFunction(()=>document.body.dataset.ready==='true',null,{timeout:12000});
      const treeProbe=treeDialogKey?await prepareTreeRequiredProbe({page:probe,pageSpec,field,dialogKey:treeDialogKey,temporalWitness,fillTemporal}):null;
      const state=await probe.evaluate(({key,treeDialogKey})=>{try{const ui=window.DeliveryUI,f=treeDialogKey?ui?.model?.businessDialogs?.find(dialog=>dialog.key===treeDialogKey&&dialog.trigger.scope==='tree')?.fields.find(item=>item.key===key):(ui?.model?.groups||[]).flatMap(g=>g.fields||[]).find(item=>item.key===key),storageKey=ui?.namespace&&ui?.model?.dataset?`${ui.namespace}:records:${ui.model.dataset}`:null;return {declared:!!f?.required,readOnly:!!f?.readonly,disabled:!!f?.disabled,storageKey,value:storageKey?localStorage.getItem(storageKey):null,records:JSON.stringify(ui?.records),id:ui?.current?.id??null};}catch{return null;}},{key:field,treeDialogKey});
      if(!state?.storageKey||!state.records){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'无法读取当前记录或存储'},'REQUIRED_FIELD_STATE_UNAVAILABLE'));continue;}
      storageKey=state.storageKey;original=state.value;
      if(state.readOnly||state.disabled){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'映射字段不是可写控件'},'REQUIRED_FIELD_UNREACHABLE'));continue;}
      const beforeStores=await otherStores(probe);if(!beforeStores.readable||beforeStores.databases===null||beforeStores.databases.length||beforeStores.caches.length){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'其他持久存储不可完整核对'},'REQUIRED_OTHER_STORES_UNVERIFIABLE'));continue;}
      storageWatch=await observePersistentWrites(context,probe);if(!storageWatch.complete){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'无法观察瞬时存储写入'},'REQUIRED_STORAGE_MONITOR_UNAVAILABLE'));continue;}
      const control=probe.locator(treeProbe?.control||`[id=${JSON.stringify('field-'+field)}]`).first();if(!await control.count()||!await control.isVisible()||!await control.isEnabled()){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'未找到可操作的字段控件'},'REQUIRED_FIELD_UNREACHABLE'));continue;}
      const tag=await control.evaluate(node=>node.tagName.toLowerCase());
      if(tag==='button'&&await control.getAttribute('role')==='combobox'){
        await control.click();const list=await control.getAttribute('aria-controls');const options=await control.evaluate(node=>JSON.parse(node.closest('[data-ui="select"]').dataset.options||'[]'));const empty=options.findIndex(option=>String(typeof option==='object'?option.value??'':option)==='');
        if(!list||empty<0){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'下拉没有可由用户选择的空值'},'REQUIRED_EMPTY_OPTION_UNAVAILABLE'));continue;}
        await probe.locator(`[id=${JSON.stringify(list)}] [role="option"][data-index="${empty}"]`).click();
      }else if(tag==='input'||tag==='textarea')await control.fill('');
      else{out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'此类型尚未实现安全的真实空值操作'},'REQUIRED_FIELD_UNSUPPORTED'));continue;}
      const preexisting=await probe.evaluate(({field,treeProbe})=>{const e=document.querySelector(treeProbe?.error||`[data-error="${CSS.escape(field)}"]`),input=document.querySelector(treeProbe?.input||`[name="${CSS.escape(field)}"]`);return !!e&&!!e.textContent.trim()&&e.getClientRects().length>0||input?.getAttribute('aria-invalid')==='true'||!!window.DeliveryUI?.businessBusy;},{field,treeProbe});
      if(preexisting){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'保存前已有字段错误或异步工作尚未结束，无法归因'},'REQUIRED_FIELD_PREEXISTING_STATE'));continue;}
      const priorRequests=new Set(requests),priorTimers=await probe.evaluate(()=>window.__requiredProbeTimers?.()||null);if(!priorTimers||priorTimers.untracked){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'异步计时器不可完整观察'},'REQUIRED_ASYNC_UNVERIFIABLE'));continue;}
      const before=probe.url(),save=probe.locator(treeProbe?.save||'[data-action="record-save"]').first();if(!await save.isVisible()){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:'保存按钮不可操作'},'REQUIRED_SAVE_UNAVAILABLE'));continue;}
      probe.on('framenavigated',onNavigation);await save.click();
      await probe.waitForFunction(({field,before,storageKey,original,treeProbe})=>location.href!==before||localStorage.getItem(storageKey)!==original||Boolean(document.querySelector(treeProbe?.error||`[data-error="${CSS.escape(field)}"]`)?.textContent.trim()),{field,before,storageKey,original,treeProbe},{timeout:5000}).catch(()=>{});
      // Sample throughout the bounded window, not only at its end. A
      // navigation destroys the context and is reported as unverifiable/failed.
      const observed=await probe.evaluate(async ({field,before,storageKey,original,records,id,treeProbe})=>{
        const samples=[],start=Date.now();
        while(Date.now()-start<1500){
          try{const ui=window.DeliveryUI,input=document.querySelector(treeProbe?.input||`[name="${CSS.escape(field)}"]`),error=document.querySelector(treeProbe?.error||`[data-error="${CSS.escape(field)}"]`);samples.push({at:Date.now(),sameUrl:location.href===before,sameStorage:localStorage.getItem(storageKey)===original,sameRecords:JSON.stringify(ui?.records)===records,sameRecord:(ui?.current?.id??null)===id,busy:!!ui?.businessBusy,invalid:input?.getAttribute('aria-invalid')==='true',visibleError:!!error&&!!error.textContent.trim()&&error.getClientRects().length>0});}catch{return {readable:false};}
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        const elapsed=Date.now()-start,gaps=samples.map((sample,index)=>index?sample.at-samples[index-1].at:sample.at-start);gaps.push(Date.now()-(samples.at(-1)?.at||start));const maxGap=Math.max(...gaps);return {readable:samples.length>=3&&elapsed>=1400&&maxGap<=500,samples:samples.length,observedForMs:elapsed,maxSampleGapMs:maxGap,sameUrl:samples.every(x=>x.sameUrl),sameStorage:samples.every(x=>x.sameStorage),sameRecords:samples.every(x=>x.sameRecords),sameRecord:samples.every(x=>x.sameRecord),busy:samples.some(x=>x.busy),invalid:samples.every(x=>x.invalid),visibleError:samples.every(x=>x.visibleError)};
      },{field,before,storageKey,original,records:state.records,id:state.id,treeProbe}).catch(()=>({readable:false}));
      await storageWatch.flush();observed.storageMonitorComplete=storageWatch.complete;observed.storageMutationEvents=storageWatch.events;
      // Sample fields describe only sampled instants. Re-read the business key
      // and current record after the window as a separate final observation.
      const finalState=await probe.evaluate(({storageKey,original,records,id})=>{try{const ui=window.DeliveryUI;if(!ui||!Array.isArray(ui.records)||!ui.current)return {readable:false};return {readable:true,sameStorage:localStorage.getItem(storageKey)===original,sameRecords:JSON.stringify(ui.records)===records,sameRecord:(ui.current.id??null)===id};}catch{return {readable:false};}},{storageKey,original,records:state.records,id:state.id}).catch(()=>({readable:false}));
      observed.sampleScope='OBSERVED_SAMPLES_ONLY';observed.finalSnapshotReadable=finalState.readable;observed.finalSameStorage=finalState.readable?finalState.sameStorage:null;observed.finalSameRecords=finalState.readable?finalState.sameRecords:null;observed.finalSameRecord=finalState.readable?finalState.sameRecord:null;
      const afterStores=await otherStores(probe);observed.sameAllLocalStorage=afterStores.readable?beforeStores.local===afterStores.local:null;observed.sameSessionStorage=afterStores.readable?beforeStores.session===afterStores.session:null;observed.otherStoresVerifiable=afterStores.readable&&afterStores.databases!==null&&!afterStores.databases.length&&!afterStores.caches.length;observed.otherStoresMutated=!!(afterStores.readable&&((afterStores.databases!==null&&JSON.stringify(beforeStores.databases)!==JSON.stringify(afterStores.databases))||JSON.stringify(beforeStores.caches)!==JSON.stringify(afterStores.caches)));
      const afterTimers=await probe.evaluate(()=>window.__requiredProbeTimers?.()||null).catch(()=>null);observed.navigated=navigated;observed.externalRequests=sink.externalRequests.length;observed.blockedRequests=network.blockedRequests;observed.blockedSockets=network.blockedSockets;observed.unsupportedRequests=network.unsupportedRequests;observed.declared=state.declared;observed.pendingNewTimers=afterTimers?afterTimers.pending.filter(id=>!priorTimers.pending.includes(id)).length:null;observed.untrackedTimers=afterTimers?.untracked??true;const realtime=await probe.evaluate(()=>window.__requiredProbeRealtime?.()||null).catch(()=>null);observed.blockedRealtime=realtime?.blocked??0;observed.realtimeUnverifiable=!realtime||realtime.unavailable;observed.pendingNewRequests=[...requests].filter(request=>!priorRequests.has(request)).length;
      const mutated=observed.navigated||observed.externalRequests>0||observed.blockedRequests>0||observed.blockedSockets>0||observed.blockedRealtime>0||observed.storageMutationEvents>0||['sameUrl','sameStorage','sameRecords','sameRecord','finalSameStorage','finalSameRecords','finalSameRecord','sameAllLocalStorage','sameSessionStorage'].some(key=>observed[key]===false)||observed.otherStoresMutated;
      const pass=state.declared&&observed.storageMonitorComplete&&observed.finalSnapshotReadable&&observed.readable&&!mutated&&!observed.busy&&observed.invalid&&observed.visibleError&&observed.pendingNewTimers===0&&observed.pendingNewRequests===0&&observed.unsupportedRequests===0&&!observed.untrackedTimers&&!observed.realtimeUnverifiable&&observed.sameAllLocalStorage&&observed.sameSessionStorage&&observed.otherStoresVerifiable;
      out.push(result('sequence-required-field',here,pass?STATUS.PASS:mutated||!state.declared?STATUS.FAIL:STATUS.NOT_COVERED,{field,...observed,note:'sameStorage/sameRecords/sameRecord 仅涵盖观察窗口中采样到的时刻；finalSame* 是窗口后快照。事件、任一采样或最终快照变化均不通过；不能证明窗口后写入、其他存储、业务语义或源身份'},pass?undefined:mutated?'REQUIRED_EMPTY_SAVE_NOT_BLOCKED':!state.declared?'REQUIRED_FIELD_NOT_CONFIGURED':'REQUIRED_FIELD_RESULT_UNVERIFIABLE'));
    }catch(error){out.push(result('sequence-required-field',here,STATUS.NOT_COVERED,{field,reason:String(error.message||error).split('\n')[0]},'REQUIRED_FIELD_TEST_ERROR'));}
    finally{probe?.off('framenavigated',onNavigation);await storageWatch?.close();await context?.close().catch(()=>{});}
  }
  return out;
}

// A throttled event loop makes one observation window inconclusive. Retry only
// that exact gap condition in a wholly new context; retain every attempt and
// never retry an observed side effect or another unverified condition.
function retryableGap(row){
  const e=row?.evidence;
  return row?.status===STATUS.NOT_COVERED&&row.code==='REQUIRED_FIELD_RESULT_UNVERIFIABLE'&&
    e?.readable===false&&e.samples>=3&&e.observedForMs>=1400&&e.maxSampleGapMs>500&&
    ['sameUrl','sameStorage','sameRecords','sameRecord','finalSnapshotReadable','finalSameStorage','finalSameRecords','finalSameRecord','sameAllLocalStorage','sameSessionStorage','otherStoresVerifiable','storageMonitorComplete','declared','invalid','visibleError'].every(key=>e[key]===true)&&
    ['navigated','busy','untrackedTimers','realtimeUnverifiable','otherStoresMutated'].every(key=>e[key]===false)&&
    ['externalRequests','blockedRequests','blockedSockets','unsupportedRequests','pendingNewTimers','pendingNewRequests','blockedRealtime','storageMutationEvents'].every(key=>e[key]===0);
}
export async function requiredRuleSequences(args){
  const rows=[];
  for(const field of args.pageSpec.requiredFields||[]){
    const dialogKeys=args.pageSpec.treeMaintenance?(args.pageSpec.businessDialogs||[]).filter(dialog=>dialog.trigger.scope==='tree').map(dialog=>dialog.key):[null];
    if(!dialogKeys.length){rows.push(result('sequence-required-field',{...args.target,sequence:'required-field',action:field},STATUS.NOT_COVERED,{field,reason:'维护树没有可验证的已声明业务弹窗'},'REQUIRED_TREE_DIALOG_MISSING'));continue;}
    for(const treeDialogKey of dialogKeys){
    const attempts=[];
    for(let index=0;index<2;index++){
      const [row]=await requiredRuleAttempt({...args,treeDialogKey,pageSpec:{...args.pageSpec,requiredFields:[field]}});
      attempts.push(row);if(index===1||!retryableGap(row))break;
    }
    const final=attempts.at(-1);
    rows.push({...final,evidence:{...final.evidence,...(treeDialogKey?{dialogKey:treeDialogKey}:{}),attempts:attempts.map(({status,code,evidence})=>({status,...(code?{code}:{}),evidence}))}});
    }
  }
  return rows;
}
