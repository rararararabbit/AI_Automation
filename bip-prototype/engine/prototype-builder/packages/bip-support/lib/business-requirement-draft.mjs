import {operationScopeQuestion} from './operation-scope-question.mjs';
import crypto from 'node:crypto';

export const DRAFT_SCHEMA='prototype-builder.business-requirement-draft/v1';
const kinds=new Set(['entity','field','relation','rule','permission','workflow','query','dataset','exclusion','intent']);
const states=new Set(['stated','unknown','conflict','suggestion']);
const datasetKinds=new Set(['initial','example','dictionary','default','explicit-empty','absent']);
const requiredFactKeys=['key','kind','text','state'];
const optionalFactKeys=['anchors','dependsOn','value','blocking'];
const factKeys=[...requiredFactKeys,...optionalFactKeys];
const datasetValueKeys=['category','records'];
const keyPattern=/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u;
export const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const idFor=key=>'fact-'+sha(key).slice(0,20);
export function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
const assert=(ok,code,message)=>{if(!ok)throw Object.assign(new Error(code+': '+message),{code});};
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const nonempty=x=>typeof x==='string'&&x.trim();
const only=(obj,keys,code)=>assert(plain(obj)&&Object.keys(obj).every(k=>keys.includes(k)),code,'unexpected field or non-object');
const keyValid=x=>typeof x==='string'&&x.length<=120&&keyPattern.test(x);
const shaValid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/u.test(x);

