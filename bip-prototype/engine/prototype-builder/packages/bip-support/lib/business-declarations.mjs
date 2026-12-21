import {normalizeBusinessIntent} from './business-intent.mjs';

export function businessEntityLabels(plan) {
 const labels={};
 for(const page of plan.pages||[]) {
  if(typeof page.entity!=='string'||typeof page.title!=='string')continue;
  const title=page.title.trim(),base=title.replace(/(?:列表|详情|编辑|新增)(?:页|页面|界面)?$/,'').trim();
  labels[page.entity]=[...new Set([...(labels[page.entity]||[]),title,base].filter(Boolean))];
 }
 return labels;
}

// Inspect only explicit, scoped business intent; declarations are never inferred into the plan.
export function inspectBusinessDeclarations(plan,source,{pocPreview=false}={}) {
 const result={requirements:[],problems:[],deferred:[]};
 if(plan.terminal!=='pc'||plan.layout||plan.deliveryProfile==='reference-fidelity')return result;
 const entities=plan.entities||{};
 const intent=normalizeBusinessIntent(source,{entities,entityLabels:businessEntityLabels(plan)});
 result.requirements=intent.requirements;
 const seen=new Set();
 function problem(code,path,sourceQuote,message) {
  const key=code+':'+path;
  if(seen.has(key))return;
  seen.add(key);result.problems.push({code,path,sourceQuote,message});
 }
 for(const conflict of intent.contradictions||[])if(conflict.conflictsWithPositive) {
  problem('BUSINESS_REQUIREMENT_CONFLICT','entities.'+conflict.entity+'.fields.'+conflict.field,conflict.sourceQuote,'原始需求对同一业务规则同时存在肯定和否定，请确认当前规则。');
 }
 const active=[];
 for(const requirement of intent.requirements) {
  const declared=(plan.requirementCoverage?.unimplemented||[]).find(item=>
   typeof item.sourceQuote==='string'&&item.sourceQuote.includes(requirement.sourceQuote)&&
   source.includes(item.sourceQuote)&&typeof item.reason==='string'&&item.reason.trim());
  if(pocPreview&&plan.requirementAttestation?.delivered==='PARTIAL'&&declared) {
   result.deferred.push({...requirement,status:'DECLARED_UNIMPLEMENTED',reason:declared.reason});
  } else active.push(requirement);
 }
 const identities=new Map();
 for(const requirement of active) {
  if(requirement.kind==='identity-readonly'||requirement.kind==='identity-unique') {
   const key=requirement.entity+'.'+requirement.field;
   if(!identities.has(key))identities.set(key,[]);
   identities.get(key).push(requirement);
  }
 }
 for(const requirements of identities.values()) {
  const first=requirements[0],entity=entities[first.entity];
  const field=entity?.fields?.find(item=>item.key===first.field);
  if(!field||entity.identity!==first.field)continue;
  const policy=entity.businessKeyPolicy;
  const protectedKey=policy?.field===first.field&&policy.unique===true&&policy.readonlyOnEdit===true;
  const generatedKey=field.readonly===true||field.disabled===true;
  const missing=[];
  if(requirements.some(item=>item.kind==='identity-readonly')&&!protectedKey&&!generatedKey)missing.push('编辑时保持编号不变');
  if(requirements.some(item=>item.kind==='identity-unique')&&!protectedKey&&!generatedKey)missing.push('新增编号唯一');
  if(missing.length)problem('IDENTITY_POLICY_MISSING','entities.'+first.entity+'.fields.'+first.field,first.sourceQuote,
   '缺少'+missing.join('、')+'的声明；按原需求选择 identity 字段 readonly/disabled（模板自动编号），或声明匹配字段的 businessKeyPolicy。');
  if(requirements.some(item=>item.kind==='identity-unique')) {
   const values=(entity.records||[]).map(row=>row[first.field]);
   if(values.some(value=>typeof value!=='string'||!value.trim())||new Set(values.map(value=>typeof value==='string'?value.trim():value)).size!==values.length)
    problem('IDENTITY_VALUES_NOT_UNIQUE','entities.'+first.entity+'.records',first.sourceQuote,'明确要求唯一的编号需要非空且不重复的样本数据。');
  }
 }
 for(const requirement of active.filter(item=>item.kind==='receipt-progress')) {
  const links=Object.entries(entities).filter(([,entity])=>entity.receiptLink?.orderEntity===requirement.entity);
  if(!links.length&&requirement.dynamic===true)
   problem('RECEIPT_LINK_MISSING','entities.'+requirement.entity+'.fields.'+requirement.field,requirement.sourceQuote,
    '需求要求收货进度动态联动；请在实际收货实体声明 receiptLink，并把 orderSummary.progress 映射到 '+requirement.entity+'.'+requirement.field+'。');
  for(const [receipt,entity] of links)if(entity.receiptLink.orderSummary?.progress!==requirement.field)
   problem('RECEIPT_PROGRESS_MAPPING_MISSING','entities.'+receipt+'.receiptLink.orderSummary.progress',requirement.sourceQuote,
    '缺少订单收货进度映射；应指向 entities.'+requirement.entity+'.fields.'+requirement.field+'，使收货保存后同步订单列表与表头。');
 }
 return result;
}

export function assertBusinessDeclarations(plan,source,options) {
 const audit=inspectBusinessDeclarations(plan,source,options);
 if(audit.problems.length) {
  const error=new Error('Plan: BUSINESS_DECLARATIONS_INCOMPLETE — 生成前发现 '+audit.problems.length+' 项业务声明问题：\n'+
   audit.problems.map((item,index)=>(index+1)+'. ['+item.code+'] '+item.path+'\n   '+item.message+'\n   原文：'+item.sourceQuote).join('\n'));
  error.code='BUSINESS_DECLARATIONS_INCOMPLETE';error.problems=audit.problems;throw error;
 }
 return audit;
}
