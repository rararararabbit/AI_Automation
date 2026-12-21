import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {engineStatus,launchBrowser} from './engine.mjs';
import {temporalWitness,fillTemporal} from './sequences.mjs';
import {referenceOptions as options,multipleReference,referenceWitness,pickReference,referenceSearchExpected} from './static-reference.mjs';
import {suggestDocumentFields} from '../lib/document-field-semantics.mjs';
import {directDocumentActionProhibitions} from '../lib/document-plan-draft.mjs';
import {splitRequirementPieces} from '../lib/source-disposition.mjs';
import {detailConditionMatches,detailFormulaOperands} from '../lib/detail-column-rules.mjs';

export const STATIC_DOCUMENT_CHECKS = Object.freeze([
  'document.boot','document.source-map','document.header-controls',
  'document.reference-cancel-confirm','document.detail-backfill','document.numeric',
  'document.detail-rows','document.save-reload','document.draft-isolation',
  'document.explicit-empty','offline.integrity',
]);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const blank = value => value === '' || value === null || value === undefined;
const own = (value,key) => Object.prototype.hasOwnProperty.call(value || {},key);
const quote = value => JSON.stringify(String(value));
const numeric = field => ['number','money','integer','int','long','short','score'].includes(field.type);
const writable = field => field.readonly !== true && field.readOnly !== true && field.editable !== false && field.disabled !== true && (!field.formula || field.formula.op==='case-sum');

export const documentDetailVisible=(field,header,row)=>!field.visibleWhen||detailConditionMatches(field.visibleWhen,{header,row});
export const documentDetailWritable=(field,row)=>writable(field)&&(!field.formula||field.formula.op==='case-sum'&&field.formula.manualValues.includes(row?.[field.formula.field]));
export const documentExactDecimalInput=(field,rules,source)=>rules.some(rule=>rule.source===source&&(detailFormulaOperands(rule.formula).includes(field.key)||rule.formula?.op==='case-sum'&&rule.target===field.key));

const now = () => new Date().toISOString();
class Uncovered extends Error {
  constructor(code,details={},status='NOT_COVERED') { super(code); this.code=code; this.details=details; this.status=status; }
}
const nc = (code,details) => { throw new Uncovered(code,details); };
const na = (code,details) => { throw new Uncovered(code,details,'NOT_APPLICABLE'); };
const referenceControl = field => field.control==='reference' || field.control==='period';
export function assertDocumentReferenceCoverage(header,columns,tested,unavailable) {
  const declared=[...header,...columns].filter(referenceControl);
  if(!declared.length) na('NO_REFERENCE_CONTROLS_DECLARED',{scope:'Declared header and detail controls only.'});
  if(tested.length!==declared.length || unavailable.length) nc('REFERENCE_COVERAGE_INCOMPLETE',{tested,unavailable});
}
function subset(actual,expected,label) {
  if(Array.isArray(expected)) {
    assert(Array.isArray(actual),label+' is not an array');
    assert.equal(actual.length,expected.length,label+' count');
    expected.forEach((value,index)=>subset(actual[index],value,label+'['+index+']'));
  } else if(expected && typeof expected==='object') {
    assert(actual && typeof actual==='object',label+' is not an object');
    for(const [key,value] of Object.entries(expected)) subset(actual[key],value,label+'.'+key);
  } else assert.deepEqual(actual,expected,label);
}
// Runtime formula targets use canonical decimal strings. Permit that declared
// representation change only when the original numeric value is exactly equal.
export function assertInitialProjection(actual,expected,{header=[],columns=[],detailSource=null,detailTotal=null}={},label='Initial records') {
  const adjusted=structuredClone(expected),normalized=[];
  const decimal=value=>{
    assert((typeof value==='string' || typeof value==='number') && !blank(value),'Declared decimal is nonempty');
    const text=String(value);assert(/^-?\d+(?:\.\d+)?$/.test(text),'Declared decimal has a supported exact representation');
    const negative=text.startsWith('-'),parts=text.replace(/^-/,'').split('.');
    const whole=parts[0].replace(/^0+(?=\d)/,''),fraction=(parts[1] || '').replace(/0+$/,'');
    return (negative && (whole!=='0' || fraction)?'-':'')+whole+(fraction?'.'+fraction:'');
  };
  const canonical=(observed,target,key,scale,where)=>{
    if(!own(target,key) || observed?.[key]===target[key]) return;
    assert(Number.isSafeInteger(scale) && scale>=0 && scale<=8,'Declared decimal scale: '+where);
    const format=new RegExp('^-?\\d+'+(scale?'\\.\\d{'+scale+'}':'')+'$');
    assert(typeof observed?.[key]==='string' && format.test(observed[key]),'Canonical declared decimal: '+where);
    assert.equal(decimal(observed[key]),decimal(target[key]),'Exact declared decimal value: '+where);
    normalized.push({field:where,before:target[key],after:observed[key],scale});
    target[key]=observed[key];
  };
  if(Array.isArray(adjusted)) adjusted.forEach((record,index)=>{
    const observed=actual?.[index],prefix=label+'['+index+']';
    for(const field of header.filter(field=>field.formula))canonical(observed,record,field.key,field.formula.scale,prefix+'.'+field.key);
    if(detailTotal?.target)canonical(observed,record,detailTotal.target,2,prefix+'.'+detailTotal.target);
    if(detailSource && Array.isArray(record.details?.[detailSource]))record.details[detailSource].forEach((line,rowIndex)=>{
      for(const field of columns.filter(field=>field.formula))canonical(observed?.details?.[detailSource]?.[rowIndex],line,field.key,field.formula.scale,prefix+'.details.'+detailSource+'['+rowIndex+'].'+field.key);
    });
  });
  subset(actual,adjusted,label);
  return normalized;
}

export function canonicalFormulaRecord(record,{header=[],columns=[],detailSource=null,detailTotal=null}={}) {
  const result=structuredClone(record);
  const format=(target,key,scale)=>{
    if(!target || !own(target,key) || blank(target[key])) return;
    assert(Number.isSafeInteger(scale) && scale>=0 && scale<=8,'Declared formula scale');
    const text=String(target[key]);assert(/^-?\d+(?:\.\d+)?$/.test(text),'Exact declared formula value');
    const negative=text.startsWith('-'),[integer,rawFraction='']=text.replace(/^-/,'').split('.');
    const whole=integer.replace(/^0+(?=\d)/,''),fraction=rawFraction.replace(/0+$/,'');
    assert(fraction.length<=scale,'Formula projection must not round a different value');
    const sign=negative && (whole!=='0' || fraction)?'-':'';
    target[key]=sign+whole+(scale?'.'+fraction.padEnd(scale,'0'):'');
  };
  for(const field of header.filter(field=>field.formula))format(result,field.key,field.formula.scale);
  if(detailTotal?.target)format(result,detailTotal.target,2);
  for(const row of result.details?.[detailSource] || [])
    for(const field of columns.filter(field=>field.formula))format(row,field.key,field.formula.scale);
  return result;
}

export function assertOriginalFieldDeclaration(source,field,scope) {
  const {start,end}=field.source || {};
  assert(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && end>start && end<=source.length,'Valid original source range: '+field.key);
  const original=source.slice(start,end);
  if(original===field.label || original===field.sourceQuote)return 'exact';
  // The planner separates a recognized control annotation from the display name.
  // Accept only that complete declared field, at the same original span and scope.
  const declared=suggestDocumentFields(source).fields.find(candidate=>candidate.scope===scope && candidate.source.start===start && candidate.source.end===end);
  assert(declared?.label===field.label && declared.sourceQuote===original,'Exact original field declaration: '+field.key);
  return 'declared-annotation';
}

export function assertSavedRecordSet(actual,baseline,expected,{emptyCreate=false}={}) {
  assert(Array.isArray(actual) && Array.isArray(baseline),'Saved formal records are arrays');
  if(emptyCreate)assert.deepEqual(baseline,[],'First create starts with no formal records');
  else assert.equal(baseline.filter(record=>record.id===expected.id).length,1,'Existing saved identity is unique');
  assert.equal(actual.filter(record=>record.id===expected.id).length,1,'Saving does not duplicate the record');
  assert.deepEqual(actual.find(record=>record.id===expected.id),expected,'Saved record matches actual UI edits');
  assert.deepEqual(actual.filter(record=>record.id!==expected.id),baseline.filter(record=>record.id!==expected.id),'Other formal records unchanged');
}

// Header overflow is laid out after document readiness (fonts/ResizeObserver).
// Follow its real visible menu instead of treating a temporarily hidden edit
// button as a missing route. Never expose hidden controls through DOM writes.
export async function clickVisibleDocumentEditAction(frame,{timeout=8000}={}) {
  const end=Date.now()+timeout;
  if(timeout>0 && !await frame.evaluate(budget=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>resolve(false),budget);
    Promise.resolve(document.fonts?.ready).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve(true);})),error=>{clearTimeout(timer);reject(error);});
  }),Math.max(1,end-Date.now()))) return false;
  const edit=frame.locator('[data-action="record-edit"]:visible');
  const overflow=frame.locator('.bip-detail-header-overflow').filter({has:frame.locator('[data-menu] [data-action="record-edit"]')});
  const more=overflow.locator(':scope > [data-action="dropdown"][aria-label="更多标题操作"]:visible');
  const clickCandidate=async candidate=>{
    const remaining=end-Date.now();
    if(remaining<=0) return false;
    // Let Playwright finish real actionability checks; keep part of the shared
    // deadline for a menu/layout change instead of spending it on one target.
    const clickBudget=Math.min(2000,Math.max(1,Math.floor(remaining/2)));
    try {await candidate.click({timeout:clickBudget});return true;}
    catch(error) {
      if(error.name!=='TimeoutError' || frame.isDetached()) throw error;
      const count=await candidate.count();
      // A layout change can retract this candidate while Playwright is waiting
      // for hit testing. Re-observe only that case; a still-visible obstruction,
      // ambiguous target or unrelated error must keep failing normally.
      if(count!==0 && (count!==1 || await candidate.isVisible())) throw error;
      return false;
    }
  };
  do {
    const count=await edit.count();
    if(count===1 && await edit.isEnabled()) {if(await clickCandidate(edit))return true;}
    else if(count===0 && await more.count()===1 && await more.isEnabled() && await more.getAttribute('aria-expanded')!=='true')
      await clickCandidate(more);
    const remaining=end-Date.now();
    if(remaining<=0) return false;
    await frame.waitForTimeout(Math.min(40,remaining));
  } while(Date.now()<=end);
  return false;
}

export async function clickVisibleDocumentServiceEntry(host,key,{timeout=8000}={}) {
  const entry=host.locator('.wb-quickApp[data-key='+quote(key)+']:visible');
  // Leaving the active editor can finish asynchronously after the Home click.
  try { await entry.first().waitFor({state:'visible',timeout}); }
  catch(error) {
    if(error.name!=='TimeoutError') throw error;
    nc('VISIBLE_SERVICE_ENTRY_UNAVAILABLE',{page:key});
  }
  if(await entry.count()!==1 || !await entry.isEnabled()) nc('VISIBLE_SERVICE_ENTRY_UNAVAILABLE',{page:key});
  await entry.click({timeout});
}

// Browse the declared existing row through its actual visible entry. Standard
// text-action lists keep 查看 in the row menu; no hidden button is exposed.
export async function clickVisibleDocumentBrowseAction(frame,recordId,{browseDeclared=false,timeout=8000}={}) {
  if(typeof recordId!=='string'||!recordId)throw Error('An existing record ID is required for document browse');
  const end=Date.now()+timeout,remaining=()=>Math.max(0,end-Date.now());
  if(!remaining())return false;
  const selector='tbody tr[data-row='+quote(recordId)+']',record=frame.locator(selector+':visible');
  if(await record.count()!==1)return false;
  const link=record.locator('[data-action="record-open"][data-id='+quote(recordId)+']:visible').first();
  if(await link.count()){
    if(!await link.isEnabled())return false;
    await link.click({timeout:remaining()||1});return true;
  }
  if(!browseDeclared)return false;
  const cell=record.locator('td').first();if(!await cell.count())return false;
  await cell.hover({timeout:remaining()||1});
  const overlay='[data-native-row-hover][data-row-id='+quote(recordId)+']';
  const action='[data-native-row-operation="detail"][data-id='+quote(recordId)+']:visible';
  const browse=frame.locator(selector+' '+action+', '+overlay+' '+action);
  if(!await browse.count()){
    const trigger=frame.locator(selector+' [data-native-menu-trigger]:visible, '+overlay+' [data-native-menu-trigger]:visible');
    if(await trigger.count()!==1||!await trigger.isEnabled())return false;
    // The component opens its real popover on pointer entry, not DOM writes.
    await trigger.hover({timeout:remaining()||1});
    try{await browse.waitFor({state:'visible',timeout:remaining()||1});}
    catch(error){if(error.name==='TimeoutError'&&!frame.isDetached())return false;throw error;}
  }
  if(await browse.count()!==1||!await browse.isEnabled()||!remaining())return false;
  await browse.click({timeout:remaining()});return true;
}