export function makeSource({id,text,original,normalized,parser}){
 assert(keyValid(id)&&typeof text==='string'&&nonempty(text),'DRAFT_SOURCE_INVALID','source id and nonempty text required');
 assert(plain(original)&&nonempty(original.path)&&shaValid(original.sha256)&&Number.isSafeInteger(original.bytes)&&original.bytes>0,'DRAFT_SOURCE_INVALID','original byte identity required');
 const bytes=Buffer.from(text);
 const textSha256=sha(bytes);
 if(normalized){
  assert(plain(normalized)&&nonempty(normalized.path)&&shaValid(normalized.sha256)&&normalized.sha256===textSha256&&normalized.bytes===bytes.length,'DRAFT_SOURCE_CHANGED','normalized bytes do not match');
 }else assert(original.sha256===textSha256&&original.bytes===bytes.length,'DRAFT_SOURCE_CHANGED','raw input bytes do not match');
 if(parser){
  assert(normalized&&shaValid(parser.sha256)&&parser.normalizedTextSha256===textSha256&&Array.isArray(parser.sourceMap),'DRAFT_SOURCE_CHANGED','parsed source location evidence is not bound to this text');
 }
 return {id,original,normalized:normalized||null,parser:parser||null,textSha256,text};
}
function verifySources(sources){
 assert(Array.isArray(sources)&&sources.length>0&&sources.length<=32,'DRAFT_SOURCE_INVALID','1–32 sources required');
 const result=new Map();
 for(const record of sources){
  const s=makeSource(record);
  assert(s.textSha256===record.textSha256&&!result.has(s.id),'DRAFT_SOURCE_CHANGED','duplicate ID or changed text: '+s.id);
  result.set(s.id,s);
 }
 return result;
}
function metadata(source){
 return {id:source.id,original:source.original,normalized:source.normalized,parserSha256:source.parser?.sha256??null,textSha256:source.textSha256};
}
export function sourceLineInventory(source){
 const lines=[];let startByte=0;
 for(const [index,part] of source.text.split('\n').entries()){
  const line=part.endsWith('\r')?part.slice(0,-1):part;
  lines.push({line:index+1,startByte,endByte:startByte+Buffer.byteLength(line),text:line});
  startByte+=Buffer.byteLength(part)+1;
 }
 return lines;
}
function locate(anchor,sources,inventories){
 only(anchor,['source','line','quote','occurrence'],'DRAFT_ANCHOR_INVALID');
 const source=sources.get(anchor.source),line=inventories.get(anchor.source)?.[anchor.line-1];
 assert(source&&Number.isSafeInteger(anchor.line)&&line&&nonempty(anchor.quote)&&!/[\r\n]/u.test(anchor.quote),'DRAFT_ANCHOR_INVALID','use an exact quote from one known source line');
 const offsets=[];
 for(let i=line.text.indexOf(anchor.quote);i>=0;i=line.text.indexOf(anchor.quote,i+1))offsets.push(i);
 const occurrence=anchor.occurrence;
 assert(occurrence===undefined?offsets.length===1:Number.isSafeInteger(occurrence)&&occurrence>=1&&occurrence<=offsets.length,'DRAFT_ANCHOR_INVALID','quote is missing or ambiguous; specify exact line and occurrence');
 const startByte=line.startByte+Buffer.byteLength(line.text.slice(0,offsets[(occurrence??1)-1]));
 const endByte=startByte+Buffer.byteLength(anchor.quote);
 let origin=null;
 if(source.parser){
  const bytes=Buffer.from(source.text);
  const start=bytes.subarray(0,startByte).toString().length,end=start+anchor.quote.length;
  const matches=source.parser.sourceMap.filter(r=>r.evidenceId&&r.start<=start&&r.end>=end&&r.source?.documentSha256===source.original.sha256);
  const exact=matches.find(r=>r.start===start&&r.end===end)||matches[0];
  assert(exact,'DRAFT_ANCHOR_INVALID','normalized Office/HTML quote crosses or lacks one original source span');
  origin={evidenceId:exact.evidenceId,...Object.fromEntries(['kind','documentSha256','part','table','row','cell','cellSha256','paragraph','sheet','address','range'].filter(k=>Object.hasOwn(exact.source,k)).map(k=>[k,exact.source[k]]))};
 }
 return {...anchor,startByte,endByte,sourceSha256:source.textSha256,...(origin?{origin}:{})};
}
function dataset(fact){
 if(fact.kind!=='dataset')return;
 const v=fact.value;
 assert(plain(v),'DRAFT_DATASET_INVALID','dataset '+fact.key+' requires facts[].value with an explicit category, including unknown or absent facts');
 assert(Object.keys(v).every(k=>datasetValueKeys.includes(k)),'DRAFT_DATASET_INVALID','dataset '+fact.key+' value accepts only '+datasetValueKeys.join(', '));
 assert(datasetKinds.has(v.category),'DRAFT_DATASET_INVALID','classify records as initial, example, dictionary, default, explicit-empty or absent');
 if(v.category==='explicit-empty')assert(Array.isArray(v.records)&&v.records.length===0,'DRAFT_DATASET_INVALID','explicit-empty must have exactly []');
 if(v.category==='absent')assert(!Object.hasOwn(v,'records'),'DRAFT_DATASET_INVALID','absent must not provide invented records');
 if(v.category==='initial'){
  assert(Array.isArray(v.records)&&v.records.length>0,'DRAFT_DATASET_INVALID','initial records require a nonempty explicit array');
  const ids=new Set();
  for(const row of v.records){assert(plain(row)&&nonempty(row.id)&&!ids.has(row.id),'DRAFT_DATASET_INVALID','initial record IDs must be nonempty and distinct');ids.add(row.id);}
 }
}
function normalizeFact(fact,sources,inventories){
 only(fact,factKeys,'DRAFT_FACT_INVALID');
 assert(keyValid(fact.key),'DRAFT_FACT_INVALID','INVALID_FACT_KEY: use a lowercase stable key');
 assert(kinds.has(fact.kind),'DRAFT_FACT_INVALID','INVALID_FACT_KIND: use one of '+[...kinds].join(', '));
 assert(states.has(fact.state),'DRAFT_FACT_INVALID','INVALID_FACT_STATE: use one of '+[...states].join(', '));
 assert(nonempty(fact.text),'DRAFT_FACT_INVALID','INVALID_FACT_TEXT: provide a nonempty statement');
 const refs=fact.anchors??[], deps=fact.dependsOn??[];
 assert(Array.isArray(refs)&&Array.isArray(deps)&&deps.every(keyValid)&&new Set(deps).size===deps.length&&!deps.includes(fact.key),'DRAFT_FACT_INVALID','invalid anchors or dependencies');
 assert(fact.state!=='stated'||refs.length>0,'DRAFT_FACT_UNBOUND','stated fact requires source evidence: '+fact.key);
 assert(fact.state!=='conflict'||refs.length>=2,'DRAFT_FACT_UNBOUND','conflict must name both source statements: '+fact.key);
 assert(fact.blocking===undefined||typeof fact.blocking==='boolean','DRAFT_FACT_INVALID','blocking must be Boolean');
 assert(!['unknown','conflict'].includes(fact.state)||fact.blocking!==undefined,'DRAFT_FACT_INVALID','unknown or conflict needs a recorded blocking decision');
 dataset(fact);
 const anchors=refs.map(a=>locate(a,sources,inventories));
 assert(new Set(anchors.map(x=>x.source+':'+x.startByte+':'+x.endByte)).size===anchors.length,'DRAFT_ANCHOR_INVALID','duplicate evidence location');
 // A full quotation and a nested fragment are still only one source statement.
 if(fact.state==='conflict'){
  const first=anchors[0];
  const hasIndependentWitness=anchors.some(a=>a.source!==first.source)||
   Math.min(...anchors.map(a=>a.endByte))<=Math.max(...anchors.map(a=>a.startByte));
  assert(hasIndependentWitness,'DRAFT_FACT_UNBOUND','conflict needs two distinct source spans: '+fact.key);
 }
 return {id:idFor(fact.key),key:fact.key,kind:fact.kind,text:fact.text,state:fact.state,anchors,dependsOn:deps,blocking:fact.blocking??false,...(Object.hasOwn(fact,'value')?{value:structuredClone(fact.value)}:{})};
}
function assertDraftScope(s){
 // Optional intake files have no verified human-answer role. Scan each bound
 // source separately instead of treating another attachment as scope approval.
 for(const original of s.values()){
  const scopeQuestion=operationScopeQuestion(original.text);
  if(scopeQuestion)throw Object.assign(Error(scopeQuestion.question),{
   code:scopeQuestion.status,
   clarification:{...scopeQuestion,source:original.id,sourceSha256:original.textSha256,continuation:null}
  });
 }
}

