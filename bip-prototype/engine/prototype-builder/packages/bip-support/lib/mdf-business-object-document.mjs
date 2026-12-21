import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hasBusinessKeyEvidence } from './business-intent.mjs';
import { validateBusinessDialogSpecs } from './business-dialogs.mjs';
import {treeRecordIdentityField,validateTreeRecordIdentityDataset} from './tree-record-identity.mjs';

const TYPES={text:'文本',bigText:'大文本',multiLanguage:'多语言',int:'整数',long:'长整数',short:'短整数',number:'数值',score:'评分',switch:'开关',date:'日期',dateTime:'日期时间',time:'时间',contact:'联系方式',credentialNo:'证件号',link:'超链接',image:'图片',attachment:'附件',position:'定位',singleOption:'单选',multipleOption:'多选',quote:'参照',quoteList:'多选参照'};
const ALIASES=Object.fromEntries(Object.entries(TYPES).map(([key,label])=>[label,key]));
const PC=new Set(['DetailPageTinperTemplate','DetailPageTinperTemplateEdit','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate']);
const PC_DIALOG_PAGES=new Set(['StandardListTinperTemplate','ApiSupportPublish']);
const FIELD_KEYS=['type','code','reference','hidden','unique','remarks'];
const MAIN_KEYS=['name','code','category','scenarios','publicReference','dataAuth','tableCode','fields','details','uniqueConstraints','enums'];
const FIELD_HEADER=['序号','字段名称','字段编码','字段类型','必填','显隐','唯一','参照 / 枚举','默认值','备注'];
const RULES="## 八、生成要求（AI 解析规则，请勿删除）\n\n- 必填为“是”：字段加 `{required}`。\n- 必填为“条件必填”：按备注所列条件配置校验，不转换为无条件 `{required}`；候选、精度、条件显隐及计算规则按备注保留，未声明的 MDF 类型和参照目标仍需明确。\n- 显隐为“隐藏”：字段 directive 加 `\"terms\":[\"uiHide\"]`；“显示”不写。\n- 唯一为“是”：在所属实体内写一条 `Unique` 约束（name 用 `uk_<表编码>_<字段编码>`，message 用“<字段名称>不能重复”），字段本身不写 `{unique}`。\n- 联合唯一：在所属实体内写一条 `Unique` 约束，properties 为所列字段编码；参与字段含参照类型或上级表引用字段时，停止并告诉用户平台不支持。\n- 默认值：写入字段 directive 的 `defaultValue`。\n- 数据权限管控为“否”：不写 `<<data-auth>>`。\n";
const own=(value,key)=>Object.hasOwn(value||{},key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=message=>{throw new Error('MDF: '+message);};
const check=(ok,message)=>{if(!ok)fail(message);};
const canonical=value=>typeof value==='string'?(own(TYPES,value)?value:own(ALIASES,value)?ALIASES[value]:undefined):undefined;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const cell=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\|]/g,'\\$&').replace(/\r\n|\r|\n/g,'<br>');
const table=(head,rows)=>['| '+head.map(cell).join(' | ')+' |','|'+head.map(()=>'---').join('|')+'|',...rows.map(row=>'| '+row.map(cell).join(' | ')+' |')].join('\n');
function shape(value,keys,where){check(object(value),where+' must be an object');for(const key of Object.keys(value))check(keys.includes(key),where+' unknown key: '+key);}
function string(value,where,empty=false){check(typeof value==='string'&&(empty||value.trim()),where+' must be text');}
function code(value,pattern,where){if(value!==undefined){string(value,where,true);check(value===''||pattern.test(value),where+' invalid code');}}
function strings(value,where){check(Array.isArray(value)&&value.every(item=>typeof item==='string'&&item.trim())&&new Set(value).size===value.length,where+' must be unique nonempty strings');}
function constraints(value,fields,where){
 if(value===undefined)return;
 check(Array.isArray(value),where+' must be an array');
 const seen=new Set();
 for(const item of value){shape(item,['fields','message'],where);strings(item.fields,where+'.fields');check(item.fields.length>=2,where+' needs at least two fields');for(const key of item.fields)check(fields.has(key),where+' unknown binding: '+key);if(own(item,'message'))string(item.message,where+'.message',true);const signature=[...item.fields].sort().join('\0');check(!seen.has(signature),where+' duplicate constraint');seen.add(signature);}
}
function tableMeta(meta,fields,where,main=false){
 shape(meta,main?MAIN_KEYS:['name','code','fields','uniqueConstraints'],where);
 if(own(meta,'name'))string(meta.name,where+'.name');
 code(meta.code,main?/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/:/^[A-Z][A-Za-z0-9]*$/,where+'.code');
 if(own(meta,'fields')){
  check(object(meta.fields),where+'.fields must be an object');
  for(const [key,item]of Object.entries(meta.fields)){
   check(fields.has(key),where+'.fields unknown binding: '+key);shape(item,FIELD_KEYS,where+'.'+key);
   if(own(item,'type'))check(canonical(item.type),where+'.'+key+' unsupported MDF type: '+item.type);
   code(item.code,/^[a-z][A-Za-z0-9]*$/,where+'.'+key+'.code');
   for(const flag of ['hidden','unique'])if(own(item,flag))check(typeof item[flag]==='boolean',where+'.'+key+'.'+flag+' must be boolean');
   for(const prop of ['reference','remarks'])if(own(item,prop))string(item[prop],where+'.'+key+'.'+prop,prop==='remarks');
  }
 }
 constraints(meta.uniqueConstraints,fields,where+'.uniqueConstraints');
}
function validateMeta(metadata,objects,datasets){
 check(object(metadata),'businessObjects must be an object');
 for(const [dataset,meta]of Object.entries(metadata)){
  check(own(datasets,dataset),'unknown dataset: '+dataset);const item=objects.get(dataset);
  tableMeta(meta,item?.fields||new Map(),dataset,true);
  if(own(meta,'category'))check(['档案类','单据类'].includes(meta.category),dataset+'.category must be 档案类 or 单据类');
  if(own(meta,'scenarios'))strings(meta.scenarios,dataset+'.scenarios');
  for(const flag of ['publicReference','dataAuth'])if(own(meta,flag))check(typeof meta[flag]==='boolean',dataset+'.'+flag+' must be boolean');
  code(meta.tableCode,/^[A-Z][A-Za-z0-9]*$/,dataset+'.tableCode');
  if(own(meta,'details')){
   check(object(meta.details),dataset+'.details must be an object');
   for(const [source,detail]of Object.entries(meta.details)){check(item?.details.has(source),dataset+'.details unknown owned binding: '+source);tableMeta(detail,item.details.get(source).fields,dataset+'.details.'+source);}
  }
  if(own(meta,'enums')){
   check(Array.isArray(meta.enums),dataset+'.enums must be an array');const names=new Set();
   for(const enumeration of meta.enums){shape(enumeration,['name','options'],dataset+'.enums');string(enumeration.name,'enum.name');check(!names.has(enumeration.name),'duplicate enum: '+enumeration.name);names.add(enumeration.name);check(Array.isArray(enumeration.options)&&enumeration.options.length,'enum.options must be nonempty');const values=new Set();
    for(const option of enumeration.options){shape(option,['code','name','sort'],'enum option');check(typeof option.code==='string'&&option.code.trim()||typeof option.code==='number'&&Number.isFinite(option.code),'enum option.code must be nonempty string or finite number');string(option.name,'enum option.name');check(!values.has(String(option.code)),'duplicate enum option code');values.add(String(option.code));if(own(option,'sort'))check(Number.isFinite(option.sort),'enum option.sort must be finite');}
   }
  }
 }
}
function addFields(target,fields,page,defaults,edit,collection=false,dialog,hiddenIdentity=false){
 check(Array.isArray(fields),'bound fields must be an array: '+page.key);
 const seen=new Set();
 for(const field of fields){check(object(field)&&typeof field.key==='string'&&field.key&&typeof field.label==='string','invalid field binding: '+page.key);check(!seen.has(field.key),'duplicate field binding: '+page.key+'.'+field.key);seen.add(field.key);
  if(!target.has(field.key))target.set(field.key,[]);
  target.get(field.key).push({field,page:page.key,defaults,edit,collection,...(dialog?{dialog}:{}),...(hiddenIdentity?{hiddenIdentity:true}:{})});
 }
}
function extract(terminal,instance){
 const objects=new Map();
 if(terminal==='pc')for(const name of Object.keys(instance.datasets||{}))validateTreeRecordIdentityDataset(instance,name);
 for(const page of instance.pages||[]){
  const detailPage=terminal==='pc'?PC.has(page.template):['mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode);
  const dialogs=terminal==='pc'&&PC_DIALOG_PAGES.has(page.template)?validateBusinessDialogSpecs(page.businessDialogs,{page}):[];
  if(!detailPage&&!dialogs.length)continue;
  check(typeof page.dataset==='string'&&own(instance.datasets,page.dataset),'bound page has no dataset: '+page.key);
  let item=objects.get(page.dataset);if(!item){item={dataset:page.dataset,title:page.title||page.dataset,fields:new Map(),details:new Map(),pages:[]};objects.set(page.dataset,item);}
  item.pages.push(page.key);
  const edit=terminal==='mobile'||page.template==='DetailPageTinperTemplateEdit',config=page.config||{};
  const defaults=terminal==='pc'?{...instance.datasets[page.dataset].recordDefaults,...config.recordDefaults}:page.initialValues||{};
  if(!detailPage){
   for(const dialog of dialogs)addFields(item.fields,dialog.fields,page,defaults,true,false,dialog.key);
   continue;
  }
  addFields(item.fields,terminal==='pc'?(config.groups||[]).flatMap(group=>group.fields||[]):page.fields||[],page,defaults,edit);
  const identity=terminal==='pc'?treeRecordIdentityField(page,instance.datasets[page.dataset]):null;
  if(identity)addFields(item.fields,[identity],page,defaults,edit,false,undefined,true);
  for(const definition of terminal==='pc'?config.tabs||[]:page.collections||[]){
   if(definition.relatedRecords)continue;
   const source=terminal==='pc'?definition.source||definition.key:definition.key;
   const bound=terminal==='pc'?config.tables?.['detail-'+definition.key]:definition;
   check(typeof source==='string'&&source&&bound,'missing owned detail binding: '+page.key);
   let detail=item.details.get(source);if(!detail){detail={source,label:definition.label||source,labels:new Set(),fields:new Map()};item.details.set(source,detail);}
   detail.labels.add(definition.label||source);
   addFields(detail.fields,terminal==='pc'?bound.columns:bound.fields,page,terminal==='pc'?bound.defaultRow||{}:{},edit,terminal==='mobile');
  }
 }
 return objects;
}
function controlDescriptor(field){
 if(field.control==='period')return {control:'period',multiple:false};
 if(object(field.reference)){
  const r=field.reference,descriptor={control:'reference',kind:r.kind,multiple:r.multiple===true};
  if(r.kind==='tree')Object.assign(descriptor,{checkStrictly:r.checkStrictly===true,checkedStrategy:r.checkedStrategy||'child'});
  for(const key of ['columns','pageSize'])if(own(r,key))descriptor[key]=key==='columns'?r.columns.map(column=>Object.fromEntries(['key','label','width'].filter(prop=>own(column,prop)).map(prop=>[prop,column[prop]]))):r[key];
  return descriptor;
 }
 if(object(field.temporal)){
  const t=field.temporal,descriptor={control:'temporal',kind:t.kind,range:t.range===true,precision:t.precision||'minute'};
  for(const key of ['min','max','minuteStep','secondStep'])if(own(t,key))descriptor[key]=t[key];
  return descriptor;
 }
 return null;
}
function candidateOptions(options){
 return options.map(option=>{
  if(typeof option==='string')return {value:option,label:option};
  const result={value:option.value,label:option.label??option.text};
  for(const key of ['code','alias','disabled','data'])if(own(option,key))result[key]=option[key];
  if(own(option,'children'))result.children=candidateOptions(option.children);
  return result;
 });
}
const flattenOptions=options=>options.flatMap(option=>[option,...flattenOptions(option.children||[])]);
const temporalFormat=t=>({date:'YYYY-MM-DD',month:'YYYY-MM',time:'HH:mm',datetime:'YYYY-MM-DD HH:mm'})[t.kind]+(['time','datetime'].includes(t.kind)&&t.precision==='second'?':ss':'');
// UI storage (text or a start/end array) is not an MDF field-type declaration.
// The packaged MDF contract names date/dateTime/time, but no month or temporal-array mapping.
const temporalMdfType=control=>control.range?null:({date:'date',datetime:'dateTime',time:'time'})[control.kind]||null;
function temporalMappingIssue(control){
 const label=({date:'日期',month:'月份',time:'时间',datetime:'日期时间'})[control.kind];
 if(!label)return '时间控件类型未识别：'+String(control.kind)+'；无法确定 MDF 字段类型，保留原值';
 return control.range?'已声明'+label+'范围；本包 MDF 尚无起止值数组的字段映射（转换能力边界），保留原字段及完整数组':'已声明月份；本包 MDF 尚无 YYYY-MM 月份的字段映射（转换能力边界），保留原字段及原值';
}
function nativeType(field,terminal,column=false){
 const control=controlDescriptor(field);
 if(control?.control==='reference')return control.multiple?'quoteList':'quote';
 if(control?.control==='temporal')return temporalMdfType(control);
 if(control?.control==='period')return null;
 if(field.control==='temporal')return null;
 const type=field.type||'text';
 if(column&&type==='link')return null;
 if(field.options||field.editorType==='select'||['select','picker','radio','selector','status'].includes(type))return null;
 if(type==='datetime')return field.dateMode==='day'?'date':'dateTime';
 if(type==='checkbox')return 'switch';
 return ({textarea:'bigText',money:'number'})[type]||canonical(type)||null;
}
function reserved(meta){
 const keys=new Set(['id','pubts','dr','creator','createTime','modifier','modifyTime','ytenantId','ytenant','tenant_id']);
 const scenes=meta.scenarios??[];
 if(meta.category==='档案类'||scenes.includes('编码规则'))keys.add('code');
 if(scenes.includes('审批流'))for(const key of ['verifyState','auditor','auditTime','auditNote','procinstId'])keys.add(key);
 if(scenes.includes('业务流'))for(const key of ['sourceId','sourceCode','sourceBusiObj','bizflowId','bizflowName'])keys.add(key);
 if(meta.category==='档案类')for(const key of ['enable','enablets','disablets'])keys.add(key);
 return {keys,scenes};
}
function fieldDefault(variant,terminal){
 const {field,defaults,collection}=variant;
 if(collection)return undefined;
 if(terminal==='pc')return own(defaults,field.key)?defaults[field.key]:undefined;
 let value=defaults[field.key]??field.default;
 if(value==null)value=['switch','checkbox'].includes(field.type)?false:undefined;
 if(value!==undefined&&field.dateMode==='day'&&!object(field.temporal)&&!Array.isArray(value))value=String(value).slice(0,10);
 return value;
}

// These are explicit unresolved declarations, not a guess based on arbitrary
// business names or remarks containing words such as "示例" or "未声明".
const UNRESOLVED_REFERENCE=new Set(['未声明','未明确','待明确','待确认','企业字典未声明','参照目标未声明','枚举目标未声明','本地示例参照','示例代替']);
function unresolvedReference(reference){
 const text=reference.normalize('NFC').trim();
 if(UNRESOLVED_REFERENCE.has(text))return true;
 return [...text.matchAll(/[（(]([^（）()]+)[）)]/gu)].some(match=>
  match[1].split(/[，,；;]/u).some(part=>UNRESOLVED_REFERENCE.has(part.trim())));
}
function verifiedBusinessKeyEvidence(terminal,instance,dataset,source){
 const data=instance.datasets[dataset],policy=data.businessKeyPolicy;
 if(terminal!=='pc'||!object(policy)||policy.unique!==true||policy.readonlyOnEdit!==true||typeof source!=='string')return false;
 if(Object.keys(policy).some(key=>!['field','unique','readonlyOnEdit','sourceQuote'].includes(key)))return false;
 const pages=instance.pages.filter(page=>page.dataset===dataset);
 const fields=pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...Object.values(page.config?.tables||{}).flatMap(table=>table.columns||[]),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields||[])]);
 if(!fields.some(field=>field.key===policy.field))return false;
 return hasBusinessKeyEvidence(source,policy.sourceQuote,{
  fieldLabel:data.declaredFieldLabels?.[policy.field]||fields.find(field=>field.key===policy.field)?.label,
  otherFieldLabels:instance.pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...(page.config?.tables?.['main-table']?.columns||[]),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields||[])]).map(field=>field.label).filter(Boolean),
  entityLabel:pages.map(page=>page.config?.title||page.title||'').filter(Boolean).map(title=>title.replace(/(?:列表|详情|编辑|新增)(?:页|页面|界面)?$/,''))
 });
}


