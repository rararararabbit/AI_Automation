import {DRAFT_SCHEMA} from './business-requirement-draft.mjs';

const codes=/^[A-Za-z][A-Za-z0-9_-]*$/u;
const reserved=new Set(['__proto__','prototype','constructor']);
const valid=value=>typeof value==='string'&&codes.test(value)&&!reserved.has(value);
const rowsOf=(facts,kind)=>facts.filter(f=>f.kind===kind);
const fieldTypes=new Set(['text','number','integer','enum','date']);
const editDenials=['create','edit','delete'];
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const only=(x,keys)=>plain(x)&&Object.keys(x).every(k=>keys.includes(k));
const error=(code,reason)=>{throw Object.assign(Error(code+': '+reason),{code});};

// Explicit, single-entity PC read-only list only. No inference from titles,
// no full-coverage or review approval. Other business facts must not vanish.
export function compileUnsignedReadonlyList({draft,requirement}) {
 if(draft?.schemaVersion!==DRAFT_SCHEMA||draft.revision!==1||draft.sources?.length!==1||!Array.isArray(draft.facts)||typeof requirement!=='string'||!requirement||requirement.includes('..')||requirement.includes('/')||requirement.includes('\\'))error('DRAFT_COMPILER_INPUT_INVALID','requires one source and an in-directory requirement snapshot');
 const facts=draft.facts;
 if(facts.some(f=>f.state!=='stated'||f.blocking))error('DRAFT_COMPILER_OPEN_FACTS','unresolved or unreviewed facts remain; use projection report');
 const allowed=new Set(['entity','field','dataset','query','permission']);
 if(facts.some(f=>!allowed.has(f.kind)))error('DRAFT_COMPILER_UNSUPPORTED_FACT','retain every unsupported fact for review');
 const [ent,...otherEnt]=rowsOf(facts,'entity'),[data,...otherData]=rowsOf(facts,'dataset'),[deny,...otherDeny]=rowsOf(facts,'permission'),[query,...otherQuery]=rowsOf(facts,'query');
 const fields=rowsOf(facts,'field'),spec=ent?.value;
 if(!only(spec,['key','identity','label'])||!valid(spec.key)||!valid(spec.identity)||typeof spec.label!=='string'||!spec.label.trim()||otherEnt.length||!fields.length||!data||otherData.length||!deny||otherDeny.length||otherQuery.length)error('DRAFT_COMPILER_SCOPE_REQUIRED','one explicit entity, dataset, permission and its fields required');
 if(!only(deny.value,['scope','deny','allow'])||deny.value?.scope!=='object'||!Array.isArray(deny.value?.deny)||!editDenials.every(v=>deny.value.deny.includes(v))||(deny.value?.allow||[]).some(v=>!['read','search'].includes(v)))error('DRAFT_COMPILER_DENIAL_REQUIRED','explicit object-wide write denial required; no default authorization');
 const quote=f=>{if(!f.anchors?.length||f.anchors.some(a=>a.source!==draft.sources[0].id))error('DRAFT_COMPILER_UNBOUND_FACT',f.key);return f.anchors[0].quote;};
 for(const f of facts)quote(f);
 const compiled=fields.map(f=>{
  const v=f.value;
  if(!only(v,['key','label','type','required','precision','options'])||!valid(v.key)||typeof v.label!=='string'||!v.label.trim()||!fieldTypes.has(v.type))error('DRAFT_COMPILER_FIELD_UNSUPPORTED',f.key);
  const type=v.type==='enum'?'select':v.type==='integer'?'number':v.type;
  if((v.type!=='enum'&&v.options!==undefined)||v.type==='enum'&&(!Array.isArray(v.options)||!v.options.length||v.options.some(o=>typeof o!=='string'||!o.trim())||new Set(v.options).size!==v.options.length))error('DRAFT_COMPILER_FIELD_UNSUPPORTED',f.key+' options');
  if(v.precision!==undefined&&(!['number','integer'].includes(v.type)||!Number.isSafeInteger(v.precision)||v.precision<0||v.precision>12||v.type==='integer'&&v.precision!==0))error('DRAFT_COMPILER_FIELD_UNSUPPORTED',f.key+' precision');
  if(v.required!==undefined&&typeof v.required!=='boolean')error('DRAFT_COMPILER_FIELD_UNSUPPORTED',f.key+' required');
  return {key:v.key,label:v.label,type,sourceQuote:quote(f),...(v.required!==undefined?{required:v.required}:{}),...(v.type==='enum'?{options:v.options}:{}),...(v.type==='integer'||v.precision!==undefined?{precision:v.type==='integer'?0:v.precision}:{})};
 });
 const byKey=new Map(compiled.map(f=>[f.key,f]));
 if(byKey.size!==compiled.length||!byKey.has(spec.identity))error('DRAFT_COMPILER_FIELD_UNSUPPORTED','duplicate key or identity not declared');
 const records=data.value?.records;
 if(!only(data.value,['category','records'])||!Array.isArray(records)||!['initial','explicit-empty'].includes(data.value?.category)||data.value.category==='explicit-empty'&&records.length!==0||data.value.category==='initial'&&!records.length)error('DRAFT_COMPILER_DATASET_REQUIRED','explicit initial records or explicit [] required; no defaults');
 const seen=new Set();
 for(const record of records) {
  const identity=record?.[spec.identity];
  if(!plain(record)||typeof record.id!=='string'||!record.id||seen.has(record.id)||typeof identity!=='string'||!identity.trim()||Object.keys(record).some(k=>k!=='id'&&!byKey.has(k)))error('DRAFT_COMPILER_DATASET_INVALID','duplicate ID, absent identity or unmapped record field');
  seen.add(record.id);
 }
 const queryFields=query?.value?.keys??[];
 if(query&&(!only(query.value,['keys'])||!Array.isArray(queryFields)||!queryFields.length||new Set(queryFields).size!==queryFields.length||queryFields.some(k=>!byKey.has(k)||!['text','date'].includes(byKey.get(k).type))))error('DRAFT_COMPILER_QUERY_UNSUPPORTED','requires explicit supported field keys');
 const key='BusinessList', slug=spec.key.toLowerCase().replace(/_/g,'-');
 if(!/^[a-z][a-z0-9-]*$/u.test(slug))error('DRAFT_COMPILER_SCOPE_REQUIRED','plan name is not valid');
 const plan={version:1,name:slug,title:spec.label,terminal:'pc',requirement,entry:key,
  entities:{[spec.key]:{identity:spec.identity,fields:compiled,records:structuredClone(records)}},
  pages:[{key,title:spec.label,kind:'list',entity:spec.key,fieldKeys:compiled.map(f=>f.key),actions:queryFields.length?['search']:[],sourceQuote:quote(ent),query:queryFields.map(k=>({key:k,label:byKey.get(k).label,type:byKey.get(k).type==='date'?'dateRange':'text'}))}],
  semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:['Review draft source evidence and independently confirm usage and supported scope.']},
  requirementAttestation:{delivered:'PARTIAL',reason:'Unsigned opt-in projection; no user approval, use intent, production or native operation has been certified.'}};
 const provenance={entity:ent.id,fieldMap:Object.fromEntries(fields.map((f,i)=>[compiled[i].key,f.id])),datasets:[data.id],permissions:[deny.id],queries:query?[query.id]:[]};
 return {status:'UNSIGNED_PLAN_FOR_EXISTING_REVIEW',plan,provenance,productionAuthorized:false};
}