export function preflightDraftExtraction(sources){
 const bound=verifySources(sources);
 assertDraftScope(bound);
 return {schemaVersion:'prototype-builder.local-draft-extraction-preflight/v1',status:'READY_TO_EXTRACT_FOR_REVIEW_ONLY',
  sources:[...bound.values()].map(src=>({id:src.id,originalSha256:src.original.sha256,textSha256:src.textSha256})),
  input:{required:['title','facts'],factShape:{required:[...requiredFactKeys],optional:[...optionalFactKeys],additionalProperties:false},factKinds:[...kinds],factStates:[...states],
   factKey:{pattern:keyPattern.source,maxLength:120,example:'item.record-a12'},
   kindStateExamples:[{kind:'relation',state:'unknown',blocking:true},{kind:'dataset',state:'stated'}],
   dataset:{categories:[...datasetKinds],valueKeys:[...datasetValueKeys],valuePath:'facts[].value',
    explicitEmpty:{category:'explicit-empty',records:[]},absent:{category:'absent'},
    categoryOnlyExamples:[{category:'dictionary'},{category:'default'},{category:'example'}],
    requiredForEveryDatasetFact:['category'],
    initialRecordId:'Only use the explicit source ID, never normalize ID case or invent rows.'},
   anchor:{required:['source','line','quote'],occurrence:'Positive 1-based position on the exact line, required only when a quote repeats.',
    conflict:'Two independently bounded, non-overlapping witnesses, or different sources.'},
   reviewRules:[
    'When the source explicitly lists initial rows, put their explicitly stated values in the corresponding structured records, not only in prose. Preserve zero, explicit empty, and absent values separately; do not fill missing fields.',
    'A dictionary of allowed choices and its default are separate from initial business data. Record the exact options and default in separate source-bound facts, without adding records. If initial business records are not specified, use a separate unknown dataset with value {category: absent}; do not use an empty records array for an unspecified state. Every dataset fact, including unknown, needs a value with category.',
    'When explicit old and current labels give one active policy, describe them separately; do not create an active conflict merely because the history differs. Genuine concurrent contradictions remain pending.',
    'Preserve explicit view, region and placement labels (including more/advanced filters) in the fact; only ask about details not stated. Do not fabricate a target, controls or permissions.'
   ]},
  semanticApproval:'NOT_ASSESSED',productionAuthorized:false};
}
function assemble({title,facts,sources,revision,history,retiredKeys}){
 assert(nonempty(title)&&Array.isArray(facts)&&facts.length>0&&facts.length<=1500,'DRAFT_FACT_INVALID','nonempty business facts required');
 const s=verifySources(sources);
 assertDraftScope(s);
 const inventory=new Map([...s].map(([id,x])=>[id,sourceLineInventory(x)]));
 const rows=facts.map(f=>normalizeFact(f,s,inventory));
 const byKey=new Map(rows.map(f=>[f.key,f]));
 assert(byKey.size===rows.length,'DRAFT_FACT_INVALID','duplicate fact key');
 for(const fact of rows)for(const dependency of fact.dependsOn)assert(byKey.has(dependency),'DRAFT_DEPENDENCY_INVALID',fact.key+' -> '+dependency);
 const seen=new Set(),stack=new Set();
 const visit=key=>{if(seen.has(key))return;assert(!stack.has(key),'DRAFT_DEPENDENCY_INVALID','cyclic dependency at '+key);stack.add(key);for(const dep of byKey.get(key).dependsOn)visit(dep);stack.delete(key);seen.add(key);};
 for(const key of byKey.keys())visit(key);
 assert(rows.some(f=>f.state==='stated'),'DRAFT_FACT_UNBOUND','an empty or placeholder draft cannot be reviewable');
 return {schemaVersion:DRAFT_SCHEMA,status:'D1_REVIEW_REQUIRED',title,revision,sources:[...s.values()].map(metadata),facts:rows,
  pending:rows.filter(f=>['unknown','conflict','suggestion'].includes(f.state)).map(({id,key,text,state,blocking})=>({id,key,text,state,blocking})),
  history,retiredKeys,semanticApproval:'NOT_ASSESSED',productionAuthorized:false};
}
export function buildDraft({title,facts,sources}){
 return assemble({title,facts,sources,revision:1,history:[],retiredKeys:[]});
}
const internalKeys=new Set(['id','startByte','endByte','sourceSha256','origin']);
function asInput(f){
 const x=Object.fromEntries(Object.entries(f).filter(([k])=>!internalKeys.has(k)));
 x.anchors=x.anchors.map(a=>Object.fromEntries(Object.entries(a).filter(([k])=>!internalKeys.has(k))));
 return x;
}
export function patchDraft({draft,draftSha256,patch,sources}){
 only(patch,['id','baseRevision','baseSha256','operations'],'DRAFT_PATCH_INVALID');
 assert(draft?.schemaVersion===DRAFT_SCHEMA&&shaValid(draftSha256)&&keyValid(patch.id)&&Array.isArray(patch.operations)&&patch.operations.length>0,'DRAFT_PATCH_INVALID','invalid draft, patch ID, or operations');
 const patchSha256=sha(canonical(patch)), prior=draft.history.find(x=>x.patchId===patch.id);
 if(prior){
  assert(prior.patchSha256===patchSha256,'DRAFT_PATCH_DUPLICATE_CONFLICT','patch ID already used for different bytes');
  return {status:'ALREADY_APPLIED',draft,patchSha256};
 }
 assert(patch.baseRevision===draft.revision&&patch.baseSha256===draftSha256,'DRAFT_PATCH_STALE','patch must bind current revision and exact draft SHA-256');
 const s=verifySources(sources),oldIds=new Set(draft.sources.map(x=>x.id)),fresh=new Set([...s.keys()].filter(k=>!oldIds.has(k)));
 for(const old of draft.sources)assert(s.has(old.id)&&canonical(metadata(s.get(old.id)))===canonical(old),'DRAFT_SOURCE_CHANGED','patch must retain original source '+old.id);
 assert(fresh.size>0,'DRAFT_PATCH_UNBOUND','patch requires a new source, not a history guess');
 const rows=new Map(draft.facts.map(f=>[f.key,asInput(f)])),retired=new Set(draft.retiredKeys),touched=new Set();
 const inventories=new Map([...s].map(([id,x])=>[id,sourceLineInventory(x)]));
 for(const op of patch.operations){
  only(op,['op','key','fact','evidence'],'DRAFT_PATCH_INVALID');
  assert(keyValid(op.key)&&!touched.has(op.key)&&['add','replace','remove'].includes(op.op),'DRAFT_PATCH_INVALID','invalid or duplicate patch target');
  touched.add(op.key);
  const evidence=locate(op.evidence,s,inventories);
  assert(fresh.has(evidence.source),'DRAFT_PATCH_UNBOUND','each patch operation requires a fresh source quote');
  const before=rows.get(op.key);
  if(op.op==='remove'){
   assert(before&&op.fact===undefined,'DRAFT_PATCH_INVALID','remove requires an existing target and no replacement');
   rows.delete(op.key);retired.add(op.key);
  }else{
   assert((op.op==='replace'?!!before:!before&&!retired.has(op.key))&&op.fact?.key===op.key,'DRAFT_PATCH_INVALID','different target, reused ID or wrong operation');
   const row=normalizeFact(op.fact,s,inventories);
   assert(row.anchors.some(a=>a.source===evidence.source&&a.startByte===evidence.startByte&&a.endByte===evidence.endByte),'DRAFT_PATCH_UNBOUND','replacement evidence must be preserved on the resulting fact');
   rows.set(op.key,op.fact);
  }
 }
 const history=[...draft.history,{patchId:patch.id,patchSha256,parentSha256:draftSha256,parentRevision:draft.revision,touchedKeys:[...touched],evidence:patch.operations.map(op=>locate(op.evidence,s,inventories))}];
 return {status:'PATCH_APPLIED',draft:assemble({title:draft.title,facts:[...rows.values()],sources,revision:draft.revision+1,history,retiredKeys:[...retired]}),patchSha256};
}

const markdown=x=>String(x).replace(/[\n\r]+/gu,' ').replace(/[<>]/gu,c=>c==='<'?'‹':'›');
export function renderDraft(draft){
 return [
  '# '+markdown(draft.title), '',
  '版本 '+draft.revision+' · 待业务审阅。以下来源绑定不等于用户确认或生产批准。','',
  '## 业务事实',...draft.facts.filter(f=>f.state==='stated').map(f=>'- ['+f.key+'] '+markdown(f.text)+'（'+f.anchors.map(a=>a.source+' 第 '+a.line+' 行').join('；')+'）'),
  '', '## 待核对',...(draft.pending.length?draft.pending.map(f=>'- ['+f.key+'] '+markdown(f.text)+'（'+f.state+(f.blocking?'，阻塞':'')+'）'):['- 暂无显式待核对条目；仍需独立审阅。']),''
 ].join('\n');
}