// Empty formal data must enter the declared editor through its real create action.
// Observe the isolated draft without treating it as an existing persisted record.
// An empty list is a valid first-create entry only when both the reviewed
// declaration and the sealed page data are empty. Missing visible rows alone
// must never turn lost records, a filtered list or an unready page into PASS.
export async function verifyEmptyDocumentListBoot(frame,{pageKey,entityKey,declaredRecords}={}) {
  if(!Array.isArray(declaredRecords)) nc('EMPTY_LIST_INITIAL_RECORDS_NOT_DECLARED',{page:pageKey,dataset:entityKey});
  assert.deepEqual(declaredRecords,[],'Declared existing records cannot enter the empty-list create branch');
  const observed=await frame.evaluate(entity=>{
    const node=document.querySelector('#delivery-data'),boot=node?JSON.parse(node.textContent):null;
    return {page:window.DeliveryUI?.model?.key,dataset:window.DeliveryUI?.model?.dataset,
      ready:document.body?.dataset.ready,records:window.DeliveryUI?.records,
      sealedRecords:boot?.mock?.datasets?.[entity]?.records};
  },entityKey);
  assert.equal(observed.page,pageKey,'The empty list is the declared service');
  assert.equal(observed.dataset,entityKey,'The empty list uses the declared entity');
  assert.equal(observed.ready,'true','The empty list has completed real startup');
  assert.deepEqual(observed.records,[],'The actual list has no formal records');
  assert.deepEqual(observed.sealedRecords,[],'The sealed initial records are explicitly empty');
  assert.equal(await frame.locator('tbody tr[data-row]').count(),0,'The empty list contains no visible or hidden business rows');
  const empty=frame.locator('tbody .bip-table-empty[data-ui="empty"][role="status"]:visible');
  assert.equal(await empty.count(),1,'The empty list exposes one standard empty state');
  assert.equal((await empty.innerText()).trim(),'暂无数据','The list uses the standard empty label');
  return {...observed,initialRecordCount:0,emptyLabel:'暂无数据'};
}

export async function openEmptyDocumentEditor({detail,host,editKey,findEditor,timeout=8000}) {
  const observe=frame=>frame.evaluate(()=>({
    key:window.DeliveryUI?.model?.key,editing:window.DeliveryUI?.editing,
    current:window.DeliveryUI?.current,records:window.DeliveryUI?.records,
    recordStorage:Object.fromEntries(Object.keys(localStorage).filter(key=>key.includes(':records:')).map(key=>[key,localStorage.getItem(key)])),
  }));
  const before=await observe(detail);
  assert.deepEqual(before.records,[],'Create navigation starts with genuinely empty formal records');
  const create=detail.locator('[data-action="record-create"]:visible');
  try {await create.first().waitFor({state:'visible',timeout});}
  catch(error) {
    if(error.name!=='TimeoutError' || detail.isDetached())throw error;
    nc('VISIBLE_CREATE_ROUTE_UNAVAILABLE',{page:before.key,action:'record-create',count:await create.count()});
  }
  if(await create.count()!==1 || !await create.isEnabled())
    nc('VISIBLE_CREATE_ROUTE_UNAVAILABLE',{page:before.key,action:'record-create',count:await create.count()});
  await create.click({timeout});
  await host.waitForFunction(key=>document.body.dataset.activePage===key,editKey,{timeout});
  const editor=await findEditor(editKey),after=await observe(editor);
  assert.equal(after.key,editKey,'Empty data enters the actual declared editor');
  assert.equal(after.editing,true,'The created draft is in edit mode');
  assert.deepEqual(after.records,before.records,'Opening create does not persist a formal record');
  assert.deepEqual(after.recordStorage,before.recordStorage,'Opening create does not change formal record storage');
  return {editor,before,after};
}

export function requireDocumentSaveReload(checks,editor) {
  const prerequisite=checks.find(check=>check.id==='document.save-reload');
  if(prerequisite?.status!=='PASS') nc('BLOCKED_BY_SAVE_RELOAD',{check:'document.save-reload',status:prerequisite?.status || 'NOT_RUN'});
  if(!editor || editor.isDetached()) nc('VISIBLE_EDITOR_UNAVAILABLE_AFTER_NAVIGATION');
}


// Applicability is deliberately narrower than general semantic review. Only a
// complete direct prohibition in the current document's active plain narrative
// can exclude a positive operation test. Every occurrence remains source-bound.
export function documentRowActionPolicy(source,{planActions=[],modelActions=[],pageTitles=[]}={}){
 assert(Array.isArray(planActions)&&Array.isArray(modelActions),'Document action declarations are arrays');
 const text=String(source),evidence=[],headings=[],pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]),quotes=[];
 const allowedHeadings=new Set([...pageTitles,'表头','表体','明细','操作','操作要求','操作约束','业务规则','功能要求','交互要求','权限约束']);
 let offset=0,fence=null,introduced=false;
 for(const raw of text.split('\n')){
  const line=raw.replace(/\r$/,''),trimmed=line.trim(),marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
  if(fence){if(marker&&marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;offset+=raw.length+1;continue;}
  if(marker){fence={char:marker[1][0],length:marker[1].length};offset+=raw.length+1;continue;}
  const heading=/^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/u.exec(line);
  if(heading){
   while(headings.length&&headings.at(-1).depth>=heading[1].length)headings.pop();
   headings.push({depth:heading[1].length,allowed:allowedHeadings.has(heading[2].trim())});
   introduced=false;offset+=raw.length+1;continue;
  }
  const quotedBefore=quotes.length>0;
  for(let i=0;i<line.length;i++){
   const char=line[i];if(char==='\\'){i++;continue;}
   if(pairs.has(char))quotes.push(pairs.get(char));
   else if([...pairs.values()].includes(char)){if(quotes.at(-1)===char)quotes.pop();else introduced=true;}
   else if(['"',"'","\x60"].includes(char)){if(quotes.at(-1)===char)quotes.pop();else quotes.push(char);}
  }
  const quoted=quotedBefore||/["'\x60“”‘’「」『』]/u.test(line);
  if(/^\s*(?:[><]|历史|旧版|此前|原方案|引用|原文|示例文案|示例代码|示例需求|如果|若|假如|只要|除非)/u.test(line)||
     /(?:以下|下面|下述|本段).*(?:历史|旧版|引用|原文|文案)/u.test(line))introduced=true;
  // A bare cross-line introduction does not prove that the following ban is
  // global to this document. Keep it unresolved until an owned heading resets it.
  if((/[:：=（(]\s*$/u.test(line)||/(?:页面|单据|订单|范围|场景|条件|规则|说明|要求)\s*$/u.test(trimmed))&&
     !allowedHeadings.has(trimmed.replace(/[:：]$/u,'')))introduced=true;
  const contextual=/(?:如果|假如|除非|仅当|只要|条件|仅限|只限|审批后|审核后|(?:^|[，,])当.+时)/u.test(line);
  if(!introduced&&!quoted&&!contextual&&!headings.some(item=>!item.allowed)&&!line.includes('|')&&!/^(?: {4}|\t)/u.test(line)){
   for(const sentence of line.matchAll(/[^。.!?！？]+[。.!?！？]?/gu)){
    const body=sentence[0].replace(/[。.!?！？]$/u,'');
    const pieces=splitRequirementPieces(body);
    if(!pieces.length||!pieces.every(piece=>directDocumentActionProhibitions(piece).length||/^(?:仅|只)(?:允许|能)编辑(?:已有|现有)(?:单据|记录)$/u.test(piece)))continue;
    let cursor=sentence.index;
    for(const piece of pieces){
     const start=line.indexOf(piece,cursor);assert(start>=cursor,'Exact source prohibition occurrence');
     cursor=start+piece.length;
     const actions=directDocumentActionProhibitions(piece).filter(action=>['add-row','delete-row'].includes(action));
     if(actions.length)evidence.push({actions,sourceQuote:piece,start:offset+start,end:offset+cursor,lineNumber:text.slice(0,offset).split('\n').length,sourceSha256:sha(text),lineSha256:sha(raw)});
    }
   }
  }
  offset+=raw.length+1;
 }
 const mentions={'add-row':/(?:增行|新增明细|添加明细|插行)/gu,'delete-row':/(?:删行|删除明细)/gu},result={};
 for(const action of ['add-row','delete-row']){
  const planned=planActions.includes(action),runtime=modelActions.includes(action);
  assert.equal(runtime,planned,'Runtime row action declaration matches plan: '+action);
  const proofs=evidence.filter(item=>item.actions.includes(action));
  const unowned=[...text.matchAll(mentions[action])].filter(hit=>!proofs.some(item=>hit.index>=item.start&&hit.index+hit[0].length<=item.end));
  const prohibited=proofs.length>0&&!unowned.length;
  assert(!(prohibited&&planned),'Explicitly prohibited row action cannot be declared: '+action);
  if(prohibited&&action==='add-row')assert(!planActions.includes('insert-row')&&!modelActions.includes('insert-row'),'Explicit row-add prohibition also excludes insertion');
  result[action]={status:planned?'DECLARED':prohibited?'PROHIBITED':'UNSPECIFIED',evidence:proofs,ambiguousOccurrences:unowned.map(hit=>({start:hit.index,end:hit.index+hit[0].length,sourceQuote:hit[0]}))};
 }
 return {sourceSha256:sha(text),actions:result};
}

// Inspect real controls before and after real row selection / menu opening.
// No hidden control is exposed through DOM writes, and no business value is set.
export async function verifyForbiddenDocumentRowActions(frame,{actions,tableKey,detailSource}){
 assert(Array.isArray(actions)&&actions.length&&actions.every(action=>['add-row','delete-row'].includes(action)),'Explicit forbidden row actions required');
 const names=[...new Set(actions.flatMap(action=>action==='add-row'?['detail-row-add','detail-row-insert','row-add']:['detail-row-delete','row-delete']))];
 const selector=names.map(name=>'[data-action='+quote(name)+']').join(',');
 const state=()=>frame.evaluate(source=>{
  const UI=window.DeliveryUI,namespace=UI.namespace+':records:';
  return {current:structuredClone(UI.current),records:structuredClone(UI.records),editing:UI.editing,dirty:UI.dirty,rows:structuredClone(UI.current?.details?.[source]),
   storage:Object.keys(localStorage).filter(key=>key.startsWith(namespace)).sort().map(key=>[key,localStorage.getItem(key)])};
 },detailSource);
 const before=await state();assert(Array.isArray(before.rows),'Existing owned detail state required for prohibition verification');
 const table=frame.locator('[id='+quote(tableKey)+']');
 if(await table.count()!==1||!await table.isVisible())nc('OWNED_DETAIL_TABLE_NOT_VISIBLE',{tableKey});
 const expectedIds=before.rows.map(row=>row.id);
 if(!expectedIds.length)nc('NO_EXISTING_DETAIL_FOR_PROHIBITION');
 assert(expectedIds.every(id=>typeof id==='string'&&id)&&new Set(expectedIds).size===expectedIds.length,'Owned detail row identities are unique');
 if(expectedIds.length>12)nc('FORBIDDEN_ROW_INSPECTION_LIMIT',{actual:expectedIds.length,limit:12});
 const rows=table.locator('tr[data-row]:visible'),count=await rows.count();
 const visibleIds=await rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.row));
 if(count!==expectedIds.length||new Set(visibleIds).size!==visibleIds.length||
    [...visibleIds].sort().some((id,index)=>id!==[...expectedIds].sort()[index]))
  nc('OWNED_DETAIL_ROWS_NOT_VISIBLE',{expectedIds,visibleIds});
 const observations=[],selectedRows=[];
 const inspect=async phase=>{
  const controls=frame.locator(selector),observed=[];
  for(let i=0;i<await controls.count();i++){
   const control=controls.nth(i),visible=await control.isVisible(),enabled=await control.isEnabled();
   const action=await control.getAttribute('data-action');
   observed.push({action,visible,enabled});
   assert(!(visible&&enabled),'Explicitly forbidden row action is executable: '+action+' / '+phase);
  }
  observations.push({phase,controls:observed});
  assert.deepEqual(await state(),before,'Prohibited row action inspection preserves rows, formal records and storage');
 };
 const inspectMenus=async phase=>{
  const menus=frame.locator('[data-ui="dropdown"]').filter({has:frame.locator(selector)});
  for(let i=0;i<await menus.count();i++){
   const menu=menus.nth(i),trigger=menu.locator(':scope > [data-action="dropdown"]:visible');
   if(await trigger.count()===1&&await trigger.isEnabled()){
    const wasOpen=await trigger.getAttribute('aria-expanded')==='true';
    if(!wasOpen)await trigger.click();
    await inspect(phase+'-menu');
    if(!wasOpen)await trigger.press('Escape');
   }
  }
 };
 await inspect('initial');await inspectMenus('initial');
 for(let i=0;i<count;i++){
  const item=rows.nth(i);if(!await item.isVisible())continue;
  const id=await item.getAttribute('data-row'),checkbox=item.locator('td').first().locator('input[type="checkbox"]');
  await item.hover();await inspect('hover-'+id);
  if(await checkbox.count()===1&&await checkbox.isVisible()&&await checkbox.isEnabled()){
   const checked=await checkbox.isChecked();
   if(!checked)await checkbox.check();
   selectedRows.push(id);await inspect('selected-'+id);await inspectMenus('selected-'+id);
   if(!checked)await checkbox.uncheck();
  }
 }
 await inspect('restored');
 return {forbiddenActions:actions,visibleExecutableActions:0,selectedRows,observations,before,after:await state(),rowsUnchanged:true,formalRecordsUnchanged:true,storageUnchanged:true};
}

