import {canonical,DRAFT_SCHEMA} from './business-requirement-draft.mjs';

const own=(x,k)=>Object.hasOwn(x??{},k);
const array=x=>Array.isArray(x)?x:[];
const same=(a,b)=>canonical(a)===canonical(b);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const lookup=(obj,key)=>typeof key==='string'&&own(obj,key)?obj[key]:undefined;
const correct=(condition,message)=>condition?null:message;
const actionAliases={create:['create','copy','add-row','add-sibling','add-child'],edit:['edit','batch-edit'],delete:['delete','delete-row','batch-delete']};
function fieldMatches(actual,wanted) {
 if(!actual||!plain(wanted))return false;
 const keys=Object.keys(wanted);
 if(!keys.length||keys.some(key=>!['type','required','precision','min','maxLength','options','readonly'].includes(key)))return false;
 return keys.every(key=>{
  if(key==='type'&&wanted.type==='enum')return actual.type==='select';
  if(key==='options')return same(array(actual.options).map(o=>plain(o)?o.value:o),wanted.options);
  return same(actual[key],wanted[key]);
 });
}
function useFact(f,mapping,plan) {
 const entities=plan?.entities, entity=lookup(entities,mapping.entity);
 const pages=array(plan?.pages),page=pages.find(p=>p.key===mapping.page);
 if(f.kind==='entity')return correct(plain(entity),'Missing named entity in proposed plan');
 if(!(entity&&(page===undefined||page.entity===mapping.entity)))return 'Entity/page binding mismatch';
 if(f.kind==='field'&&Array.isArray(f.value?.columns)){
  const fields=array(entity.fields), keys=page?.fieldKeys;
  return correct(Array.isArray(keys)&&same(keys.map(k=>fields.find(x=>x.key===k)?.label),f.value.columns),'List field names, binding or order are not exact');
 }
 if(f.kind==='workflow'&&Array.isArray(f.value?.requested)){
  const wanted=f.value.requested, actual=array(page?.actions), safeRead=new Set(['browse','search','return','refresh','filter']);
  return correct(page&&wanted.every(action=>actual.includes(action))&&actual.every(action=>wanted.includes(action)||safeRead.has(action)),'Proposed action surface omits a requested action or adds unbound write operations');
 }
 if(f.kind==='field'){
  const field=array(entity.fields).find(x=>x.key===mapping.field);
  return correct(fieldMatches(field,f.value),'Field meaning, requirement, options or precision are not exact');
 }
 if(f.kind==='dataset'){
  const value=f.value;
  if(value?.category==='explicit-empty')return correct(Array.isArray(entity.records)&&entity.records.length===0,'Explicit empty cannot be filled');
  if(value?.category==='initial')return correct(same(entity.records,value.records),'Initial records differ; type, precision, order and child records must be preserved');
  if(['example','dictionary','default','absent'].includes(value?.category))return correct(!own(entity,'records')||Array.isArray(entity.records)&&entity.records.length===0,'This source is not authority to generate initial records');
  return 'Dataset classification requires review';
 }
 if(f.kind==='query'){
  const found=page?.query??page?.config?.queryFields,expected=f.value?.fields;
  const types=f.value?.types;
  return correct(page&&Array.isArray(expected)&&Array.isArray(found)&&same(found.map(q=>q.label),expected)&&(!types||plain(types)&&Object.entries(types).every(([label,type])=>expected.includes(label)&&found.find(q=>q.label===label)?.type===type)),'Query fields, types or scope are not exact');
 }
 if(f.kind==='permission'){
  // Match only machine-readable denials. Do not grant rights from a draft.
  const denied=f.value?.deny;
  if(!Array.isArray(denied)||!denied.length||denied.some(a=>!own(actionAliases,a)))return 'Unsupported or unstated permission contract';
  const forbidden=new Set(denied.flatMap(a=>actionAliases[a]));
  if(Array.isArray(f.value.fields)){
   const fields=array(entity.fields).filter(x=>f.value.fields.includes(x.label));
   return correct(denied.length===1&&denied[0]==='edit'&&fields.length===f.value.fields.length&&fields.every(field=>field.readonly===true||field.editable===false),'Read-only fields are not fully bound');
  }
  if(!['page','object'].includes(mapping.scope))return 'Permission target needs explicit page or object scope';
  const targets=mapping.scope==='object'?pages.filter(x=>x.entity===mapping.entity):page?[page]:[];
  return correct(targets.length>0&&targets.every(p=>array(p.actions).every(a=>!forbidden.has(a))&&!(denied.includes('edit')&&p.routes?.edit)),'Proposed plan enables a denied operation');
 }
 return 'No deterministic adapter for this fact kind; retain it for explicit review';
}

// This audit never signs a plan, never dispatches a host and does not persist
// a replacement. The existing compiler remains the source of plan validation.
export function auditBusinessRequirementProjection({draft,plan,mappings={}}) {
 if(draft?.schemaVersion!==DRAFT_SCHEMA||!Array.isArray(draft.facts)||!draft.facts.length||!plain(mappings))throw Error('DRAFT_PROJECTION_INPUT_INVALID');
 if(plan!=null&&!plain(plan))throw Error('DRAFT_PROJECTION_INPUT_INVALID');
 const seen=new Set(draft.facts.map(f=>f.key));
 if(Object.keys(mappings).some(key=>!seen.has(key)))throw Error('DRAFT_PROJECTION_UNKNOWN_FACT');
 const rows=draft.facts.map(f=>{
  const mapping=lookup(mappings,f.key);
  const item={key:f.key,id:f.id,sourceState:f.state};
  if(f.state!=='stated')return {...item,status:f.blocking?'BLOCKED_SOURCE':'RETAINED_OPEN',reason:f.text};
  if(!plan||!plain(mapping))return {...item,status:'MAPPING_REQUIRED',reason:'No verified current-plan binding supplied'};
  if(Object.keys(mapping).some(k=>!['entity','page','field','scope'].includes(k)))throw Error('DRAFT_PROJECTION_INVALID_MAPPING');
  if(mapping.page&&!array(plan.pages).some(p=>p.key===mapping.page))return {...item,status:'BLOCKED_MAPPING',reason:'Unknown named page'};
  const reason=useFact(f,mapping,plan);
  return {...item,status:reason?'BLOCKED_MAPPING':'MATCHED',...(reason?{reason}:{mapping})};
 });
 const counts={};for(const r of rows)counts[r.status]=(counts[r.status]||0)+1;
 const blocked=rows.some(x=>['BLOCKED_SOURCE','MAPPING_REQUIRED','BLOCKED_MAPPING'].includes(x.status));
 return {schemaVersion:'prototype-builder.business-requirement-projection/v1',status:blocked?'D2_BLOCKED':'READY_FOR_EXISTING_REVIEW',draftRevision:draft.revision,
  counts,rows,semanticApproval:'NOT_ASSESSED',productionAuthorized:false,limits:['Typed comparison only; runtime checks and source authenticity remain separate.','Unsupported or unresolved facts remain visible, never converted into placeholder controls.']};
}
