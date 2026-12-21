import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolveContract} from './contract.mjs';import {engineStatus,launchBrowser} from './engine.mjs';import {requiredRuleSequences} from './required-rule-sequence.mjs';
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const fail=code=>{throw Object.assign(new Error(code),{code});};
const id=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const inside=(root,file)=>file===root||file.startsWith(root+path.sep);
function regular(file){const x=fs.lstatSync(file);if(!x.isFile()||x.isSymbolicLink())fail('INPUT_NOT_REGULAR');return fs.readFileSync(file);}
function inventory(root,manifest){
 if(!Array.isArray(manifest.files)||!manifest.hashes||typeof manifest.hashes!=='object'||Array.isArray(manifest.hashes))fail('MANIFEST_INVALID');
 const names=manifest.files;if(new Set(names).size!==names.length||Object.keys(manifest.hashes).length!==names.length)fail('MANIFEST_FILE_SET_INVALID');
 const expected=new Map();for(const name of names){if(typeof name!=='string'||!name||name==='delivery-manifest.json'||name.startsWith('/')||name.includes('\\')||name.split('/').some(s=>!s||s==='.'||s==='..')||!/^[a-f0-9]{64}$/.test(manifest.hashes[name]||''))fail('MANIFEST_ENTRY_INVALID');expected.set(name,manifest.hashes[name]);}
 const actual=[];function visit(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,entry.name);if(entry.isSymbolicLink())fail('DELIVERY_SYMLINK');if(entry.isDirectory())visit(f);else if(entry.isFile())actual.push(path.relative(root,f).split(path.sep).join('/'));else fail('DELIVERY_NONREGULAR');}}visit(root);
 const files=actual.filter(x=>x!=='delivery-manifest.json').sort();if(JSON.stringify(files)!==JSON.stringify([...expected.keys()].sort()))fail('DELIVERY_FILE_SET_MISMATCH');
 const entries=[];for(const name of files){const digest=sha(regular(path.join(root,...name.split('/'))));if(digest!==expected.get(name))fail('DELIVERY_FILE_HASH_MISMATCH');entries.push({path:name,sha256:digest});}
 return {files:entries,filesSha256:sha(JSON.stringify(entries))};
}
function mappings(receipt,manifest,plan){
 const rows=receipt.materialization?.requiredRuleAudit?.declaredMappings;if(!Array.isArray(rows)||!rows.length)fail('NO_DECLARED_REQUIRED_FIELDS');const list=[];
 for(const item of rows){if(!id(item?.page)||!id(item?.field))fail('REQUIRED_MAPPING_INVALID');list.push({page:item.page,field:item.field,...(item.sourceQuoteSha256?{sourceQuoteSha256:item.sourceQuoteSha256}:{})});}
 const keys=list.map(x=>x.page+'\0'+x.field);if(new Set(keys).size!==keys.length)fail('REQUIRED_MAPPING_DUPLICATE');
 const specs=manifest.pageSpecs;if(!Array.isArray(specs)||new Set(specs.map(x=>x.key)).size!==specs.length)fail('PAGE_SPEC_INVALID');const observed=[];for(const item of specs){if(!id(item?.key))fail('PAGE_SPEC_INVALID');if(item.requiredFields===undefined)continue;if(!Array.isArray(item.requiredFields)||new Set(item.requiredFields).size!==item.requiredFields.length||item.requiredFields.some(x=>!id(x)))fail('REQUIRED_FIELDS_INVALID');for(const field of item.requiredFields)observed.push(item.key+'\0'+field);}
 if(JSON.stringify([...keys].sort())!==JSON.stringify(observed.sort()))fail('REQUIRED_MAPPING_MISMATCH');
 if(Array.isArray(plan.requiredRuleProbes)){
  const probes=plan.requiredRuleProbes.map(x=>({page:x?.page,field:x?.field,sourceQuoteSha256:typeof x?.sourceQuote==='string'?sha(x.sourceQuote):null}));
  if(probes.length!==list.length||list.some(item=>!probes.some(probe=>probe.page===item.page&&probe.field===item.field&&probe.sourceQuoteSha256===item.sourceQuoteSha256)))fail('PLAN_MAPPING_MISMATCH');
 }else fail('UNSUPPORTED_NON_PROBE_PLAN');
 return list;
}
export function snapshotRequiredInputs({delivery,receiptFile}){
 const root=fs.realpathSync(delivery),receiptPath=fs.realpathSync(receiptFile),runDir=path.dirname(receiptPath),manifestPath=path.join(root,'delivery-manifest.json');
 if(fs.lstatSync(delivery).isSymbolicLink()||fs.lstatSync(receiptFile).isSymbolicLink())fail('INPUT_SYMLINK');
 const receiptBytes=regular(receiptPath),receipt=JSON.parse(receiptBytes);if(receipt.schemaVersion!=='prototype-builder.produce-receipt/v1'||receipt.status!=='INCOMPLETE'||!/^run-[0-9TZ-]+-[0-9a-f]{6}$/.test(receipt.runId||''))fail('RECEIPT_NOT_ELIGIBLE');
 if(path.basename(runDir)!==receipt.runId||!receipt.work||fs.realpathSync(receipt.work)!==runDir||!receipt.receiptFile||fs.realpathSync(receipt.receiptFile)!==receiptPath)fail('RECEIPT_RUN_IDENTITY_MISMATCH');
 const audit=receipt.materialization?.requiredRuleAudit;if(!Array.isArray(receipt.warnings)||!receipt.warnings.some(x=>x.code==='REQUIRED_FIELD_BROWSER_NOT_VERIFIED')||!['NOT_VERIFIABLE','STRUCTURED_SOURCE_UNVERIFIED'].includes(audit?.status)||!Array.isArray(audit.problems)||audit.problems.length)fail('RECEIPT_HAS_UNRESOLVED_RULE_CONFLICT');
 if(!receipt.output||fs.realpathSync(receipt.output)!==root)fail('RECEIPT_DELIVERY_MISMATCH');
 const manifestBytes=regular(manifestPath),manifestSha256=sha(manifestBytes);if(manifestSha256!==receipt.manifestSha256)fail('MANIFEST_HASH_MISMATCH');const manifest=JSON.parse(manifestBytes);if(manifest.platform!=='pc')fail('UNSUPPORTED_TERMINAL');
 const planFile=path.join(runDir,'plan.json'),planBytes=regular(planFile),planSha256=sha(planBytes);if(planSha256!==receipt.materialization?.planSha256)fail('PLAN_HASH_MISMATCH');const plan=JSON.parse(planBytes),required=mappings(receipt,manifest,plan),checked=inventory(root,manifest);
 const sourceSha256=receipt.materialization?.requirementSha256;if(!/^[a-f0-9]{64}$/.test(sourceSha256||''))fail('REQUIREMENT_HASH_MISSING');let sourceQuoteVerification='NOT_VERIFIABLE';
 if(receipt.retention?.requirement==='retained'){const source=regular(path.join(runDir,'requirement.md'));if(sha(source)!==sourceSha256)fail('REQUIREMENT_HASH_MISMATCH');const text=source.toString('utf8');if(plan.requiredRuleProbes.some(probe=>!text.includes(probe.sourceQuote)))fail('PROBE_QUOTE_ABSENT');sourceQuoteVerification='VERIFIED_BYTES_ONLY';}
 else if(receipt.retention?.requirement!=='not-retained')fail('REQUIREMENT_RETENTION_UNKNOWN');
 const pageHashes=Object.fromEntries([...new Set(required.map(x=>x.page))].map(page=>{const file=page+'.html',item=checked.files.find(x=>x.path===file);if(!item)fail('REQUIRED_PAGE_MISSING');return [file,item.sha256];}));
 let flowNavigation={status:'NOT_APPLICABLE'};
 if(receipt.diagramStage?.choice==='generate'){
  const expected=receipt.navigationDelivery?.handoffManifestSha256;
  flowNavigation={status:'NOT_VERIFIABLE',expectedHandoffManifestSha256:/^[a-f0-9]{64}$/.test(expected||'')?expected:null,note:'只比较原回执声明的独立导航清单摘要；不核验导航内文件、画布或业务语义'};
  try{const named=receipt.navigationDelivery?.output,allowed=root+'-business-flow';if(!named||!expected||fs.lstatSync(allowed).isSymbolicLink()||fs.realpathSync(named)!==fs.realpathSync(allowed))throw Error('untrusted location');const actual=sha(regular(path.join(allowed,'handoff-manifest.json')));flowNavigation={...flowNavigation,status:actual===expected?'MANIFEST_HASH_MATCH_ONLY':'MANIFEST_HASH_MISMATCH',actualHandoffManifestSha256:actual};}catch{}
 }
 return {root,receiptPath,runDir,receiptSha256:sha(receiptBytes),runId:receipt.runId,manifestSha256,planSha256,sourceSha256,sourceQuoteVerification,flowNavigation,filesSha256:checked.filesSha256,fileHashes:checked.files,fileCount:checked.files.length,pageHashes,required,receiptStatus:receipt.status};
}
const safeEvidenceKeys=['readable','sameUrl','sameStorage','sameAllLocalStorage','sameSessionStorage','sameRecords','sameRecord','sampleScope','finalSnapshotReadable','finalSameStorage','finalSameRecords','finalSameRecord','busy','invalid','visibleError','navigated','declared','samples','observedForMs','maxSampleGapMs','otherStoresVerifiable','otherStoresMutated','storageMonitorComplete','storageMutationEvents','externalRequests','blockedRequests','blockedSockets','blockedRealtime','unsupportedRequests','pendingNewRequests','pendingNewTimers','untrackedTimers','realtimeUnverifiable'];
function safeEvidence(value){const out={};for(const key of safeEvidenceKeys){const v=value?.[key];out[key]=typeof v==='boolean'||typeof v==='number'||key==='sampleScope'&&v==='OBSERVED_SAMPLES_ONLY'?v:null;}return out;}
export function sanitizeRequiredProbeRow(row){const e=row.evidence||{},keys=[...(Object.hasOwn(row,'dialogKey')?[row.dialogKey]:[]),...(Object.hasOwn(e,'dialogKey')?[e.dialogKey]:[])];if(keys.some(key=>!id(key))||new Set(keys).size>1||keys.length&&(!id(row.page)||!id(row.action)))fail('BROWSER_MAPPING_MISMATCH');const attempts=Array.isArray(e.attempts)?e.attempts.slice(0,2).map(item=>({status:item.status,code:item.code||null,evidence:safeEvidence(item.evidence)})):[];return {page:row.page,field:row.action,...(keys.length?{dialogKey:keys[0]}:{}),status:row.status,code:row.code||null,evidence:{...safeEvidence(e),attempts}};}
// A maintained tree observes each declared field in every reviewed write dialog.
// Keep its dialog identity in the exact comparison; never collapse observations.
function requiredProbeKeys(required,pages){
 const write=new Set(['create-sibling','create-child','edit','copy']),known=new Set([...write,'delete','toggle-status','view-log']),quote=value=>typeof value==='string'&&Boolean(value.trim());
 return required.flatMap(item=>{
  const key=item.page+'\0'+item.field,spec=pages.find(page=>page.key===item.page),tree=spec?.treeMaintenance;if(!tree)return [key];
  if(spec.production!==true||spec.kind!=='tree-list'||spec.template!=='ApiSupportPublish'||!tree.config||typeof tree.config!=='object'||Array.isArray(tree.config)||!Array.isArray(spec.required)||!Array.isArray(tree.actions)||!Array.isArray(spec.businessDialogs))fail('BROWSER_MAPPING_MISMATCH');
  if(tree.actions.some(action=>!known.has(action?.key)||!quote(action.sourceQuote))||new Set(tree.actions.map(action=>action.key)).size!==tree.actions.length)fail('BROWSER_MAPPING_MISMATCH');
  const declared=spec.required.filter(action=>write.has(action)),treeDeclared=tree.actions.filter(action=>write.has(action.key)),dialogs=spec.businessDialogs.filter(dialog=>dialog?.trigger?.scope==='tree');
  if(!declared.length||new Set(declared).size!==declared.length||treeDeclared.length!==declared.length||treeDeclared.some(action=>!declared.includes(action.key))||dialogs.length!==declared.length||new Set(dialogs.map(dialog=>dialog.key)).size!==dialogs.length)fail('BROWSER_MAPPING_MISMATCH');
  return declared.map(action=>{const matches=dialogs.filter(dialog=>dialog.trigger.action===action);if(matches.length!==1||!id(matches[0].key)||!quote(matches[0].sourceQuote)||matches[0].submit?.action!==(action==='edit'?'update':'create'))fail('BROWSER_MAPPING_MISMATCH');return key+'\0'+matches[0].key;});
 });
}
export async function closeAndClean(browser,snapshotRoot){try{await browser?.close();}finally{if(snapshotRoot)fs.rmSync(snapshotRoot,{recursive:true,force:true});}}
export async function createRequiredEvidence(options,{onSnapshot}={}){
 const codeDir=path.dirname(fileURLToPath(import.meta.url)),codeHashes={supplement:sha(regular(fileURLToPath(import.meta.url))),probe:sha(regular(path.join(codeDir,'required-rule-sequence.mjs'))),engine:sha(regular(path.join(codeDir,'engine.mjs'))),entry:sha(regular(path.join(codeDir,'../../../scripts/verify-required.mjs')))};
 const startedAt=new Date().toISOString(),start=snapshotRequiredInputs(options),engine=engineStatus(),base={verifier:{codeHashes,driverVersion:engine.version||null},schemaVersion:'prototype-builder.required-evidence/v1',startedAt,originalRunId:start.runId,originalReceiptSha256:start.receiptSha256,originalReceiptStatus:start.receiptStatus,manifestSha256:start.manifestSha256,planSha256:start.planSha256,sourceSha256:start.sourceSha256,sourceQuoteVerification:start.sourceQuoteVerification,filesSha256:start.filesSha256,fileHashes:start.fileHashes,fileCount:start.fileCount,requiredPageHashes:start.pageHashes,requiredMappings:start.required,flowNavigation:start.flowNavigation,scope:'只验证页面交付目录及声明字段的有限空值保存；独立流程图/导航目录未核、不重建、不重导图、不更改原回执，不证明需求语义、作者、全部交互或 OS 级断网',sourceAuthentication:'UNVERIFIED',semanticCoverage:'NOT_VERIFIABLE',deliveryCompletion:'UNCHANGED'};
 const unchanged=()=>{const end=snapshotRequiredInputs(options);for(const key of ['receiptSha256','manifestSha256','planSha256','sourceSha256','sourceQuoteVerification','filesSha256','runId'])if(end[key]!==start[key])fail('INPUT_CHANGED_DURING_VERIFY');return end;};
 if(!engine.ok){const end=unchanged();return {...base,status:'NOT_COVERED',code:'BROWSER_ENGINE_UNAVAILABLE',flowNavigationAtFinish:end.flowNavigation,finishedAt:new Date().toISOString()};}
 let browser,snapshotRoot;try{
  snapshotRoot=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'prototype-required-evidence-')));for(const item of start.fileHashes){const source=path.join(start.root,...item.path.split('/')),bytes=regular(source);if(sha(bytes)!==item.sha256)fail('INPUT_CHANGED_DURING_COPY');const dest=path.join(snapshotRoot,...item.path.split('/'));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});}const manifestBytes=regular(path.join(start.root,'delivery-manifest.json'));if(sha(manifestBytes)!==start.manifestSha256)fail('INPUT_CHANGED_DURING_COPY');fs.writeFileSync(path.join(snapshotRoot,'delivery-manifest.json'),manifestBytes,{flag:'wx'});unchanged();if(onSnapshot)await onSnapshot({snapshotRoot});
  const contract=await resolveContract(snapshotRoot);if(contract.manifestSha256!==start.manifestSha256)fail('CONTRACT_MANIFEST_MISMATCH');const expected=requiredProbeKeys(start.required,contract.pages).sort();const runtime=await launchBrowser(engine);browser=runtime.browser;const context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});const page=await context.newPage(),results=[];
  try{for(const spec of contract.pages.filter(x=>x.requiredFields?.length)){
   const pageFile=path.join(snapshotRoot,spec.file);if(!inside(snapshotRoot,fs.realpathSync(pageFile))||fs.lstatSync(pageFile).isSymbolicLink())fail('REQUIRED_PAGE_OUTSIDE');
   const url=pathToFileURL(pageFile);url.searchParams.set('embedded','1');if(spec.initialRecordIds?.[0]){url.searchParams.set('id',spec.initialRecordIds[0]);url.searchParams.set('mode','edit');}
   const rows=await requiredRuleSequences({page,pageSpec:spec,target:{page:spec.key,platform:'pc',viewport:'pc-1280x800'},url:url.href});for(const row of rows)results.push(sanitizeRequiredProbeRow(row));
  }}finally{await context.close()}
  try{const snapshotManifest=regular(path.join(snapshotRoot,'delivery-manifest.json'));if(sha(snapshotManifest)!==start.manifestSha256||inventory(snapshotRoot,JSON.parse(snapshotManifest)).filesSha256!==start.filesSha256)fail('SNAPSHOT_CHANGED_DURING_VERIFY');}catch{fail('SNAPSHOT_CHANGED_DURING_VERIFY');}
  const end=unchanged();
  const got=results.map(x=>x.page+'\0'+x.field+(Object.hasOwn(x,'dialogKey')?'\0'+x.dialogKey:'')).sort();if(JSON.stringify(expected)!==JSON.stringify(got))fail('BROWSER_MAPPING_MISMATCH');
  return {...base,status:results.some(x=>x.status==='FAIL')?'FAIL':results.every(x=>x.status==='PASS')?'PASS':'NOT_COVERED',browserVersion:runtime.kernelVersion||null,flowNavigationAtFinish:end.flowNavigation,results,finishedAt:new Date().toISOString(),note:'在逐文件验过的临时副本上仅验证声明字段；原产物前后摘要一致，不改变原 INCOMPLETE 回执，最终完成度仍须单独判断'};
 }catch(error){if(error.code&&error.code!=='ENGINE_UNAVAILABLE')throw error;const end=unchanged();return {...base,status:'NOT_COVERED',code:error.code==='ENGINE_UNAVAILABLE'?'BROWSER_ENGINE_UNAVAILABLE':'BROWSER_EXECUTION_UNAVAILABLE',flowNavigationAtFinish:end.flowNavigation,finishedAt:new Date().toISOString()};}finally{await closeAndClean(browser,snapshotRoot);}
}