function scopeFor(manifest,plan) {
  if(manifest.platform!=='pc' || (manifest.pageMap?.frame || manifest.frame)!=='workbench')
    nc('UNSUPPORTED_DOCUMENT_SCOPE',{platform:manifest.platform,frame:manifest.pageMap?.frame || manifest.frame});
  const entities=Object.keys(plan.entities || {}),edits=(plan.pages || []).filter(p=>p.kind==='edit');
  if(entities.length!==1 || edits.length!==1) nc('SINGLE_ENTITY_EDIT_REQUIRED',{entities,editPages:edits.map(p=>p.key)});
  const edit=edits[0],details=(plan.pages || []).filter(p=>p.kind==='detail' && p.entity===edit.entity);
  if(details.length!==1 || !plan.entities[edit.entity]) nc('UNIQUE_SAME_ENTITY_DETAIL_REQUIRED');
  const tabs=(edit.config?.tabs || []).filter(t=>t.source && !t.relatedRecords);
  if(tabs.length>1 || (edit.config?.tabs || []).some(t=>t.relatedRecords)) nc('MULTIPLE_OR_RELATED_DETAILS_NOT_IMPLEMENTED',{sources:tabs.map(t=>t.source)});
  let tableKey=null,table=null;
  if(tabs.length) {
    const tab=tabs[0],tables=edit.config?.tables || {};
    const candidates=[...new Set([tab.tableKey,tab.table,tab.key,'detail-'+tab.key,'detail-'+tab.source].filter(k=>typeof k==='string' && own(tables,k)))];
    if(candidates.length!==1) nc('UNAMBIGUOUS_DETAIL_TABLE_REQUIRED',{candidates});
    tableKey=candidates[0]; table=tables[tableKey];
  }
  const hostKey=manifest.pageMap?.host?.pageKey;
  if(typeof hostKey!=='string' || !hostKey) nc('DECLARED_WORKBENCH_HOST_REQUIRED');
  const lists=(plan.pages || []).filter(p=>p.kind==='list' && p.entity===edit.entity);
  const list=lists.find(p=>p.key===plan.entry) || (lists.length===1?lists[0]:null);
  return {entity:plan.entities[edit.entity],entityKey:edit.entity,edit,detail:details[0],list,hostKey,tab:tabs[0] || null,tableKey,table};
}