function variantLabel(variant){return '页面 '+variant.page+(variant.dialog?' / 业务弹窗 '+variant.dialog:'');}
function conditionDescriptor(condition,bindings,ctx){
 if(!object(condition))return null;
 const fields=condition.scope==='header'?ctx.headerBindings:bindings;
 return {scope:condition.scope,field:condition.field,label:fields?.get(condition.field)?.[0].field.label||condition.field,operator:condition.operator,...(own(condition,'values')?{values:condition.values}:{value:condition.value}),...(condition.valueType?{valueType:condition.valueType}:{})};
}
function conditionText(condition,bindings,ctx){
 const c=conditionDescriptor(condition,bindings,ctx);if(!c)return '';
 return (c.scope==='header'?'表头':'本行')+c.label+'（'+c.field+'）'+(c.operator==='in'?'属于'+JSON.stringify(c.values):'等于'+JSON.stringify(c.value));
}
function ruleNotes(variants,bindings,ctx,problem){
 const notes=[],conditions=variants.map(v=>conditionDescriptor(v.field.visibleWhen,bindings,ctx));
 if(conditions.some(Boolean)){
  const conflict=conditions.some(c=>!equal(c,conditions[0]));
  if(conflict)problem('跨页条件显隐定义不一致');
  for(const v of conflict?variants:[variants[0]])if(v.field.visibleWhen)notes.push((conflict?variantLabel(v)+'：':'')+'仅'+conditionText(v.field.visibleWhen,bindings,ctx)+'时显示；不满足时隐藏'+(v.field.required?'；仅显示时必填':''));
 }
 const precisionValues=variants.map(v=>own(v.field,'precision')?v.field.precision:null);
 if(precisionValues.some(value=>value!==null)){
  if(precisionValues.some(value=>value!==precisionValues[0]))problem('跨页小数精度声明不一致');
  for(const v of variants)notes.push((precisionValues.some(value=>value!==precisionValues[0])?variantLabel(v)+'：':'')+(own(v.field,'precision')?'小数位数：'+v.field.precision+'（precision='+v.field.precision+'）；字段定义、录入与显示须保持该精度':'小数精度未声明'));
 }
 const cases=variants.map(v=>v.field.formula?.op==='case-sum'?v.field.formula:null);
 if(cases.some(Boolean)){
  const semantic=f=>f&&Object.fromEntries(Object.entries(f).filter(([key])=>!['sourceQuotes','precisionSourceQuote'].includes(key)));
  const conflict=cases.some(f=>!equal(semantic(f),semantic(cases[0])));
  if(conflict)problem('跨页条件计算定义不一致');
  const label=key=>{const name=bindings.get(key)?.[0].field.label||key;return name+'（'+key+'）';};
  for(let i=0;i<(conflict?cases.length:1);i++){
   const f=cases[i];if(!f)continue;
   notes.push((conflict?variantLabel(variants[i]):'')+'条件计算：控制字段'+label(f.field)+'；'+f.cases.map(branch=>'值属于'+JSON.stringify(branch.values)+'时自动求和：'+branch.terms.map(label).join(' + ')).join('；')+'；值属于'+JSON.stringify(f.manualValues)+'时手工填写'+(f.blank==='propagate'?'；参与项任一为空则合计为空':'')+'；保留'+f.scale+'位小数'+(f.rounding==='half-up'?'；四舍五入':''));
  }
 }
 const quotes=[...new Set(variants.flatMap(v=>[...(v.field.visibleWhen?.sourceQuotes||[]),...(v.field.formula?.op==='case-sum'?[...(v.field.formula.sourceQuotes||[]),v.field.formula.precisionSourceQuote]:[])].filter(quote=>typeof quote==='string'&&quote)))];
 if(quotes.length)notes.push('已声明业务规则来源摘录：'+JSON.stringify(quotes));
 return notes;
}

