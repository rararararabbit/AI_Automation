import fs from 'node:fs';
import path from 'node:path';
import {productRuntime,productDirectory} from './product-runtime.mjs';
import {documentDefinitionSource} from './document-field-semantics.mjs';

function statusMachine(){
 const runtime=productRuntime('mobile');
 const file=path.join(runtime.root,productDirectory('mobile'),'references/voucher-status-machine.json');
 const machine=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!Array.isArray(machine.canonical)||!machine.canonical.length)throw Error('MOBILE_STATUS_MACHINE_UNAVAILABLE: canonical status source is unavailable');
 return {...machine,file};
}
function sourceStatusScopes(source){
 // Match the planner's Markdown page boundary without importing its entry module.
 // Separate named requirement sections so one document cannot qualify a later page.
 return documentDefinitionSource(String(source||'')).split(/(?=^#{1,6}[ \t]+)|(?=^[ \t]*(?:需求|记录数据|操作|输出目录|[^。\r\n:：]{1,30}(?:页面|列表|详情|摘要))[：:])|\r?\n[ \t]*\r?\n/gmu).filter(value=>value.trim());
}
function scopedVoucherField(scope,plan){
 // A bare “状态” needs an actual document subject/field context; “任务状态”
 // and other qualified business fields do not acquire voucher semantics.
 const explicitDocument=/(?:单据|票据)(?:的)?(?:基本信息|标准|卡片|只读|字段|列表|详情|表单|页面)/u.test(scope);
 const namedDocument=/[\p{L}\p{N}_]{1,24}单(?:标准)?(?:卡片)?(?:列表|详情|只读详情)/u.test(scope)
  &&/(?:单号|单据(?:编号|编码))/u.test(scope);
 if(explicitDocument||namedDocument)return true;
 return (plan?.pages||[]).some(page=>{
  const key=page.fieldMap?.billStatus,entity=plan.entities?.[page.entity],quote=String(page.sourceQuote||'').trim();
  return key&&(entity?.fields||[]).some(field=>field.key===key)&&quote&&scope.trim()===quote;
 });
}
function sourceStatusTerms(source,plan){
 const terms=[];
 const add=(value,sourceQuote)=>{const term=value.trim().replace(/^[【「“"']+|[】」”"']+$/gu,'');if(term)terms.push({term,sourceQuote,origin:'source'});};
 for(const scope of sourceStatusScopes(source)){
  const bareAllowed=scopedVoucherField(scope,plan);
  for(const match of scope.matchAll(/(?:(单据|票据|审批|审核)状态|(?<![\p{L}\p{N}_])状态)(?:可取|为|选项(?:为|包括|包含)|(?:包含|包括)|枚举[：:]|[：:])[ \t]*([^。；;\r\n]+)/gu)){
   if(!match[1]&&!bareAllowed)continue;
   // A comma may end an enumeration and start an independent UI action.
   const values=match[2].split(/[，,](?=[ \t]*(?:(?:同时|并且|并|且)[ \t]*)?(?:支持|提供|允许|显示|展示|按|点击|不(?:支持|提供|允许)|可(?:以)?(?:搜索|查询|筛选)))/u)[0];
   for(const term of values.split(/[、，,\/／|]|(?:以及|或者|或|和|及)/u))add(term,match[0]);
  }
  for(const match of scope.matchAll(/(?:^|[，,。；;\r\n])[ \t]*(?:(单据|票据|审批|审核)状态|状态)(?:为|[：:])?[ \t]*([\p{L}\p{N}_-]{1,24})(?=[，,。；;\r\n]|$)/gu)){
   if(!match[1]&&!bareAllowed)continue;
   if(!/^(?:可取|包括|包含|选项|字段|只读|必填|可编辑|机)/u.test(match[2]))add(match[2],match[0].replace(/^[，,]/u,''));
  }
 }
 return terms;
}
function planStatusTerms(plan){
 const terms=[];
 for(const [entityKey,entity] of Object.entries(plan?.entities||{})){
  const mapped=new Set((plan.pages||[]).filter(page=>page.entity===entityKey).map(page=>page.fieldMap?.billStatus).filter(Boolean));
  for(const field of entity.fields||[]){
   if(!mapped.has(field.key)&&!/^(?:单据|票据|审批|审核)状态$/u.test(field.label||''))continue;
   const options=field.options||[];
   const display=value=>{
    const option=options.find(option=>typeof option==='object'&&option!==null&&String(option.value)===String(value));
    return option?(option.label??option.text??value):value;
   };
   const add=(value,location)=>{if(value!=null&&value!=='')terms.push({term:String(value),origin:'plan',location,sourceQuote:field.sourceQuote||''});};
   for(const [index,option]of options.entries())add(typeof option==='object'&&option!==null?option.label??option.text??option.value:option,entityKey+'.'+field.key+'.options['+index+']');
   for(const [index,row]of (entity.records||[]).entries())add(display(row[field.key]),entityKey+'.records['+index+'].'+field.key);
   if(Object.hasOwn(field,'default'))add(display(field.default),entityKey+'.'+field.key+'.default');
   if(Object.hasOwn(entity.defaults||{},field.key))add(display(entity.defaults[field.key]),entityKey+'.defaults.'+field.key);
  }
 }
 return terms;
}

// Read only the existing canonical / alias source. Unknown business terms do not
// acquire a meaning from their spelling, and this inspection never edits records.
export function inspectMobileVoucherStatuses({source='',plan}={}){
 const machine=statusMachine(),canonical=machine.canonical,aliases=machine.aliases||{};
 const terms=[...sourceStatusTerms(source,plan),...planStatusTerms(plan)];
 const unknown=[],mapped=[];
 for(const item of terms){
  if(canonical.includes(item.term))continue;
  const target=aliases[item.term];
  if(typeof target==='string'&&canonical.includes(target))mapped.push({...item,mapsTo:target});
  else unknown.push(item);
 }
 const unresolved=[...new Set(unknown.map(item=>item.term))],planAliases=mapped.filter(item=>item.origin==='plan');
 const pending=[];
 if(unresolved.length)pending.push({code:'MOBILE_VOUCHER_STATUS_CLARIFICATION_REQUIRED',
  message:'页面单据状态“'+unresolved.join('、')+'”不在五态或已登记 aliases 中。请先确认其业务含义与既有五态的对应关系；不会擅自映射或生成这些状态文案。',
  terms:unresolved,canonical:[...canonical],evidence:unknown});
 if(planAliases.length)pending.push({code:'MOBILE_VOUCHER_STATUS_CANONICALIZATION_REQUIRED',
  message:'计划中的已登记状态别名必须在审查时改成其 canonical 显示文案，页面只能直出五态；现有记录不会在此检查中被自动改写。',
  mappings:planAliases});
 return {status:pending.length?'NEEDS_CLARIFICATION':'READY_FOR_CANONICAL_REVIEW',canonical:[...canonical],
  machine:machine.file,registeredMappings:mapped,unknown,pending,productionApproved:false};
}
export function assertMobileVoucherStatuses(plan,{source=''}={}){
 const review=inspectMobileVoucherStatuses({source,plan});
 if(review.pending.length){
  const error=new Error(review.pending.map(item=>item.code+': '+item.message).join('；'));
  error.code=review.pending[0].code;error.statusReview=review;throw error;
 }
 return review;
}