/** Read-only observations plus visible UI actions on an isolated copy. Never certifies semantic completeness or T1/T2. */
export async function runStaticDocumentProbe({htmlFile,outputDir,runId,manifest,plan,bindings}) {
  if(!(plan.pages||[]).some(page=>page.kind==='edit'))
    return (await import('./static-document-readonly.mjs')).runStaticReadonlyDocumentProbe({htmlFile,outputDir,runId,manifest,plan,bindings});
  const startedAt=now(),start=Date.now(),checks=[],coverage={fields:[],limitations:[]},limits=[
    'PC workbench, one entity, one detail/edit pair and at most one owned detail table.',
    'Initial projection consistency is not an independent raw-business-data oracle.',
    'Only visible UI actions mutate the isolated browser copy; page evaluations only observe.',
    'One 1440x960 viewport; no pixel, backend, cross-host or complete semantic certification.',
    'Missing declarations, samples or required values remain NOT_COVERED; source statuses are unchanged.',
  ];
  const report={schemaVersion:'prototype-builder.static-document-probe/v1',runId,status:'RUNNING',startedAt,checks,coverage,limits,artifacts:[],sourceStatuses:{requirementAttestation:plan.requirementAttestation || null,semanticReview:plan.semanticReview || null}};
  let scope;
  try { scope=scopeFor(manifest,plan); }
  catch(error) {
    if(!(error instanceof Uncovered)) throw error;
    for(const id of STATIC_DOCUMENT_CHECKS) checks.push({id,status:'NOT_COVERED',at:now(),code:error.code,details:error.details});
    return {...report,status:'NOT_COVERED',finishedAt:now(),elapsedMs:Date.now()-start};
  }
  coverage.scope={entity:scope.entityKey,detailPage:scope.detail.key,editPage:scope.edit.key,hostPage:scope.hostKey,detailSources:scope.tab?[scope.tab.source]:[]};
  const engine=engineStatus();
  if(!engine.ok) { const error=new Error('Browser engine unavailable: '+engine.reason); error.code='ENGINE_UNAVAILABLE'; error.guidance=engine.guidance; throw error; }
  const original=await fs.readFile(htmlFile);
  assert.equal(sha(original),bindings.html.sha256,'HTML binding changed before probe');
  const requirementBytes=await fs.readFile(bindings.requirement.path);
  assert.equal(sha(requirementBytes),bindings.requirement.sha256,'Requirement binding changed before probe');
  const requirement=requirementBytes.toString('utf8');
  const output=path.resolve(outputDir),single=path.join(output,'single-file'),shots=path.join(output,'screenshots'),evidence=path.join(output,'evidence');
  await fs.mkdir(single); await fs.mkdir(shots); await fs.mkdir(evidence);
  const target=path.join(single,'prototype.html'),targetUrl=pathToFileURL(target).href;
  await fs.writeFile(target,original,{flag:'wx'});
  const write=async(name,value)=>{
    const file=path.join(evidence,name+'.json');await fs.writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
    report.artifacts.push({kind:'evidence',path:file});return file;
  };
  let browser,context,page,editor,model,header=[],columns=[],recordId=null,initial=null,formalRecord=null,formalRecords=null;
  let fatal=null,missingRequired=[],hasRecord=false,browserClosed=false,bootReady=false;
  const headerEdits={},requests=[],requestFailures=[],pageErrors=[],sockets=[],cleanupErrors=[];
  const observe=frame=>frame.evaluate(()=>({
    key:window.DeliveryUI?.model?.key,dataset:window.DeliveryUI?.model?.dataset,
    current:window.DeliveryUI?.current,records:window.DeliveryUI?.records,
    editing:window.DeliveryUI?.editing,dirty:window.DeliveryUI?.dirty,
  }));
  const details=state=>scope.tab ? state.current?.details?.[scope.tab.source] : null;
  const row=(state,id)=>(details(state) || []).find(value=>value.id===id);
  const changes=[],percentageCases=[],zeroEmptyCases=[],checkboxCases=[];
  const requiredReady=()=>{
    if(!hasRecord) nc('NO_EXISTING_EDITABLE_RECORD');
    if(missingRequired.length) nc('REQUIRED_VALUES_NOT_PROVIDED',{fields:missingRequired});
  };
  const detailReady=()=>{
    requiredReady();
    if(!scope.tab || !scope.tableKey) nc('NO_OWNED_DETAIL_DECLARED');
  };
  async function visibleFrame(frame,onPage) {
    for(let current=frame;current && current!==onPage.mainFrame();current=current.parentFrame())
      if(!await (await current.frameElement()).isVisible()) return false;
    return frame!==onPage.mainFrame();
  }
  async function findFrame(key,{onPage=page,id=null}={}) {
    const end=Date.now()+10000;
    do {
      for(const frame of onPage.frames()) {
        const matches=await frame.evaluate(({key,id})=>document.readyState==='complete' && document.body?.dataset.ready==='true' && window.DeliveryUI?.model?.key===key && (id===null || window.DeliveryUI?.current?.id===id),{key,id}).catch(()=>false);
        if(matches && await visibleFrame(frame,onPage)) return frame;
      }
      await onPage.waitForTimeout(40);
    } while(Date.now()<end);
    throw new Error('Visible ready document missing: '+key);
  }
  async function action(frame,name) {
    const value=frame.locator('[data-action='+quote(name)+']:visible');
    try{await value.waitFor({state:'visible',timeout:8000});}
    catch(error){if(error.name!=='TimeoutError')throw error;nc('VISIBLE_ACTION_UNAVAILABLE',{page:await frame.evaluate(()=>window.DeliveryUI?.model?.key),action:name,count:await value.count(),totalCount:await frame.locator('[data-action='+quote(name)+']').count(),waitedMs:8000});}
    if(await value.count()!==1 || !await value.isEnabled()) nc('VISIBLE_ACTION_UNAVAILABLE',{page:await frame.evaluate(()=>window.DeliveryUI?.model?.key),action:name,count:await value.count()});
    return value;
  }
  async function showService(onPage=page) {
    const host=await findFrame(scope.hostKey,{onPage});
    const home=host.locator('.wb-homeButton:visible');
    if(await home.count()!==1) nc('VISIBLE_HOME_ENTRY_UNAVAILABLE');
    await home.click();
    const destination=scope.list || scope.detail;
    await clickVisibleDocumentServiceEntry(host,destination.key);
    await host.waitForFunction(key=>document.body.dataset.activePage===key,destination.key,{timeout:10000});
    return findFrame(destination.key,{onPage});
  }
  async function listRow(list) {
    const visible=list.locator('tbody tr[data-row]:visible');
    if(recordId===null) {
      if(!await visible.count()) nc('NO_VISIBLE_EXISTING_RECORD',{page:scope.list?.key});
      recordId=await visible.first().getAttribute('data-row');
    }
    const record=list.locator('tbody tr[data-row='+quote(recordId)+']:visible');
    if(await record.count()!==1) nc('VISIBLE_RECORD_ENTRY_UNAVAILABLE',{page:scope.list?.key,recordId});
    return record;
  }
  async function showDetail(onPage=page,openedService=null) {
    const service=openedService || await showService(onPage);
    if(scope.list) {
      await listRow(service);
      if(!await clickVisibleDocumentBrowseAction(service,recordId,{browseDeclared:(scope.list.actions||[]).includes('browse')}))
        nc('VISIBLE_RECORD_BROWSE_UNAVAILABLE',{page:scope.list.key,recordId});
      const host=await findFrame(scope.hostKey,{onPage});
      await host.waitForFunction(key=>document.body.dataset.activePage===key,scope.detail.key,{timeout:10000});
    }
    return findFrame(scope.detail.key,{onPage,id:recordId});
  }
  async function openEditor({onPage=page,navigate=false}={}) {
    const detail=navigate?await showDetail(onPage):await findFrame(scope.detail.key,{onPage,id:recordId});
    if(!await clickVisibleDocumentEditAction(detail)) {
      if(!scope.list || !(scope.list.actions || []).includes('edit')) nc('VISIBLE_EDIT_ROUTE_UNAVAILABLE',{page:scope.detail.key,recordId});
      const list=await showService(onPage),record=await listRow(list);
      await record.locator('td').first().hover();
      let entry=record.locator('[data-row-action="edit"]:visible');
      if(!await entry.count())entry=list.locator('[data-action="record-edit"][data-id='+quote(recordId)+']:visible');
      if(!await entry.count()) {
        const menu=record.locator('[data-native-menu-trigger]:visible');
        if(await menu.count()===1) await menu.click();
        entry=list.locator('[data-action="record-edit"][data-id='+quote(recordId)+']:visible');
      }
      if(await entry.count()!==1 || !await entry.isEnabled()) nc('VISIBLE_ROW_EDIT_UNAVAILABLE',{page:scope.list.key,recordId});
      await entry.click();
    }
    const host=await findFrame(scope.hostKey,{onPage});
    await host.waitForFunction(key=>document.body.dataset.activePage===key,scope.edit.key,{timeout:10000});
    return findFrame(scope.edit.key,{onPage,id:recordId});
  }
  async function reloadEditor() {
    // A failed reopen must not leave the previous document's frame available
    // to subsequent probes after the top-level reload has detached it.
    editor=null;
    await page.reload({waitUntil:'load'});
    editor=await openEditor({navigate:true});
  }
  async function shot(name) {
    const file=path.join(shots,name+'.png');
    await page.screenshot({path:file,fullPage:true});
    report.artifacts.push({kind:'screenshot',path:file});
  }
  function input(field,id=null) {
    return id===null
      ? editor.locator(':is(input,textarea,select)[name='+quote(field.key)+']:not([type=hidden])')
      : editor.locator('[id='+quote(scope.tableKey)+'] :is(input,textarea,select)[data-document-field='+quote(field.key)+'][data-document-row='+quote(id)+'],[id='+quote(scope.tableKey)+'] :is(input,textarea,select)[data-key='+quote(field.key)+'][data-row='+quote(id)+']');
  }
  function fieldRow(id) { return editor.locator('[id='+quote(scope.tableKey)+'] tr[data-row='+quote(id)+']'); }
  async function fill(field,id,value) {
    const element=input(field,id);
    if(await element.count()!==1 || !await element.isVisible() || !await element.isEditable()) nc('FIELD_NOT_EDITABLE',{field:field.key,rowId:id});
    await element.fill(String(value));
    const afterInput={value:await element.inputValue(),invalid:await element.getAttribute('aria-invalid'),state:await observe(editor)};
    await element.press('Tab');
    await write('field-input-'+changes.length,{field:field.key,rowId:id,requested:String(value),afterInput,afterBlur:{value:await element.inputValue(),invalid:await element.getAttribute('aria-invalid'),state:await observe(editor)}});
    if(id===null) headerEdits[field.key]=numeric(field)?(blank(value)?'':field.percentage?.storage==='ratio'?Number(value)/100:Number(value)):String(value);
    changes.push({field:field.key,rowId:id,input:String(value)});
  }
  async function pick(field,id,value,cancel=false) {
    const evidence=await pickReference(editor,field,{rowId:id,value,cancel});
    if(!cancel) changes.push({field:field.key,rowId:id,selectedValue:String(value)});
    return evidence;
  }
  async function saveRecord({emptyCreate=false}={}) {
    if(emptyCreate){assert(!hasRecord&&initial.records.length===0&&declared('create')&&declared('save'));assert(recordId);}
    else requiredReady();
    if(model.saveNavigation && !['detail','stay','list'].includes(model.saveNavigation))nc('SAVE_NAVIGATION_NOT_SUPPORTED',{target:model.saveNavigation});
    if(model.saveNavigation==='list' && !scope.list)nc('SAVE_LIST_ROUTE_NOT_DECLARED');
    const before=await observe(editor),expected=canonicalFormulaRecord({...structuredClone(before.current),...headerEdits},{header,columns,detailSource:scope.tab?.source,detailTotal:scope.entity.detailTotal});
    if(emptyCreate){
      for(const field of header.filter(field=>!own(expected,field.key))){
        const control=editor.locator('[name='+quote(field.key)+']');
        if(await control.count()===1&&await control.inputValue()==='')expected[field.key]='';
      }
    }
    const baseline=formalRecords || initial.records;
    assert.deepEqual(before.records,baseline,'Unsaved UI actions must not modify formal records');
    const saveStarted=Date.now();
    await (await action(editor,'record-save')).click();
    let landed;
    const listLanding=model.saveNavigation==='list';
    if(model.saveNavigation==='stay') landed=await findFrame(scope.edit.key,{id:recordId});
    else if(listLanding) landed=await findFrame(scope.list.key);
    else landed=await findFrame(scope.detail.key,{id:recordId});
    const host=await findFrame(scope.hostKey);
    await host.waitForFunction(key=>document.body.dataset.activePage===key,listLanding?scope.list.key:model.saveNavigation==='stay'?scope.edit.key:scope.detail.key,{timeout:8000});
    if(emptyCreate){
      const creationKey=await landed.evaluate(()=>window.DeliveryUI.recordCreationKey());
      assert(!header.some(field=>field.key===creationKey)&&!own(expected,creationKey));
      const stamp=(await observe(landed)).records.find(row=>row.id===recordId)?.[creationKey],millis=Date.parse(stamp);
      assert(Number.isFinite(millis)&&new Date(millis).toISOString()===stamp&&millis>=saveStarted-1000&&millis<=Date.now()+1000,'First save must write a current creation timestamp');
      expected[creationKey]=stamp;
    }
    await write('save-before-'+changes.length,{expected,before,baseline});
    try { await landed.waitForFunction(({expected,allowUninitializedDirty,listLanding})=>{
      const equal=(a,b)=>{if(a===b)return true;if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();return ak.length===bk.length&&ak.every((key,index)=>key===bk[index]&&equal(a[key],b[key]));};
      const ui=window.DeliveryUI,dirtyReady=ui?.dirty===false || (allowUninitializedDirty && ui?.dirty===undefined);
      return (listLanding?ui?.editing!==true:ui?.editing===false) && dirtyReady && (listLanding || equal(ui.current,expected)) && equal(ui.records?.find(record=>record.id===expected.id),expected);
    },{expected,allowUninitializedDirty:model.saveNavigation!=='stay',listLanding},{timeout:8000}); }
    catch(error) {await write('save-failure-'+changes.length,{expected,observed:await observe(landed)});throw error;}
    const observed=await observe(landed);
    assertSavedRecordSet(observed.records,baseline,expected,{emptyCreate});
    const targetState={page:observed.key,editing:observed.editing ?? null,dirty:observed.dirty ?? null,dirtyInitialized:observed.dirty!==undefined};
    if(listLanding) {
      const record=await listRow(landed);
      await write('save-list-landing-'+changes.length,{targetState,recordId,visibleRow:await record.innerText(),observed});
      if(!await clickVisibleDocumentBrowseAction(landed,recordId,{browseDeclared:(scope.list.actions||[]).includes('browse')}))
        nc('VISIBLE_RECORD_BROWSE_UNAVAILABLE',{page:scope.list.key,recordId});
      await host.waitForFunction(key=>document.body.dataset.activePage===key,scope.detail.key,{timeout:8000});
      landed=await findFrame(scope.detail.key,{id:recordId});
      const reopened=await observe(landed);
      assert.deepEqual(reopened.records,observed.records,'Browsing from saved list preserves formal records');
      assert.deepEqual(reopened.current,expected,'Saved list row opens the same persisted record');
      targetState.reopenedPage=reopened.key;
    } else assert.deepEqual(observed.current,expected,'Saved visible record matches');
    return {record:expected,records:observed.records,frame:landed,targetState};
  }
  async function deleteRow(id) {
    const checkbox=fieldRow(id).locator('td').first().locator('input[type=checkbox]');
    if(await checkbox.count()!==1 || !await checkbox.isVisible()) nc('ROW_SELECTION_UNAVAILABLE',{rowId:id});
    await checkbox.check();await (await action(editor,'detail-row-delete')).click();
    const dialog=editor.locator('dialog[open]');assert.equal(await dialog.count(),1);
    await dialog.locator('footer button[value=confirm]').click();await dialog.waitFor({state:'detached'});
    assert(!(details(await observe(editor)) || []).some(value=>value.id===id),'Deleted stable row is absent');
  }
  const declared=verb=>(model?.requiredActions || []).includes(verb) || (scope.edit.actions || []).includes(verb);
  const recordValue=(state,field,id)=>id===null?state.current[field.key]:row(state,id)?.[field.key];
  // Declared decimal-formula operands deliberately retain the entered decimal
  // string; ordinary numeric and percentage fields retain their existing types.
  const exactDecimalInput=field=>documentExactDecimalInput(field,model?.experimentalFormulaRules||[],scope.tab?.source);
  const storedNumber=(field,value)=>exactDecimalInput(field)?String(value):value;
  const persistedNumber=(field,value)=>field.formula?.op==='case-sum'&&!blank(value)?canonicalFormulaRecord({details:{value:[{[field.key]:value}]}},{columns:[field],detailSource:'value'}).details.value[0][field.key]:storedNumber(field,value);
  const otherRows=(state,id)=>(details(state) || []).filter(value=>value.id!==id);

  async function chooseDetailOption(field,id,value) {
    const element=input(field,id);
    if(await element.count()!==1)nc('DECLARED_DECISION_CONTROL_UNAVAILABLE',{field:field.key,rowId:id});
    if(await element.evaluate(node=>node.tagName)==='SELECT')await element.selectOption(String(value));
    else {
      const root=element.locator('xpath=ancestor::*[@data-ui="select"][1]'),trigger=root.locator('[data-action="select-open"]:visible');
      if(await trigger.count()!==1||!await trigger.isEnabled())nc('DECLARED_DECISION_SELECT_UNAVAILABLE',{field:field.key,rowId:id});
      await trigger.click();
      const panelId=await trigger.getAttribute('aria-controls'),panel=editor.locator('[id='+quote(panelId)+'][role="listbox"]:visible');
      const option=panel.locator('[role="option"][data-value='+quote(value)+']');
      assert.equal(await option.count(),1,'Declared condition option is unique');assert(await option.isEnabled(),'Declared condition option is enabled');
      await option.click();await editor.locator('[id='+quote(panelId)+']').waitFor({state:'detached'});
    }
    assert.equal(String(row(await observe(editor),id)[field.key]),String(value),'Condition changed through the real selector');
    changes.push({field:field.key,rowId:id,selectedValue:String(value)});
  }
  async function numericContext(field,id) {
    let state=await observe(editor),current=row(state,id);
    if(documentDetailVisible(field,state.current,current)&&documentDetailWritable(field,current))return true;
    const condition=field.visibleWhen,formula=field.formula;
    const controllerKey=formula?.op==='case-sum'?formula.field:condition?.scope==='row'?condition.field:null;
    const controller=columns.find(candidate=>candidate.key===controllerKey);
    if(!controller)return false;
    const values=formula?.op==='case-sum'?formula.manualValues:condition.operator==='in'?condition.values:[condition.value];
    const value=values.find(value=>!condition||detailConditionMatches(condition,{header:state.current,row:{...current,[controllerKey]:value}}));
    if(value===undefined)return false;
    await chooseDetailOption(controller,id,value);state=await observe(editor);current=row(state,id);
    return documentDetailVisible(field,state.current,current)&&documentDetailWritable(field,current);
  }
  async function decisionCases(id) {
    const rules=(model.experimentalFormulaRules||[]).filter(rule=>rule.source===scope.tab?.source&&rule.formula.op==='case-sum');
    const controllers=[...new Set([...columns.filter(field=>field.visibleWhen?.scope==='row'&&field.visibleWhen.operator==='in').map(field=>field.visibleWhen.field),...rules.map(rule=>rule.formula.field)])];
    if(!controllers.length)return [];
    const observations=[],requiredTested=new Set(),initialOthers=otherRows(await observe(editor),id);
    for(const key of controllers) {
      const controller=columns.find(field=>field.key===key),choices=controller?options(controller):[];
      if(!controller||!choices.length||choices.length>32)nc('DECLARED_DECISION_CHOICES_UNAVAILABLE',{field:key});
      for(const choice of choices) {
        const before=await observe(editor);await chooseDetailOption(controller,id,choice.value);
        let state=await observe(editor),current=row(state,id);
        for(const rule of rules.filter(rule=>rule.formula.field===key))if(rule.formula.cases.some(branch=>branch.values.includes(row(before,id)[key]))&&rule.formula.manualValues.includes(choice.value))
          assert(blank(current[rule.target]),'A computed result is not retained as an invented manual value');
        const visibility=[];
        for(const field of columns.filter(field=>field.visibleWhen)) {
          const expected=documentDetailVisible(field,state.current,current);
          const observed=await editor.evaluate(({tableKey,key,id})=>{
            const table=document.getElementById(tableKey),head=[...table.querySelectorAll('thead th')].find(node=>[...node.querySelectorAll('[data-key]')].some(control=>control.dataset.key===key));
            const line=[...table.querySelectorAll('tbody tr[data-row]')].find(node=>node.dataset.row===id),cell=head&&line?.cells[head.cellIndex];
            return {present:!!cell,inactive:!!cell?.querySelector('[data-condition-inactive]'),text:cell?.textContent||''};
          },{tableKey:scope.tableKey,key:field.key,id});
          if(expected)assert(observed.present&&!observed.inactive,'Applicable field is displayed: '+field.label);
          else assert(!observed.present||observed.inactive,'Inapplicable field has no active value cell: '+field.label);
          visibility.push({field:field.key,expectedVisible:expected,...observed});
        }
        const applicable=columns.filter(field=>documentDetailVisible(field,state.current,current)),required=[];
        for(const field of applicable.filter(field=>field.required&&documentDetailWritable(field,current))) {
          if(numeric(field))await fill(field,id,'');
          if(blank(row(await observe(editor),id)[field.key]))required.push(field);
        }
        if(required.length) {
          const beforeSave=await observe(editor);await (await action(editor,'record-save')).click();
          const message=editor.locator('[data-ui="message"] .bip-message-content').filter({hasText:String(id)}).last();
          const summary=editor.locator('dialog[open][data-ui="modal"]').filter({has:editor.locator('.bip-validation-list')});
          let waitError=null;
          try {await message.waitFor({state:'visible',timeout:8000});if(required.length>1)await summary.waitFor({state:'visible',timeout:8000});}
          catch(error){waitError=error.message;}
          const afterSave=await observe(editor).catch(error=>({observationError:error.message}));
          const entries=await summary.locator('.bip-validation-list > li > button').allTextContents();
          const messages=await editor.locator('[data-ui="message"] .bip-message-content').allTextContents();
          const controls=await Promise.all(required.map(async field=>({field:field.key,...await input(field,id).evaluate(node=>{const control=node.closest('[data-ui=select]')?.querySelector('[data-action=select-open]')||node;return {tagName:node.tagName,type:node.type,value:node.value,invalid:node.getAttribute('aria-invalid'),controlTagName:control.tagName,controlInvalid:control.getAttribute('aria-invalid')};}).catch(error=>({observationError:error.message}))})));
          const rowNumber=details(beforeSave).findIndex(value=>value.id===id)+1;
          await write('conditional-required-'+(observations.length+1),{rowId:id,rowNumber,controller:key,value:choice.value,required:required.map(field=>({key:field.key,label:field.label,required:field.required,visibleWhen:field.visibleWhen})),beforeSave,afterSave,controls,messages,summaryEntries:entries,waitError});
          assert.equal(waitError,null,'Required error feedback is visible');
          assert.equal(afterSave.observationError,undefined,'Rejected-save state is readable');
          assert.deepEqual(afterSave.records,beforeSave.records,'Required errors cannot save formal records');
          assert.equal(afterSave.editing,true,'Required errors stay in the editor');
          assert.equal(afterSave.dirty,true,'Rejected required inputs remain unsaved');
          assert.equal(row(afterSave,id)[key],choice.value,'Rejected save retains the tested branch');
          for(const field of required) {
            const control=controls.find(value=>value.field===field.key);
            assert(blank(control.value),'Required control remains blank: '+field.label);
            assert.equal(control.invalid,'true','Required control is marked invalid: '+field.label);
            assert.equal(control.controlInvalid,'true','Visible required control is marked invalid: '+field.label);
            const matched=entries.length?entries.some(text=>{const parts=text.split(' · ');return parts[1]==='第 '+rowNumber+' 行'&&parts[2]===field.label&&!!parts[3];}):messages.some(text=>text.includes(String(id))&&text.includes(field.label));
            assert(matched,'Conditional required rejects blank: '+field.label);requiredTested.add(field.key);
          }
          if(await summary.count()) {await summary.locator('footer button[value="confirm"]').click();await summary.waitFor({state:'detached',timeout:8000});}
          await editor.waitForFunction(()=>!window.DeliveryUI?.businessBusy&&!document.body.inert,null,{timeout:8000});
          assert.deepEqual((await observe(editor)).records,beforeSave.records,'Closing validation errors cannot save formal records');
        }
        for(const field of applicable.filter(field=>field.key!==key&&documentDetailWritable(field,row(state,id)))) {
          if(field.options&&blank(row(await observe(editor),id)[field.key])){const choices=options(field);if(!choices.length)nc('REQUIRED_DECISION_OPTION_UNAVAILABLE',{field:field.key});await chooseDetailOption(field,id,choices[0].value);}
          else if(numeric(field)) {
            const scale=field.precision??2;if(!Number.isInteger(scale)||scale<0||scale>8)nc('DECISION_PRECISION_NOT_SUPPORTED',{field:field.key,scale});
            const witness=scale?'1.'+'1'.repeat(scale):'1';
            if(field.min!=null&&Number(witness)<Number(field.min)||field.max!=null&&Number(witness)>Number(field.max))nc('DECISION_VALUE_OUTSIDE_DECLARED_RANGE',{field:field.key});
            await fill(field,id,witness);
          }
        }
        state=await observe(editor);current=row(state,id);const calculations=[];
        for(const rule of rules.filter(rule=>rule.formula.field===key)) {
          const f=rule.formula,branch=f.cases.find(branch=>branch.values.includes(choice.value)),target=columns.find(field=>field.key===rule.target);
          if(branch) {
            const scale=f.scale,unit=10n**BigInt(scale);
            const coefficient=branch.terms.reduce((sum,key)=>{const [whole,fraction='']=String(current[key]).split('.');return sum+BigInt(whole)*unit+BigInt(fraction.padEnd(scale,'0'));},0n),digits=coefficient.toString().padStart(scale+1,'0'),expected=scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits;
            assert.equal(current[rule.target],expected,'Exact declared branch sum');
            const computed=fieldRow(id).locator('[data-computed-key='+quote(rule.target)+']');assert.equal(await computed.count(),1,'Automatic total has a read-only computed cell');
            assert.equal((await computed.innerText()).replaceAll(',',''),expected,'Automatic result is visible');
            calculations.push({target:rule.target,mode:'sum',terms:branch.terms,expected,actual:current[rule.target]});
          } else if(f.manualValues.includes(choice.value)) {
            const element=input(target,id);assert(await element.isEditable(),'Manual branch exposes an editable total');
            assert.equal(current[rule.target],await element.inputValue(),'Manual exact decimal is stored without binary coercion');
            calculations.push({target:rule.target,mode:'manual',actual:current[rule.target],editable:true});
          }
        }
        assert.deepEqual(otherRows(state,id),initialOthers,'A branch change does not alter other detail rows');
        observations.push({controller:key,value:choice.value,visibility,requiredRejected:required.map(field=>field.key),calculations});
      }
    }
    const required=columns.filter(field=>field.required&&field.visibleWhen?.operator==='in');
    await write('conditional-decision-cases',{rowId:id,observations,requiredTested:[...requiredTested]});
    const untested=required.filter(field=>!requiredTested.has(field.key));if(untested.length)nc('CONDITIONAL_REQUIRED_NOT_EXERCISED',{fields:untested.map(field=>field.key),observations});
    return observations;
  }

  async function run(id,fn,{always=false}={}) {
    if(id!=='document.boot' && !always && !bootReady){checks.push({id,status:'NOT_COVERED',at:now(),code:'BOOT_NOT_READY',details:{check:'document.boot'}});return;}
    if(fatal && !always) {checks.push({id,status:'NOT_COVERED',at:now(),code:'BLOCKED_BY_PREVIOUS_FAILURE',details:{check:fatal}});return;}
    try { const result=await fn();checks.push({id,status:'PASS',at:now(),details:result || {}}); }
    catch(error) {
      if(error instanceof Uncovered) checks.push({id,status:error.status,at:now(),code:error.code,details:error.details});
      else {
        checks.push({id,status:'FAIL',at:now(),error:{message:error.message,stack:error.stack}});
        fatal ||= id;
        if(page) try{await shot('failure-'+id.replaceAll('.','-'));}catch{}
      }
    }
  }
  try {
    const launched=await launchBrowser(engine);browser=launched.browser;
    report.environment={driver:'playwright-core',version:engine.version,channel:launched.channel,kernelVersion:launched.kernelVersion,viewport:{width:1440,height:960},offline:true};
    context=await browser.newContext({viewport:{width:1440,height:960},offline:true,serviceWorkers:'block'});
    context.on('request',request=>requests.push(request.url()));
    context.on('requestfailed',request=>requestFailures.push({url:request.url(),failure:request.failure()?.errorText}));
    const watch=opened=>{
      opened.setDefaultTimeout(8000);opened.setDefaultNavigationTimeout(15000);
      opened.on('pageerror',error=>pageErrors.push(error.message));
      opened.on('console',message=>{if(message.type()==='error')pageErrors.push(message.text());});
      opened.on('websocket',socket=>sockets.push(socket.url()));
    };
    page=await context.newPage();watch(page);
    await run('document.boot',async()=>{
      await page.goto(targetUrl,{waitUntil:'load'});
      const service=await showService(),serviceState=await observe(service);
      const emptyList=scope.list && Array.isArray(serviceState.records) && serviceState.records.length===0;
      if(emptyList) {
        const observed=await verifyEmptyDocumentListBoot(service,{pageKey:scope.list.key,entityKey:scope.entityKey,declaredRecords:scope.entity.records});
        if(!(scope.list.actions || []).includes('create')) nc('EMPTY_LIST_CREATE_NOT_DECLARED',{page:scope.list.key});
        await write('empty-list-boot',observed);
      }
      const detail=emptyList?service:await showDetail(page,service),first=await observe(detail);
      hasRecord=Array.isArray(first.records) && first.records.some(record=>record.id===first.current?.id);
      recordId=hasRecord?first.current.id:null;
      if(hasRecord) editor=await openEditor();
      else {
        if(!Array.isArray(first.records) || first.records.length) nc('NO_EXISTING_EDITABLE_RECORD');
        const created=await openEmptyDocumentEditor({detail,host:await findFrame(scope.hostKey),editKey:scope.edit.key,findEditor:key=>findFrame(key)});
        editor=created.editor;
        await write('empty-create-navigation',{before:created.before,after:created.after});
      }
      const declaredData=await editor.evaluate(()=>{
        const node=document.querySelector('#delivery-data');return {model:window.DeliveryUI?.model,boot:node?JSON.parse(node.textContent):null};
      });
      model=declaredData.model;initial=await observe(editor);
      report.initialBoot=declaredData.boot;header=(model.groups || []).flatMap(group=>group.fields || []);
      columns=scope.tableKey?(model.tables?.[scope.tableKey]?.columns || []):[];
      const missing=[];
      for(const field of header.filter(field=>field.required || (manifest.pageSpecs || []).find(p=>p.key===scope.edit.key)?.requiredFields?.includes(field.key)))
        if(blank(initial.current?.[field.key])) missing.push({field:field.key,scope:'header'});
      for(const record of details(initial) || []) for(const field of columns.filter(field=>field.required&&documentDetailVisible(field,initial.current,record)))
        if(blank(record[field.key])) missing.push({field:field.key,rowId:record.id,scope:'detail'});
      missingRequired=missing;
      coverage.fields=[...header.map(f=>({key:f.key,scope:'header',writable:writable(f)})),...columns.map(f=>({key:f.key,scope:'detail',writable:writable(f)}))];
      await write('initial-observation',initial);await shot('opened-document');bootReady=true;
      return {page:initial.key,recordId,hasRecord,entryMode:hasRecord?'edit-existing':'create-empty',missingRequired,initialRecordCount:initial.records?.length || 0};
    });
    await run('document.source-map',async()=>{
      if(!model || !initial) nc('DOCUMENT_MODEL_NOT_AVAILABLE');
      assert.equal(model.dataset,scope.entityKey,'Same declared entity');
      if(scope.edit.saveNavigation) {
        const target=typeof scope.edit.saveNavigation==='string'?scope.edit.saveNavigation:scope.edit.saveNavigation.target;
        assert.equal(model.saveNavigation,target,'Save landing matches the reviewed plan');
      }
      const plannedHeader=(scope.entity.fields || []).filter(f=>!scope.edit.fieldKeys || scope.edit.fieldKeys.includes(f.key));
      assert.deepEqual(header.map(f=>({key:f.key,label:f.label})),plannedHeader.map(f=>({key:f.key,label:f.label})),'Header names and order');
      const plannedColumns=scope.table?.columns || [];
      assert.deepEqual(columns.map(f=>({key:f.key,label:f.label})),plannedColumns.map(f=>({key:f.key,label:f.label})),'Detail names and order');
      let textSources=0,otherSources=0;
      for(const [actual,planned] of [...header.map((f,i)=>[f,plannedHeader[i]]),...columns.map((f,i)=>[f,plannedColumns[i]])]) {
        assert.deepEqual(actual.source,planned.source,'Field source preserved: '+actual.key);
        for(const key of ['type','control','precision','scale','percentage','required','readonly','readOnly','editable','disabled','options','reference','multiple','backfill','unit','unitSource','min','max','formula','visibleWhen','optionSource','default'])
          if(own(planned,key))subset(actual[key],planned[key],'Declared field contract: '+actual.key+'.'+key);
        if(planned.source?.kind==='text') {
          assertOriginalFieldDeclaration(requirement,planned,header.includes(actual)?'header':'detail');
          if(planned.sourceQuote) assert(requirement.includes(planned.sourceQuote),'Original rule quote is present independently: '+actual.key);
          textSources++;
        } else otherSources++;
      }
      const projected=report.initialBoot?.mock?.datasets?.[model.dataset]?.records;
      if(!Array.isArray(projected)) nc('SEALED_INITIAL_RECORDS_NOT_AVAILABLE');
      const projectionPolicy={header,columns,detailSource:scope.tab?.source,detailTotal:scope.entity.detailTotal};
      const canonicalProjection=assertInitialProjection(initial.records,projected,projectionPolicy,'Boot-projected initial records');
      if(own(scope.entity,'records')) assertInitialProjection(initial.records,scope.entity.records,projectionPolicy,'Explicit plan records');
      await write('declared-model',{header,columns,projectedRecords:projected,explicitPlanRecords:scope.entity.records ?? null});
      return {header:header.length,detail:columns.length,textSources,otherSources,initialProjectionMatched:true,canonicalProjection,explicitPlanRecordsChecked:own(scope.entity,'records'),rawBusinessCompletenessCertified:false};
    });
    await run('document.header-controls',async()=>{
      if(!hasRecord&&bootReady&&initial.records.length===0&&declared('create')&&declared('save')&&declared('add-row')&&scope.tab&&scope.tableKey){
        const identity=header.find(field=>field.key===scope.entity.identity&&writable(field)&&field.type==='text'&&!field.control&&!field.options);
        if(identity&&!missingRequired.some(item=>item.field!==identity.key)){
          const prior=await observe(editor);assert.deepEqual(prior.records,[]);
          const entry=input(identity,null);if(!await entry.isEditable())nc('EMPTY_CREATE_IDENTITY_NOT_EDITABLE');
          const value='QA-'+String(runId||Date.now()).slice(-20);
          if(!details(await observe(editor))?.length)await (await action(editor,'detail-row-add')).click();
          await fill(identity,null,value);
          const draft=await observe(editor),lines=details(draft);
          if(!Array.isArray(lines)||!lines.length)nc('EMPTY_CREATE_DETAIL_UNAVAILABLE');
          const missing=header.filter(field=>(field.required||field.requiredOnCreate)&&blank(headerEdits[field.key]??draft.current[field.key])).concat(columns.filter(field=>(field.required||field.requiredOnCreate)&&lines.some(line=>documentDetailVisible(field,draft.current,line)&&blank(line[field.key]))));
          if(missing.length)nc('REQUIRED_VALUES_NOT_PROVIDED',{fields:missing.map(field=>field.key)});
          assert.deepEqual(draft.records,[]);assert.equal(await entry.inputValue(),value);recordId=draft.current.id;
          const saved=await saveRecord({emptyCreate:true});
          assert.equal(saved.records.length,1);formalRecord=saved.record;formalRecords=saved.records;hasRecord=true;missingRequired=[];
          await reloadEditor();assert.deepEqual((await observe(editor)).current,formalRecord);
          report.testCreatedRecord={origin:'isolated-browser-visible-create',initialRecordCount:0,recordId};
          await write('empty-start-qa-record',{before:prior.records,after:saved.records,recordId});
        }
      }
      requiredReady();const tested=[],unavailable=[];
      for(const field of header.filter(writable)) {
        if(field.type==='checkbox') {
          const element=input(field);
          assert.equal(await element.count(),1,'Exactly one declared checkbox: '+field.key);
          assert.equal(await element.getAttribute('type'),'checkbox','Declared boolean uses the standard checkbox input');
          assert(await element.isVisible() && await element.isEnabled(),'Checkbox is actionable: '+field.key);
          const previous=await element.isChecked(),sequence=[!previous,previous,!previous];
          for(const checked of sequence){await element.setChecked(checked);assert.equal(await element.isChecked(),checked,'Both checkbox states are observable');}
          headerEdits[field.key]=sequence.at(-1);
          changes.push({field:field.key,rowId:null,input:sequence.at(-1)});
          checkboxCases.push({field:field.key,required:field.required===true});
          tested.push({field:field.key,type:'checkbox',required:field.required===true,previous,value:sequence.at(-1),sequence,bothStatesObserved:true});
          continue;
        }
        if(field.required || field.key===model.businessKeyPolicy?.field || field.control==='reference' || field.control==='period' || field.options || numeric(field)) continue;
        if(field.control==='temporal') {
          const start=editor.locator('[data-ui="document-temporal"]:has([data-temporal-value][name='+quote(field.key)+']) [data-temporal-input="0"]');
          if(await start.count()!==1 || !await start.isEditable()) {unavailable.push({field:field.key,reason:'TEMPORAL_INPUT_UNAVAILABLE'});continue;}
          const current=(await observe(editor)).current?.[field.key];
          const value=temporalWitness({temporal:field.temporal,value:current},{differentFrom:current});
          if(value===null) {unavailable.push({field:field.key,reason:'NO_VALID_TEMPORAL_ALTERNATIVE'});continue;}
          await fillTemporal(editor,{id:await start.getAttribute('id'),temporal:field.temporal},value);
          headerEdits[field.key]=structuredClone(value);
          changes.push({field:field.key,rowId:null,input:value});
          tested.push({field:field.key,type:'temporal',temporal:field.temporal,value});
          continue;
        }
        const element=input(field);
        if(await element.count()!==1 || !await element.isVisible() || !await element.isEditable()) continue;
        const type=await element.getAttribute('type'),tag=await element.evaluate(node=>node.tagName);
        let value;
        if(type==='date') {
          const old=await element.inputValue(),date=new Date((old || new Date().toISOString().slice(0,10))+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+1);
          value=date.toISOString().slice(0,10);const min=await element.getAttribute('min'),max=await element.getAttribute('max');
          if(min && value<min)value=min;if(max && value>max)value=max;
        } else if(tag==='TEXTAREA' || ['text','textarea','bigText'].includes(field.type)) {
          const max=Number(await element.getAttribute('maxlength'));value=('QA-'+String(runId || 'static')+'-'+field.key).slice(0,max>0?max:80);
        } else continue;
        await fill(field,null,value);assert.equal(await element.inputValue(),value);tested.push({field:field.key,type,value});
      }
      if(!tested.length || unavailable.length) nc('HEADER_CONTROL_COVERAGE_INCOMPLETE',{tested,unavailable});
      return {tested};
    });
    await run('document.reference-cancel-confirm',async()=>{
      const tested=[],unavailable=[];
      const sample=details(await observe(editor))?.[0];
      for(const [field,id] of [...header.map(f=>[f,null]),...columns.map(f=>[f,sample?.id])]) {
        if(!referenceControl(field)) continue;
        requiredReady();
        if(!writable(field)){unavailable.push({field:field.key,reason:'FIELD_NOT_WRITABLE'});continue;}
        if(id===undefined){unavailable.push({field:field.key,reason:'NO_DETAIL_ROW'});continue;}
        const before=await observe(editor),enabled=options(field),previous=recordValue(before,field,id),multiple=multipleReference(field);
        const witness=referenceWitness(field,previous);
        if(!witness){unavailable.push({field:field.key,reason:'NO_ALTERNATIVE_OPTION'});continue;}
        const {option:chosen,expected}=witness;
        const dismissed=await pick(field,id,chosen.value,true);assert.deepEqual(await observe(editor),before,'Dismissing does not commit any state');
        const interaction=await pick(field,id,chosen.value),after=await observe(editor),actual=recordValue(after,field,id);
        if(multiple) assert.deepEqual([...actual].sort(),[...expected].sort(),'Declared multi-reference strategy preserves prior selections and adds the witness');
        else assert.equal(actual,expected,'Stable code committed');
        assert.deepEqual(after.records,before.records,'Reference selection does not save formal records');
        if(id!==null)assert.deepEqual(otherRows(after,id),otherRows(before,id),'Other detail rows unchanged');
        tested.push({field:field.key,rowId:id,value:String(chosen.value),label:chosen.label,previous,expected,actual,interaction,dismissed,searchRequired:referenceSearchExpected(field),searchVerified:interaction.searched===true&&dismissed.searched===true,searchCancelConfirm:interaction.control==='dialog'&&interaction.searched===true&&dismissed.searched===true,selectionWorkflow:{control:interaction.control,cancelAction:dismissed.cancelAction,commitAction:interaction.commitAction,cancelAfterSelection:dismissed.cancelAfterSelection},sameLabelCollisionPresent:enabled.some(o=>String(o.value)!==String(chosen.value) && o.label===chosen.label)});
      }
      assertDocumentReferenceCoverage(header,columns,tested,unavailable);
      assert(tested.every(item=>!item.searchRequired||item.searchVerified),'Every required reference search must have real search and dismissal evidence');
      return {tested,scope:'Declared reference/period controls only. Select dismisses without a selection and commits on choice; dialog cancellation is tested after a draft selection. This is not certification of an external frozen gate.'};
    });
    await run('document.detail-backfill',async()=>{
      detailReady();const state=await observe(editor),rows=details(state);
      const refs=columns.filter(f=>writable(f) && f.control==='reference' && f.backfill?.length);
      if(!refs.length) na('NO_DETAIL_BACKFILL_DECLARED',{scope:'Declared behavior only; raw requirement completeness is not certified here.'});
      if(!Array.isArray(rows) || rows.length<2) nc('BACKFILL_NEEDS_TWO_EXISTING_ROWS');
      const id=rows[0].id,tested=[],uncovered=[];
      for(const field of refs) {
        const targets=field.backfill.map(rule=>({rule,field:columns.find(f=>f.key===rule.to)}));
        if(targets.some(t=>!t.field)) throw new Error('Backfill target is outside declared detail table');
        const mapped=options(field).filter(o=>targets.every(t=>own(o.data,t.rule.from)));
        if(mapped.length<2){uncovered.push({field:field.key,reason:'TWO_MAPPED_OPTIONS_REQUIRED'});continue;}
        const others=otherRows(await observe(editor),id);
        for(const choice of mapped.slice(0,2)) {
          await pick(field,id,choice.value);
          for(const targetField of targets) {
            const adopt=editor.locator('[data-action=document-use-default][data-document-field='+quote(targetField.field.key)+'][data-document-row='+quote(id)+']:visible');
            if(targetField.rule.policy!=='always' && await adopt.count()===1)await adopt.click();
            assert.deepEqual(row(await observe(editor),id)[targetField.field.key],choice.data[targetField.rule.from],'Declared backfill value');
          }
          assert.deepEqual(otherRows(await observe(editor),id),others,'Backfill does not alter other rows');
        }
        const absent=options(field).find(o=>targets.some(t=>!own(o.data,t.rule.from)));
        if(absent) {
          await pick(field,id,absent.value);
          for(const targetField of targets.filter(t=>!own(absent.data,t.rule.from))) {
            const actual=row(await observe(editor),id);
            assert(blank(actual[targetField.field.key]),'Unmapped automatic value cleared');
            assert.equal(JSON.parse(actual.prototypeFieldState || '{}')[targetField.field.key]?.kind,'missing');
            assert(await fieldRow(id).locator('.bip-document-hint:visible').count()>0,'Missing mapping is visible');
          }
          assert.deepEqual(otherRows(await observe(editor),id),others);
          await pick(field,id,mapped[0].value);
        }
        const manual=targets.find(t=>writable(t.field) && numeric(t.field) && t.rule.policy!=='always' && !t.field.required);
        let manualExercised=false,manualSelection=null,sameValueRecheck=null;
        if(manual) {
          const currentValue=row(await observe(editor),id)[field.key];
          const currentChoice=mapped.find(option=>String(option.value)===String(currentValue));
          const nextChoice=mapped.find(option=>String(option.value)!==String(currentValue));
          assert(currentChoice && nextChoice,'Manual backfill needs a selected mapped option and a different mapped option');
          const displayFactor=manual.field.percentage?.storage==='ratio'?100:1;
          const old=Number(currentChoice.data[manual.rule.from]),value=String(Number(((Number.isFinite(old)?old:0)*displayFactor+1).toFixed(manual.field.percentage?.decimals ?? Math.min(manual.field.precision ?? 2,4))));
          await fill(manual.field,id,value);const expected=Number(value)/displayFactor;
          assert.equal(row(await observe(editor),id)[manual.field.key],expected);
          const adopt=editor.locator('[data-action=document-use-default][data-document-field='+quote(manual.field.key)+'][data-document-row='+quote(id)+']:visible');
          assert.equal(await adopt.count(),0,'Manual edit alone does not offer a new default');
          // Immediate-choice Select is idempotent for an already selected value.
          // Dialog confirmation has its own commit contract; do not conflate it.
          if(field.reference?.kind==='list') {
            const beforeSame=row(await observe(editor),id);
            await pick(field,id,currentValue);
            assert.deepEqual(row(await observe(editor),id),beforeSame,'Same-value selection leaves the row unchanged');
            assert.equal(await adopt.count(),0,'Same-value selection does not offer a new default');
            sameValueRecheck={value:String(currentValue),rowUnchanged:true,newSuggestionCount:0};
          }
          await pick(field,id,nextChoice.value);
          const changed=row(await observe(editor),id);
          assert.equal(String(changed[field.key]),String(nextChoice.value),'A different reference option was actually selected');
          assert.equal(changed[manual.field.key],expected,'Manual value retained');
          assert.equal(await adopt.count(),1,'Explicit adoption offered');await adopt.click();
          assert.deepEqual(row(await observe(editor),id)[manual.field.key],nextChoice.data[manual.rule.from]);
          manualSelection={previousValue:String(currentValue),selectedValue:String(nextChoice.value),manualValue:expected,adoptedValue:nextChoice.data[manual.rule.from]};
          manualExercised=true;
        }
        assert.deepEqual(otherRows(await observe(editor),id),others);
        tested.push({field:field.key,rowId:id,optionValues:mapped.slice(0,2).map(o=>o.value),targets:targets.map(t=>t.field.key),unmappedOptionExercised:Boolean(absent),manualAndAdoptExercised:manualExercised,manualSelection,sameValueRecheck,otherRowsUnchanged:true});
      }
      if(uncovered.length || !tested.length) nc('BACKFILL_COVERAGE_INCOMPLETE',{tested,uncovered});
      return {tested};
    });
    await run('document.numeric',async()=>{
      detailReady();const first=details(await observe(editor))?.[0];if(!first)nc('NO_DETAIL_NUMERIC_SAMPLE');
      const conditionalCases=await decisionCases(first.id),tested=[],skipped=[];
      for(const field of columns.filter(f=>writable(f) && numeric(f))) {
        if(!await numericContext(field,first.id)){skipped.push({field:field.key,reason:'NO_SUPPORTED_APPLICABLE_NUMERIC_CONTEXT'});continue;}
        const percentage=field.percentage;
        if(percentage && (!['ratio','percent'].includes(percentage.storage) || !Number.isSafeInteger(percentage.decimals) || percentage.decimals<0 || percentage.decimals>8)){skipped.push({field:field.key,reason:'NO_SUPPORTED_EXPLICIT_PERCENTAGE_FORMAT'});continue;}
        const precision=field.precision??(field.type==='money'?field.scale:undefined);
        if(!Number.isSafeInteger(precision) || precision<0 || precision>8){skipped.push({field:field.key,reason:'NO_BOUNDED_DECLARED_PRECISION'});continue;}
        const element=input(field,first.id);
        if(await element.count()!==1 || !await element.isEditable()){skipped.push({field:field.key,reason:'NO_EDITABLE_NUMERIC_CONTROL'});continue;}
        const before=await observe(editor),factor=percentage?.storage==='ratio'?100:1,inputPrecision=precision-(factor===100?2:0);
        const decimals=Math.min(percentage?.decimals ?? 2,Math.max(0,inputPrecision),2);
        const invalid=inputPrecision<0?String(10**(-inputPrecision-1)):'1.'+'0'.repeat(inputPrecision)+'1';
        const valid=inputPrecision<0?String(10**(-inputPrecision)):decimals?'1.'+'2'.repeat(decimals):'1';
        const expected=Number((Number(valid)/factor).toPrecision(15)),invalidStored=Number((Number(invalid)/factor).toPrecision(15));
        if([expected,invalidStored].some(value=>(field.min!=null && value<Number(field.min)) || (field.max!=null && value>Number(field.max)))){skipped.push({field:field.key,reason:'DECLARED_RANGE_REQUIRES_SEPARATE_VALUE_CASE'});continue;}
        await fill(field,first.id,invalid);assert.equal(await element.getAttribute('aria-invalid'),'true','Precision rejected');
        await (await action(editor,'record-save')).click();
        await editor.locator('[data-ui="message"] .bip-message-content').filter({hasText:String(first.id)}).filter({hasText:field.label}).last().waitFor({state:'visible',timeout:8000});
        await editor.waitForFunction(()=>!window.DeliveryUI?.businessBusy && !document.body.inert && document.body.getAttribute('aria-busy')!=='true',null,{timeout:8000});
        assert.deepEqual((await observe(editor)).records,before.records,'Invalid value cannot save');
        assert.equal((await observe(editor)).editing,true,'Invalid save stays in the editor');
        await fill(field,first.id,valid);assert.notEqual(await element.getAttribute('aria-invalid'),'true');
        assert.equal(row(await observe(editor),first.id)[field.key],storedNumber(field,expected),'Declared numeric storage conversion');
        if(percentage){assert.equal(await element.inputValue(),valid);assert.equal((await element.locator('xpath=..').locator('.bip-document-unit').innerText()).trim(),'%');percentageCases.push({field:field.key,rowId:first.id,storage:percentage.storage,decimals:percentage.decimals,input:valid,storedValue:expected});}
        let zeroAndEmpty=false;
        if(!field.required && !(Number(field.min)>0)) {
          await fill(field,first.id,'0');assert.equal(row(await observe(editor),first.id)[field.key],storedNumber(field,0));
          await fill(field,first.id,'');assert.equal(row(await observe(editor),first.id)[field.key],'');zeroAndEmpty=true;
          await fill(field,first.id,valid);
        }
        assert.deepEqual(otherRows(await observe(editor),first.id),otherRows(before,first.id));
        if(zeroAndEmpty)zeroEmptyCases.push({field:field.key,rowId:first.id,storage:exactDecimalInput(field)?'decimal-string':percentage?.storage || 'number'});
        tested.push({field:field.key,precision,storage:percentage?.storage || 'number',displayDecimals:percentage?.decimals ?? null,invalidInput:invalid,invalidSaveRejected:true,validInput:valid,validValue:storedNumber(field,expected),zeroAndEmpty,zeroAndEmptyScope:'input-state; persisted results are reported only by document.save-reload',otherRowsUnchanged:true});
      }
      if(!tested.length) nc('NO_APPLICABLE_NUMERIC_FIELD',{skipped});
      if(skipped.length)nc('NUMERIC_COVERAGE_INCOMPLETE',{tested,skipped});
      return {tested,skipped,conditionalCases};
    });
    await run('document.detail-rows',async()=>{
      detailReady();
      const policy=documentRowActionPolicy(requirement,{planActions:scope.edit.actions,modelActions:model.requiredActions,pageTitles:[plan.title,scope.edit.title,scope.detail.title]});
      const prohibited=['add-row','delete-row'].filter(action=>policy.actions[action].status==='PROHIBITED');
      const verified=prohibited.length?await verifyForbiddenDocumentRowActions(editor,{actions:prohibited,tableKey:scope.tableKey,detailSource:scope.tab.source}):null;
      if(verified)await write('forbidden-detail-row-actions',{policy,verified});
      if(prohibited.length===2)na('ROW_ACTIONS_EXPLICITLY_FORBIDDEN_VERIFIED',{policy,verified});
      if(!declared('add-row') || !declared('delete-row'))nc('ROW_ADD_DELETE_NOT_DECLARED',{policy,verified});
      const before=structuredClone(details(await observe(editor)) || []);
      await (await action(editor,'detail-row-add')).click();const after=details(await observe(editor));
      assert.equal(after.length,before.length+1);
      const added=after.filter(value=>!before.some(old=>old.id===value.id));assert.equal(added.length,1);assert(typeof added[0].id==='string' && added[0].id);
      assert.deepEqual(after.filter(value=>value.id!==added[0].id),before);
      for(const field of columns.filter(writable)) {
        if(own(scope.table.defaultRow || {},field.key))assert.deepEqual(added[0][field.key],scope.table.defaultRow[field.key]);
        else if(own(field,'default'))assert.deepEqual(added[0][field.key],field.default);
        else assert(blank(added[0][field.key]),'New row does not clone unrelated values');
      }
      await deleteRow(added[0].id);assert.deepEqual(details(await observe(editor)),before);
      return {addedId:added[0].id,originalRowIds:before.map(value=>value.id),originalRowsUnchanged:true};
    });
    await run('document.save-reload',async()=>{
      requiredReady();if(!declared('save'))nc('SAVE_NOT_DECLARED');
      if(!changes.length)nc('NO_REAL_MUTATION_EXERCISED');
      const saved=await saveRecord();formalRecord=saved.record;formalRecords=saved.records;
      await write('saved-formal-record',formalRecord);await shot('saved-record');
      await reloadEditor();
      const actual=await observe(editor);assert.deepEqual(actual.current,formalRecord);assert.deepEqual(actual.records,formalRecords);
      const percentageReload=[];
      for(const item of percentageCases){const field=columns.find(value=>value.key===item.field),factor=item.storage==='ratio'?100:1,display=String(Number((item.storedValue*factor).toFixed(item.decimals)));assert.equal(row(actual,item.rowId)[item.field],item.storedValue);assert.equal(await input(field,item.rowId).inputValue(),display,'Declared percentage display after reload');percentageReload.push({...item,display,storedAndDisplayedAfterReload:true});}
      await write('reloaded-formal-state',actual);
      const checkboxPersistence=[];
      if(checkboxCases.length)for(const value of [false,true]){
        for(const item of checkboxCases){
          const field=header.find(candidate=>candidate.key===item.field),element=input(field);
          assert.equal(await element.getAttribute('type'),'checkbox');
          await element.setChecked(value);assert.equal(await element.isChecked(),value);
          headerEdits[field.key]=value;changes.push({field:field.key,rowId:null,input:value});
        }
        const stored=await saveRecord();formalRecord=stored.record;formalRecords=stored.records;
        await reloadEditor();
        const reopened=await observe(editor);assert.deepEqual(reopened.current,formalRecord);assert.deepEqual(reopened.records,formalRecords);
        for(const item of checkboxCases){const field=header.find(candidate=>candidate.key===item.field);assert.equal(reopened.current[item.field],value,'Exact persisted boolean, including false');assert.equal(await input(field).isChecked(),value,'Checkbox state after real reload');}
        await write('checkbox-'+value+'-reloaded-formal-state',reopened);
        checkboxPersistence.push({value,fields:structuredClone(checkboxCases),exactBoolean:true,otherRecordsUnchanged:true,normalUiReopen:true,savedTargetState:stored.targetState});
      }
      const zeroEmptyPersistence=[],notExercised=columns.filter(field=>writable(field) && numeric(field) && !zeroEmptyCases.some(item=>item.field===field.key)).map(field=>({field:field.key,reason:field.required?'REQUIRED_FIELD':Number(field.min)>0?'ZERO_OUTSIDE_DECLARED_RANGE':'NUMERIC_CASE_NOT_COMPLETED'}));
      if(zeroEmptyCases.length)for(const [phase,value] of [['zero',0],['empty','']]){
        const before=await observe(editor),ids=new Set(zeroEmptyCases.map(item=>item.rowId));
        let phaseCases=zeroEmptyCases;
        for(const item of zeroEmptyCases){const field=columns.find(candidate=>candidate.key===item.field);if(!await numericContext(field,item.rowId))nc('ZERO_EMPTY_CONTEXT_UNAVAILABLE',{field:field.key});await fill(field,item.rowId,value);assert.equal(row(await observe(editor),item.rowId)[item.field],storedNumber(field,value),'Exact '+phase+' input state');}
        assert.deepEqual((details(await observe(editor)) || []).filter(item=>!ids.has(item.id)),(details(before) || []).filter(item=>!ids.has(item.id)),'Other detail rows unchanged before '+phase+' save');
        if(phase==='empty') {
          const operands=zeroEmptyCases.filter(item=>(model.experimentalFormulaRules||[]).some(rule=>rule.source===scope.tab?.source&&rule.formula?.op==='multiply'&&rule.formula.factors.includes(item.field)));
          if(operands.length) {
            await (await action(editor,'record-save')).click();
            await editor.locator('[data-ui="message"] .bip-message-content').filter({hasText:'公式计算失败'}).last().waitFor({state:'visible',timeout:8000});
            await editor.waitForFunction(()=>!window.DeliveryUI?.businessBusy && !document.body.inert,null,{timeout:8000});
            const rejected=await observe(editor);
            assert.equal(rejected.editing,true,'Empty formula operands stay in the editor');
            assert.deepEqual(rejected.records,formalRecords,'Empty formula operands cannot alter formal records');
            for(const item of operands)assert.equal(row(rejected,item.rowId)[item.field],'','Empty operand is not coerced to zero');
            await write('empty-formula-rejected',rejected);
            zeroEmptyPersistence.push({phase:'empty-formula-rejected',fields:structuredClone(operands),saved:false,rejectedByDeclaredFormula:true,formalUnchanged:true,emptyNotCoercedToZero:true});
            for(const item of operands)await fill(columns.find(field=>field.key===item.field),item.rowId,row(before,item.rowId)[item.field]);
            phaseCases=zeroEmptyCases.filter(item=>!operands.includes(item));
            if(!phaseCases.length) {
              await reloadEditor();
              const restored=await observe(editor);assert.deepEqual(restored.current,formalRecord);assert.deepEqual(restored.records,formalRecords);
              continue;
            }
          }
        }
        const stored=await saveRecord();formalRecord=stored.record;formalRecords=stored.records;
        await reloadEditor();
        const reopened=await observe(editor);assert.deepEqual(reopened.current,formalRecord,'Exact '+phase+' record after reopen');assert.deepEqual(reopened.records,formalRecords,'All formal records after '+phase+' reopen');
        for(const item of phaseCases){
          const field=columns.find(candidate=>candidate.key===item.field);
          assert.equal(row(reopened,item.rowId)[item.field],persistedNumber(field,value),'Persisted '+phase+' is not coerced');
          const paddedZero=value===0&&field.type==='money'&&!field.percentage&&(field.precision??field.scale)===2;
          assert.equal(await input(field,item.rowId).inputValue(),field.formula?.op==='case-sum'?String(persistedNumber(field,value)):paddedZero?'0.00':String(value),'Reopened '+phase+' input');
        }
        await write(phase+'-reloaded-formal-state',reopened);
        zeroEmptyPersistence.push({phase,value,at:now(),fields:structuredClone(phaseCases),savedTargetState:stored.targetState,exactRecord:true,otherRowsUnchanged:true,normalUiReopen:true});
      }
      return {recordId,changes:structuredClone(changes),savedTargetState:saved.targetState,percentageReload,checkboxPersistence,zeroEmptyPersistence,zeroEmptyNotExercised:notExercised,exactRecord:true,otherRecordsUnchanged:true,noDuplicateRecords:true,normalUiReopen:true};
    });
    await run('document.draft-isolation',async()=>{
      requiredReady();requireDocumentSaveReload(checks,editor);if(!formalRecord)nc('FORMAL_SAVE_NOT_VERIFIED');
      if(!declared('save') && !declared('save-next'))nc('DRAFT_EDITOR_SAVE_NOT_DECLARED');
      // The standard edit template declares drafts through its save capability; the visible controls must also exist.
      await action(editor,'draft-save');await action(editor,'draft-open');
      const candidate=columns.find(f=>writable(f) && numeric(f) && !f.percentage && !f.required),first=details(await observe(editor))?.[0];
      if(!candidate || !first)nc('NO_OPTIONAL_MUTABLE_DRAFT_FIELD');
      const previous=Number(first[candidate.key]),value=String(Number.isFinite(previous)?Math.floor(previous)+1:1);
      if((candidate.min!=null && Number(value)<Number(candidate.min)) || (candidate.max!=null && Number(value)>Number(candidate.max)))nc('DRAFT_FIELD_RANGE_NOT_EXERCISED',{field:candidate.key});
      if(!await numericContext(candidate,first.id))nc('DRAFT_CONDITIONAL_FIELD_NOT_APPLICABLE',{field:candidate.key});
      await fill(candidate,first.id,value);const expected=structuredClone((await observe(editor)).current);
      assert.notDeepEqual(expected,formalRecord,'Draft must contain a real unsaved edit');
      const name='StaticQA-'+String(runId || Date.now()).replace(/[^a-z0-9]/gi,'').slice(-24);
      await (await action(editor,'draft-save')).click();
      let dialog=editor.locator('dialog[open]').filter({hasText:'保存草稿'});
      await dialog.getByLabel('草稿名称',{exact:true}).fill(name);await dialog.getByRole('button',{name:'保存',exact:true}).click();await dialog.waitFor({state:'detached'});
      assert.deepEqual((await observe(editor)).records,formalRecords,'Saving a draft does not save formal records');
      await reloadEditor();assert.deepEqual((await observe(editor)).current,formalRecord);
      await (await action(editor,'draft-open')).click();dialog=editor.locator('dialog[open]').filter({hasText:'草稿箱'});
      const select=dialog.getByLabel('选择草稿',{exact:true}),matches=(await select.locator('option').evaluateAll(nodes=>nodes.map(n=>({value:n.value,label:n.textContent})))).filter(o=>o.label.includes(name));
      assert.equal(matches.length,1);await select.selectOption(matches[0].value);await dialog.getByRole('button',{name:'恢复',exact:true}).click();await dialog.waitFor({state:'detached'});
      editor=await findFrame(scope.edit.key,{id:recordId});assert.deepEqual((await observe(editor)).current,expected);assert.deepEqual((await observe(editor)).records,formalRecords);
      const second=await context.newPage();watch(second);
      try {await second.goto(targetUrl,{waitUntil:'load'});const detail=await showDetail(second);assert.deepEqual((await observe(detail)).current,formalRecord);}
      finally {await second.close();}
      await write('restored-draft-state',await observe(editor));await shot('restored-draft');
      return {draftName:name,restoredExact:true,formalUnchanged:true,secondRealPageFormalUnchanged:true};
    });
    await run('document.explicit-empty',async()=>{
      detailReady();requireDocumentSaveReload(checks,editor);if(!formalRecord)nc('FORMAL_SAVE_NOT_VERIFIED');
      const policy=documentRowActionPolicy(requirement,{planActions:scope.edit.actions,modelActions:model.requiredActions,pageTitles:[plan.title,scope.edit.title,scope.detail.title]});
      if(policy.actions['delete-row'].status==='PROHIBITED'){
        const verified=await verifyForbiddenDocumentRowActions(editor,{actions:['delete-row'],tableKey:scope.tableKey,detailSource:scope.tab.source});
        await write('forbidden-explicit-empty',{policy,verified});
        na('EMPTY_DETAILS_DELETE_EXPLICITLY_FORBIDDEN_VERIFIED',{policy,verified});
      }
      if(!declared('delete-row'))nc('ROW_DELETE_NOT_DECLARED',{policy});
      if(scope.table.required || scope.table.minRows>0 || scope.tab.minRows>0)nc('EMPTY_DETAILS_FORBIDDEN_BY_DECLARATION');
      const before=details(await observe(editor)) || [];
      if(!before.length)nc('NO_ROWS_TO_CLEAR');
      if(before.length>12)nc('EMPTY_DETAIL_PROBE_ROW_LIMIT',{actual:before.length,limit:12});
      for(const record of before)await deleteRow(record.id);
      assert.deepEqual(details(await observe(editor)),[]);
      const saved=await saveRecord();assert.deepEqual(saved.record.details[scope.tab.source],[]);
      await reloadEditor();
      const actual=await observe(editor);assert.deepEqual(actual.current,saved.record);assert.deepEqual(actual.records,saved.records);assert.deepEqual(details(actual),[]);
      await write('explicit-empty-reloaded',actual);await shot('explicit-empty-reloaded');
      return {removedIds:before.map(value=>value.id),savedTargetState:saved.targetState,rowsAfterReload:0,normalUiReopen:true,noDemoRecreation:true};
    });
    await run('offline.integrity',async()=>{
      assert.deepEqual(pageErrors,[],'No browser errors');assert.deepEqual(sockets,[],'No WebSockets');
      assert.deepEqual(requests.filter(value=>/^https?:|^wss?:/i.test(value)),[],'No network requests');
      assert.deepEqual(requestFailures,[],'No failed resource requests');
      assert(requests.filter(value=>value.startsWith('file:')).every(value=>value===targetUrl),'No sibling file dependencies');
      assert.deepEqual(await fs.readdir(single),['prototype.html']);
      assert.equal(sha(await fs.readFile(target)),bindings.html.sha256);assert.equal(sha(await fs.readFile(htmlFile)),bindings.html.sha256);
      return {singleFile:true,networkRequests:0,webSockets:0,browserErrors:0,failedRequests:0,sourceHtmlUnchanged:true};
    },{always:true});
  } finally {
    try{await context?.close();}catch(error){cleanupErrors.push(error.message);}
    try{if(browser){await browser.close();browserClosed=true;}}catch(error){cleanupErrors.push(error.message);}
  }
  assert.deepEqual(checks.map(check=>check.id),STATIC_DOCUMENT_CHECKS,'All canonical checks accounted for');
  delete report.initialBoot;
  coverage.notCovered=checks.filter(check=>check.status==='NOT_COVERED').map(check=>({id:check.id,code:check.code,details:check.details}));
  report.status=checks.some(check=>check.status==='FAIL') || cleanupErrors.length?'FAIL':checks.some(check=>check.status==='NOT_COVERED')?'NOT_COVERED':'PASS';
  return {...report,finishedAt:now(),elapsedMs:Date.now()-start,cleanupErrors,browserClosed,requestCount:requests.length};
}