function prepareFields(bindings,meta,ctx,label,child=false){
 const rows=[],seenCodes=new Set();
 for(const [key,variants]of bindings){
  if(ctx.reserved.has(key)){ctx.omitted.push(label+'.'+key);continue;}
  const m=meta.fields?.[key]||{},notes=[],problem=text=>{notes.push('待明确：'+text);ctx.pending(label+'.'+key+'：'+text);};
  let typeProblemReported=false;const typeProblem=text=>{typeProblemReported=true;problem(text);};
  const outputCode=m.code??(/^[a-z][A-Za-z0-9]*$/.test(key)?key:'');
  check(!outputCode||!ctx.reserved.has(outputCode),label+'.'+key+' metadata code is system-reserved');
  check(!outputCode||!seenCodes.has(outputCode),label+' duplicate output field code: '+outputCode);if(outputCode)seenCodes.add(outputCode);
  if(!outputCode)notes.push('原字段绑定：'+key+'；编码留空待生成');
  const hiddenIdentity=variants.some(variant=>variant.hiddenIdentity);
  check(!hiddenIdentity||variants.every(variant=>variant.hiddenIdentity),label+'.'+key+' hidden identity cannot also be a visible field');
  check(!hiddenIdentity||m.hidden!==false,label+'.'+key+' hidden metadata contradicts the generated identity binding');
  if(hiddenIdentity)notes.push('原型内部自动生成记录身份；页面不显示，不据此声明物理编码或唯一约束');
  const first=variants[0].field,natives=[...new Set(variants.map(v=>nativeType(v.field,ctx.terminal,child)).filter(Boolean))];
  let type=canonical(m.type)||nativeType(first,ctx.terminal,child);
  if(new Set(variants.map(v=>v.field.label)).size>1)problem('跨页字段名称不一致');
  if(natives.length>1){typeProblem('跨页字段类型不一致：'+natives.join(' / '));type=null;}
  if(!m.type&&variants.some(v=>nativeType(v.field,ctx.terminal,child)===null))type=null;
  const dialogOrigins=variants.filter(v=>v.dialog).map(v=>({page:v.page,dialog:v.dialog,field:key}));
  if(dialogOrigins.length)notes.push('业务弹窗字段来源：'+JSON.stringify(dialogOrigins));
  const checkbox=ctx.terminal==='pc'&&variants.some(v=>v.field.type==='checkbox');
  if(checkbox){
   notes.push('原型复选框：单值 boolean（true / false）');
   if(m.type&&canonical(m.type)!=='switch'){typeProblem('单值布尔复选框与已声明 MDF 字段类型不一致：'+m.type);type=null;}
  }
  const controls=variants.map(v=>controlDescriptor(v.field)),distinctControls=[...new Map(controls.filter(Boolean).map(control=>[JSON.stringify(control),control])).values()];
  if(distinctControls.length&&controls.some(control=>!equal(control,controls[0])))problem('跨页控件定义不一致');
  for(const control of distinctControls){
   if(control.control==='reference'){
    notes.push('原型参照控件：'+JSON.stringify(control));
    const compatible=control.multiple?['quoteList','multipleOption']:['quote','singleOption'];
    if(m.type&&!compatible.includes(canonical(m.type))){typeProblem('参照控件单 / 多值与已声明 MDF 字段类型不一致');type=null;}
   }else if(control.control==='period'){
    notes.push('原型期间控件：'+JSON.stringify(control)+'；值格式：单个候选值');
    if(!m.type){typeProblem('已声明期间单选控件；MDF 参照 / 枚举映射未声明，保留原字段及候选');type=null;}
    else if(['quoteList','multipleOption'].includes(canonical(m.type))){typeProblem('期间单选控件与已声明 MDF 多值字段类型不一致');type=null;}
   }else{
    notes.push('原型时间控件：'+JSON.stringify(control)+'；值格式：'+(control.range?'['+temporalFormat(control)+', '+temporalFormat(control)+']':temporalFormat(control)));
    const supported=temporalMdfType(control);
    if(!supported){typeProblem(temporalMappingIssue(control));type=null;}
    else if(m.type&&canonical(m.type)!==supported){typeProblem('时间控件与已声明 MDF 字段类型不一致');type=null;}
   }
  }
  if(m.type&&distinctControls.length)notes.push('已声明 MDF 字段类型：'+m.type);
  // A known mapping gap or explicit type conflict is not missing business semantics.
  // Still report a separate unresolved variant; a known control on another page cannot hide it.
  const undeclaredVariant=!m.type&&variants.some(v=>!controlDescriptor(v.field)&&nativeType(v.field,ctx.terminal,child)===null);
  if(!type&&(!typeProblemReported||undeclaredVariant))problem('字段类型或参照 / 枚举含义未声明');
  const optionVariants=variants.filter(v=>v.field.options||object(v.field.reference)),optionSets=optionVariants.map(v=>candidateOptions(v.field.options||[]));
  if(optionSets.some(options=>!equal(options,optionSets[0])))problem('跨页选项定义不一致');
  const missingOptions=optionVariants.length?variants.filter(v=>!optionVariants.includes(v)):[];
  if(missingOptions.length){problem('跨页候选声明不完整');for(const v of missingOptions)notes.push(variantLabel(v)+'候选未声明');}
  if(optionSets.length){
   const same=!missingOptions.length&&optionSets.every(options=>equal(options,optionSets[0]));
   if(same&&optionSets.length)notes.push('候选仅描述原型，不声明新建枚举：'+JSON.stringify(optionSets[0]));
   else for(let i=0;i<optionSets.length;i++)notes.push('页面 '+optionVariants[i].page+(optionVariants[i].dialog?' / 业务弹窗 '+optionVariants[i].dialog:'')+' 候选：'+JSON.stringify(optionSets[i]));
  }
  const sources=optionVariants.map(v=>object(v.field.optionSource)?Object.fromEntries(['kind','label','sourceQuote'].filter(key=>own(v.field.optionSource,key)).map(key=>[key,v.field.optionSource[key]])):null),sameSources=sources.every(value=>equal(value,sources[0]));
  for(let i=0;i<(sameSources?1:sources.length);i++)if(sources[i])notes.push((sameSources?'':variantLabel(optionVariants[i]))+'候选来源声明：'+JSON.stringify(sources[i]));
  notes.push(...ruleNotes(variants,bindings,ctx,problem));
  const editors=variants.filter(v=>v.edit),rules=editors.length?editors:variants;
  const requiredValues=rules.map(v=>v.collection?'否':v.field.required===true?(v.field.visibleWhen?'条件必填':'是'):'否');
  let required=requiredValues[0];
  if(requiredValues.some(value=>value!==requiredValues[0])){required='待明确';problem('新增 / 编辑必填声明冲突');}
  if(rules.some(v=>v.field.requiredOnCreate)){notes.push('仅新增必填，需二次配置');ctx.pending(label+'.'+key+'：仅新增必填不能转换为全场景 required');}
  if(!editors.length)notes.push('仅详情页字段声明；未声明新增默认值');
  const defaults=editors.map(v=>fieldDefault(v,ctx.terminal));let initial=defaults[0];
  if(checkbox&&defaults.some(value=>value!==undefined&&typeof value!=='boolean'))problem('复选框默认值须为单值 boolean，保留原值');
  if(defaults.some(value=>!equal(value,initial))){initial=undefined;problem('新增默认值跨页冲突');notes.push('各页新增默认值：'+JSON.stringify(editors.map((variant,index)=>({page:variant.page,...(variant.dialog?{dialog:variant.dialog}:{}),...(defaults[index]===undefined?{declared:false}:{value:defaults[index]})}))));}
  if(ctx.terminal==='mobile'&&editors.some(v=>v.field.type==='datetime'&&!object(v.field.temporal)&&fieldDefault(v,'mobile')===undefined))notes.push('新增默认当前'+(first.dateMode==='day'?'日期':'日期时间')+'；动态规则需二次配置');
  const declaredReadonly=rules.some(v=>v.field.readonly||v.field.disabled||v.field.editable===false);
  if(declaredReadonly)notes.push('原型字段只读 / 禁用，不代表唯一');
  if(!child&&ctx.policy?.field===key&&ctx.policy.readonlyOnEdit===true)notes.push('业务主键规则：已有单据不可改；'+(editors.length&&!declaredReadonly?'新增时可录入':'新增录入仍遵循已声明字段只读 / 禁用及编辑入口约束'));
  if(rules.some(v=>v.collection))notes.push('集合仅展示，未声明行字段编辑校验或默认值');
  for(const v of variants){if(v.field.min!==undefined)notes.push('最小值（含）：'+v.field.min);if(v.field.exclusiveMin!==undefined)notes.push('最小值（不含）：'+v.field.exclusiveMin);if(v.field.formula&&v.field.formula.op!=='case-sum'){const f=v.field.formula;notes.push('原型计算：'+(f.when?'仅当'+conditionText(f.when,bindings,ctx)+'时：':'')+(f.terms||f.factors||[]).map(key=>bindings.get(key)?.[0].field.label||key).join(f.op==='multiply'?' × ':f.op==='sum'?' + ':' '+f.op+' ')+(f.scale!==undefined?'；保留'+f.scale+'位小数':'')+(f.rounding==='half-up'?'；四舍五入':'')+(f.blank==='propagate'?'；参与项任一为空则结果为空':'')+(f.inactive==='blank'?'；条件不满足时结果为空':''));}}
  const uniquePolicy=!child&&ctx.policy?.unique===true&&ctx.policy.field===key;
  check(!(uniquePolicy&&m.unique===false),label+'.'+key+' unique metadata contradicts businessKeyPolicy');
  const unique=m.unique===true||uniquePolicy,reference=m.reference||'';
  if(unique&&!(uniquePolicy&&ctx.policyEvidenceVerified))problem('唯一性声明未通过原始需求中的业务主键证据核验，保留原值待确认');
  if(reference&&unresolvedReference(reference))problem('参照 / 枚举目标包含明确未决声明，保留原值待确认');
  if(unique)check(!['quote','quoteList'].includes(canonical(m.type)||type),label+'.'+key+' reference fields cannot be unique');
  if(reference&&type)check(['quote','quoteList','singleOption','multipleOption'].includes(type),label+'.'+key+' reference requires reference/enum type');
  if(['quote','quoteList','singleOption','multipleOption'].includes(type)&&!reference)problem('参照 / 枚举目标未声明');
  if(['singleOption','multipleOption'].includes(type)&&reference){
   const match=/^(已有|新建)[:：](.+)$/.exec(reference);check(match,label+'.'+key+' enum reference must use 已有: or 新建:');
   if(match[1]==='新建'&&variants.some(v=>v.field.optionSource?.kind==='demo'))problem('新建枚举只有原型演示候选声明（optionSource.kind=demo），不能据此确认业务枚举，保留原值待确认');
   if(match[1]==='新建'){check(ctx.enums.has(match[2]),'new enum is missing: '+match[2]);ctx.usedEnums.add(match[2]);const values=new Set(ctx.enums.get(match[2]).options.map(o=>String(o.code)));for(const option of optionSets.flatMap(flattenOptions))check(values.has(String(option.value)),label+'.'+key+' option missing from new enum');if(initial!==undefined&&initial!==null&&initial!=='')for(const value of Array.isArray(initial)?initial:[initial])check(values.has(String(value)),label+'.'+key+' default missing from new enum');}
  }
  if(['quote','quoteList'].includes(type)&&reference)check(!/^(已有|新建)[:：]/.test(reference),label+'.'+key+' reference cannot use enum declaration');
  if(Array.isArray(initial)&&['singleOption','quote'].includes(canonical(m.type)||type))problem('单值 MDF 字段收到数组默认值，完整保留原数组待确认');
  for(const control of distinctControls){
   if(initial===undefined)continue;
   if(control.control==='reference'){
    if(control.multiple?!Array.isArray(initial):typeof initial!=='string')problem('参照默认值与单 / 多值提交格式不一致，保留原值');
   }else if(control.control==='period'){
    if(typeof initial!=='string')problem('期间单值默认值须为字符串，保留原值');
   }else if(control.range){
    if(!Array.isArray(initial)||![0,2].includes(initial.length)||initial.some(value=>typeof value!=='string'))problem('时间范围默认值须为空数组或两个字符串，保留原值');
   }else if(typeof initial!=='string')problem('时间单值默认值须为字符串，保留原值');
  }
  if(child&&variants.some(v=>v.field.sum===true))notes.push('原型明细合计：全部明细行的'+first.label+'之和');
  if(!child&&ctx.total?.target===key)notes.push('由已声明子表金额汇总');
  if(m.remarks)notes.push(m.remarks);
  rows.push({key,label:first.label,type,semanticType:canonical(m.type)||type,code:outputCode,row:[rows.length+1,first.label,outputCode,TYPES[type]||'待明确',required,m.hidden||hiddenIdentity?'隐藏':'显示',unique?'是':'否',reference,initial===undefined?'':typeof initial==='object'?JSON.stringify(initial):String(initial),[...new Set(notes)].join('；')]});
 }
 return rows;
}
function constraintRows(meta,fields,name,ctx){
 return (meta.uniqueConstraints||[]).map(rule=>{
  const selected=rule.fields.map(key=>{const field=fields.find(item=>item.key===key);check(field,name+' unique constraint uses system-reserved field: '+key);check(!['quote','quoteList'].includes(field.semanticType),name+' reference fields cannot be in unique constraints');return field;});
  if(selected.some(field=>!field.type))ctx.pending(name+'：联合唯一字段类型待明确');
  return [name,selected.map(field=>field.label).join('、'),rule.message||''];
 });
}
export function businessObjectDocuments({terminal,instance,source}){
 check(['pc','mobile'].includes(terminal),'terminal must be pc or mobile');check(object(instance),'instance must be an object');
 const objects=extract(terminal,instance),metadata=own(instance,'businessObjects')?instance.businessObjects:{};validateMeta(metadata,objects,instance.datasets||{});
 const documents=[],names=new Set();
 for(const [dataset,item]of [...objects].sort(([a],[b])=>a.localeCompare(b,'en'))){
  const meta=metadata[dataset]||{},issues=[],pending=message=>{if(!issues.includes(message))issues.push(message);};
  const name=meta.name||item.title,{keys,scenes}=reserved(meta);
  if(!meta.name)pending('业务对象名称未声明，暂用页面标题 / 数据集名称');
  if(!meta.category)pending('业务分类未声明：需要明确档案类或单据类');
  const ctx={terminal,pending,headerBindings:item.fields,reserved:keys,omitted:[],enums:new Map((meta.enums||[]).map(e=>[e.name,e])),usedEnums:new Set(),policy:instance.datasets[dataset].businessKeyPolicy,policyEvidenceVerified:verifiedBusinessKeyEvidence(terminal,instance,dataset,source),total:instance.datasets[dataset].detailTotal};
  const main=prepareFields(item.fields,meta,ctx,name),children=[],uniques=constraintRows(meta,main,name,ctx);
  for(const [source,detail]of item.details){
   const declaration=meta.details?.[source]||{},childName=declaration.name||detail.label;
   if(detail.labels.size>1)pending(source+'：跨页子表名称不一致');
   const fields=prepareFields(detail.fields,declaration,ctx,childName,true);
   children.push({name:childName,code:declaration.code||'',fields});uniques.push(...constraintRows(declaration,fields,childName,ctx));
  }
  for(const enumeration of meta.enums||[])check(ctx.usedEnums.has(enumeration.name),'unused enum does not enrich a bound field: '+enumeration.name);
  const publicReference=meta.publicReference??(meta.category?meta.category==='档案类':undefined);
  const basic=[['业务对象名称',name],['业务对象编码',meta.code||''],['业务分类',meta.category||'待明确：档案类 / 单据类'],['业务场景',scenes.length?scenes.join('、'):meta.scenarios?'无':''],['发布为公共参照',publicReference===undefined?'待明确':publicReference?'是':'否'],['数据权限管控',meta.dataAuth?'是':'否']];
  const structure=[['主表',name,meta.tableCode||'','—','—'],...children.map(child=>['子表',child.name,child.code,name,'一对多'])];
  const parts=['# 业务对象创建需求','> 文档状态：'+(issues.length?'NEEDS_REVIEW':'READY'),...issues.map(issue=>'> 待明确：'+cell(issue)),'## 一、基本信息',table(['项目','填写值'],basic),'## 二、实体结构',table(['层级','表名称','表编码','上级表','关系类型'],structure),'无已声明孙表。','## 三、主表字段',main.length?table(FIELD_HEADER,main.map(f=>f.row)):'无已声明业务字段（系统保留字段已省略）。',children.length?children.map(child=>'## 四、子表字段：'+cell(child.name)+'\n\n'+(child.fields.length?table(FIELD_HEADER,child.fields.map(f=>f.row)):'无已声明业务字段。')).join('\n\n'):'## 四、子表字段\n\n无已声明子表。','## 五、孙表字段','无已声明孙表。',ctx.usedEnums.size?(meta.enums||[]).map(e=>'## 六、新建枚举：'+cell(e.name)+'\n\n'+table(['选项编码','选项名称','排序'],e.options.map((o,i)=>[o.code,o.name,o.sort??i+1]))).join('\n\n'):'## 六、新建枚举\n\n无已声明新建枚举。','## 七、联合唯一约束',uniques.length?table(['所属表','参与字段','重复时的提示语'],uniques):'无已声明联合唯一约束。'];
  if(ctx.omitted.length)parts.push('> 已省略系统保留字段：'+ctx.omitted.map(cell).join('、'));
  parts.push(RULES.trimEnd());
  let safe=/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(dataset)?dataset:'entity-'+createHash('sha256').update(dataset).digest('hex').slice(0,16);
  if(names.has(safe.toLowerCase()))safe+='-'+createHash('sha256').update(dataset).digest('hex').slice(0,12);names.add(safe.toLowerCase());
  documents.push({dataset,name,file:'business-object-requirements/'+safe+'.md',status:issues.length?'NEEDS_REVIEW':'READY',issues,content:parts.join('\n\n')+'\n'});
 }
 return documents;
}
export async function writeBusinessObjectDocuments(out,options){
 const documents=businessObjectDocuments(options);
 if(documents.length)await fs.mkdir(path.join(out,'business-object-requirements'),{recursive:true});
 for(const document of documents)await fs.writeFile(path.join(out,document.file),document.content,'utf8');
 return {version:1,status:!documents.length?'NOT_APPLICABLE':documents.some(d=>d.status==='NEEDS_REVIEW')?'NEEDS_REVIEW':'READY',files:documents.map(d=>d.file),objects:documents.map(({content,...receipt})=>receipt)};
}

/** Describe existing standalone MDF files. This never creates documents or upgrades readiness. */
export async function readBusinessObjectRequirementsDelivery({deliveryDir,manifestSha256}){
 const root=path.resolve(deliveryDir),rootStat=await fs.lstat(root);
 check(rootStat.isDirectory()&&!rootStat.isSymbolicLink(),'delivery must be a regular directory');
 const directory=await fs.realpath(root),manifestPath=path.join(directory,'delivery-manifest.json');
 const manifestStat=await fs.lstat(manifestPath);check(manifestStat.isFile()&&!manifestStat.isSymbolicLink(),'delivery manifest must be a regular file');
 const bytes=await fs.readFile(manifestPath),digest=createHash('sha256').update(bytes).digest('hex'),manifest=JSON.parse(bytes);
 if(manifestSha256!==undefined)check(digest===manifestSha256,'delivery manifest differs from its receipt');
 check(object(manifest),'delivery manifest must be an object');
 const base={version:1,delivery:directory,manifest:{path:manifestPath,sha256:digest,bytes:bytes.length}};
 if(!own(manifest,'businessObjectRequirements'))return {...base,status:'UNDECLARED',files:[],objects:[],separateFilesRequired:null,reason:'交付清单未声明业务对象文档，不能判断是否适用。'};
 const declared=manifest.businessObjectRequirements;
 check(object(declared)&&declared.version===1&&['READY','NEEDS_REVIEW','NOT_APPLICABLE'].includes(declared.status),'invalid businessObjectRequirements declaration');
 check(Array.isArray(declared.files)&&Array.isArray(declared.objects)&&Array.isArray(manifest.files)&&object(manifest.hashes),'document files, objects and manifest hashes are required');
 const safe=name=>typeof name==='string'&&/^business-object-requirements\/[^/\\:\x00-\x1f\x7f]+\.md$/.test(name)&&!name.split('/').some(part=>part==='.'||part==='..');
 check(declared.files.every(safe)&&new Set(declared.files).size===declared.files.length,'unsafe or duplicate business object document paths');
 const declaredMembers=manifest.files.filter(name=>typeof name==='string'&&name.startsWith('business-object-requirements/'));
 check(equal([...declaredMembers].sort(),[...declared.files].sort()),'business object documents differ from manifest members');
 const datasets=new Set(),objects=new Map();
 for(const item of declared.objects){
  check(object(item)&&typeof item.dataset==='string'&&item.dataset&&typeof item.name==='string'&&item.name&&safe(item.file),'invalid business object document binding');
  check(!datasets.has(item.dataset)&&!objects.has(item.file),'duplicate business object document binding');datasets.add(item.dataset);objects.set(item.file,item);
  check(Array.isArray(item.issues)&&item.issues.every(issue=>typeof issue==='string'&&issue),'invalid business object document issues');
  check(item.status===(item.issues.length?'NEEDS_REVIEW':'READY'),'business object status contradicts its issues');
 }
 check(equal([...objects.keys()].sort(),[...declared.files].sort()),'document files and object bindings differ');
 const expected=!objects.size?'NOT_APPLICABLE':[...objects.values()].some(item=>item.status==='NEEDS_REVIEW')?'NEEDS_REVIEW':'READY';
 check(declared.status===expected,'business object aggregate status contradicts its objects');
 const folder=path.join(directory,'business-object-requirements');let entries=[];
 try{const stat=await fs.lstat(folder);check(stat.isDirectory()&&!stat.isSymbolicLink(),'business object document directory must not be a link');entries=await fs.readdir(folder,{withFileTypes:true});}
 catch(error){if(error.code!=='ENOENT')throw error;}
 check(entries.every(entry=>entry.isFile()&&!entry.isSymbolicLink()),'business object documents must be regular files');
 check(equal(entries.map(entry=>'business-object-requirements/'+entry.name).sort(),[...declared.files].sort()),'declared business object document is missing or an undeclared file is present');
 const files=[];
 for(const name of declared.files){
  check(manifest.files.filter(file=>file===name).length===1&&/^[a-f0-9]{64}$/.test(manifest.hashes[name]||''),'document has no unique manifest hash: '+name);
  const file=path.join(directory,name),raw=await fs.readFile(file),hash=createHash('sha256').update(raw).digest('hex'),item=objects.get(name),text=raw.toString('utf8');
  check(hash===manifest.hashes[name],'business object document SHA differs: '+name);
  check(equal([...text.matchAll(/^> 文档状态：(READY|NEEDS_REVIEW)$/gm)].map(match=>match[1]),[item.status]),'document text status differs from manifest: '+name);
  check(equal([...text.matchAll(/^> 待明确：(.*)$/gm)].map(match=>match[1]),item.issues.map(cell)),'document text issues differ from manifest: '+name);
  files.push({path:file,relativePath:name,sha256:hash,bytes:raw.length,dataset:item.dataset,status:item.status});
 }
 check((await fs.readFile(manifestPath)).equals(bytes),'delivery manifest changed during document inspection');
 return {...base,status:declared.status,files,objects:declared.objects.map(item=>({dataset:item.dataset,name:item.name,file:item.file,path:path.join(directory,item.file),status:item.status,issues:[...item.issues]})),separateFilesRequired:files.length>0};
}
