import {validateProtectedField} from './protected-display.mjs';
import crypto from 'node:crypto';
import {analyzeDocumentSource} from './document-source-policy.mjs';
import {documentMarkdownFieldTables,markdownCellValue} from './document-markdown-fields.mjs';
import {DOCUMENT_REFERENCE_OBJECTS,explicitDocumentReferenceObject,namedDocumentReferenceObject,documentListReferenceDeclarations} from './document-reference-objects.mjs';
import {analyzeDocumentReferenceScenario,validateReferenceScenarioMetadata,documentScenarioDefinitionSource,declaredPercentDecimals,declaredCurrencyUnits} from './document-reference-scenarios.mjs';

const stableKey=(scope,label)=>'field_'+(scope==='header'?'h':'d')+'_'+crypto.createHash('sha256').update(scope+'\0'+label).digest('hex').slice(0,10);
const nonCurrentSourceContext=/(?:^|[，,；;：:\r\n])\s*(?:如果|假如|假设|倘若|仅当|除非|若(?:是|启用|使用|需要|选择|存在|有|无|未|已)|(?:当|在)[^，,；;。]{1,50}(?:时|情况下)|只有[^，,；;。]{1,50}才|参考(?:以下|下面|历史|旧版)?示例|(?:示例|举例|例如)(?:[：:]|[^\r\n]*[，,])|历史(?:示例|记录|要求)?\s*[：:]|此前|之前|旧版)/u;
// Explicit field lists and bounded field-property clauses enter draft planning.
// Other prose and fenced data remain in the source for semantic review.
const isNonFieldLabel=label=>/^(?:[0-9]+|[一二两三四五六七八九十百千万]+)?行(?:明确标注的)?(?:演示|示例|模拟)?数据$|^(?:演示|示例|模拟)数据$/u.test(String(label||'').trim());
// Strip merged intake wrappers such as 【来源：prompt.md】 so operational
// prompt text cannot hide a following markdown field list.
export function documentDefinitionSource(source,options={}){return documentScenarioDefinitionSource(source,options);}
function quotedField(text,item){
  let start=item.start-1,end=item.end;
  while(start>=0&&/[^\S\r\n]/u.test(text[start]))start--;
  while(end<text.length&&/[^\S\r\n]/u.test(text[end]))end++;
  return /[“"'‘「]/u.test(text[start]||'')&&/[”"'’」]/u.test(text[end]||'');
}
function fieldDeclarations(text){
  const order='(?:按顺序|依次|顺序固定)';
  const verb='(?:包含|包括|为|是|有)';
  const marker=new RegExp(
    '(表头|主表|表体|明细表?|子表)[ \\t]*(?:字段|列)[ \\t]*(?:[（(][^）)\\r\\n]*[）)][ \\t]*)?(?:'+order+'[ \\t]*)?(?:'+verb+'[ \\t]*[：:]?[ \\t]*|[：:][ \\t]*)'+
    '|(表头|主表|表体|明细表?|子表)[ \\t]*(?:'+order+'[ \\t]*)?(?:'+verb+'[ \\t]*[：:]?[ \\t]*|[：:][ \\t]*)',
    'gu');
  const heading=/^[ \t]*(?:#{1,6}[ \t]+)?(表头|主表|表体|明细表?|子表)字段[ \t]*$/gmu;
  const marks=[...text.matchAll(marker),...text.matchAll(heading)].filter(m=>{
    const scope=m[1]||m[2];
    if(!m[1]&&/^(?:空(?:表|数组)?|\[\])(?=[，,。；;\s]|时|则|$)/u.test(text.slice(m.index+m[0].length)))return false;
    // A bare scope colon is a declaration heading, not an arbitrary noun in data prose.
    const colonOnly=/^[ \t]*[：:][ \t]*$/u.test(m[0].slice(scope.length));
    return !colonOnly||/(?:^|[。；;，,\r\n])[ \t]*(?:#{1,6}[ \t]+)?$/u.test(text.slice(0,m.index));
  }).map(m=>{
    const scope=m[1]||m[2];
    return {index:m.index,start:m.index+m[0].length,scope:/表头|主表/u.test(scope)?'header':'detail',explicitFields:!!m[1]};
  }).sort((a,b)=>a.index-b.index);
  return marks.filter((mark,i,all)=>{
    const labels=declaredFields(text,mark.start,all[i+1]?.index??text.length);
    // Row quantities describe data only in the bare-scope prose form. An
    // explicit 字段/列 declaration or quoted business name remains a real field.
    return mark.explicitFields||!(labels.length&&labels.every(item=>isNonFieldLabel(item.label)&&!quotedField(text,item)));
  });
}
function definitionLine(text){
  let depth=0;
  for(let i=0;i<text.length;i++){
    if(/[（(\[【]/u.test(text[i]))depth++;
    if(/[）)\]】]/u.test(text[i]))depth=Math.max(0,depth-1);
    if(!depth&&/[。；;]/u.test(text[i]))return {text:text.slice(0,i),closed:true};
  }
  return {text,closed:false};
}
function declaredFields(text,start,end){
  const lines=[...text.slice(start,end).matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/gu)].filter(m=>m[0].length),out=[];
  const block=!lines[0]?.[0].trim(),bullet=/^[ \t]*(?:[-*+][ \t]+|\d+[.)、][ \t]*)/u;
  let begun=false,listMode,propertyMode;
  for(const line of lines){
    const raw=line[0].replace(/[\r\n]+$/u,''),at=start+line.index;
    if(!raw.trim()){if(begun)break;continue;}
    const prefix=bullet.exec(raw),offset=prefix?.[0].length||0,content=raw.slice(offset);
    const property=/^[ \t]*([^：:，,。；;\r\n]{1,60}?)[ \t]*[：:]/u.exec(content);
    if(block){
      if(!begun){listMode=!!prefix;propertyMode=!!property;}
      if(listMode!==!!prefix||/^[ \t]*#/u.test(raw))break;
      // A heading followed by one field/property declaration per line is a
      // bounded field block. Description punctuation is not a field separator.
      if(propertyMode){
        if(!property)break;
        const label=trimLabel(property[1]);
        if(!label||/[、]/u.test(label)||/^(?:操作|行为|交互|规则|约束|说明|要求|验证|测试|验收|步骤)(?:说明|要求|规则|流程|步骤)?$|^(?:保存|取消|提交|新增(?:明细)?|删除(?:明细)?|再次打开)$|^(?:点击|单击|双击|必须|不得|不能|请)/u.test(label))break;
        const fieldStart=at+offset+content.indexOf(property[1])+property[1].indexOf(label);
        out.push({label,start:fieldStart,end:fieldStart+label.length});begun=true;continue;
      }
      if(!prefix&&/[：:]/u.test(raw))break;
    }else if(begun&&prefix)break;
    const part=definitionLine(content);
    out.push(...declaredFieldList(part.text,at+offset,text));begun=true;
    if(part.closed&&!(block&&listMode)||!block&&!/[、，,][ \t]*$/u.test(part.text))break;
  }
  return out;
}
const trimLabel=text=>text.trim().replace(/^[，,、：:\s“”‘’"'【\[]+|[，,、\s“”‘’"'\]】]+$/gu,'').trim();
function splitFields(text,start){
  const out=[];let at=0,depth=0;
  for(let i=0;i<=text.length;i++){
    const c=text[i];
    if(/[（(\[【]/u.test(c||'')&&c)depth++;
    if(/[）)\]】]/u.test(c||'')&&c)depth=Math.max(0,depth-1);
    if(i===text.length||depth===0&&/[、，,]/u.test(c||'')){
      const raw=text.slice(at,i),label=trimLabel(raw);
      if(label){const offset=raw.indexOf(label);out.push({label,start:start+at+offset,end:start+at+offset+label.length});}
      at=i+1;
    }
  }
  return out;
}
// A list may end with a natural-language rule in the same sentence. Keep that
// rule in the source; it is not another visible field and is never auto-approved.
function declaredFieldList(text,start,source){
 const items=splitFields(text,start),out=[];
 for(const item of items){
  const unannotated=item.label.replace(/[（(][^（）()]*[）)]/gu,'');
  if(out.length&&/(?:不得|不能|不可|必须|自动(?:相乘|计算|汇总|求和|带出)|保留.{0,8}小数|(?:为|是).{0,30}之和)/u.test(unannotated))break;
  // Coordinating the final list item is declaration syntax, not part of a
  // field label. Parenthesized annotations and explicitly quoted names stay whole.
  if(quotedField(source,item)){out.push(item);continue;}
  let at=0,depth=0;
  const parts=[];
  for(let i=0;i<item.label.length;i++){
   const ch=item.label[i];
   if(/[（(\[【]/u.test(ch))depth++;
   if(/[）)\]】]/u.test(ch))depth=Math.max(0,depth-1);
   const join=!depth?(item.label.startsWith('以及',i)?'以及':/[和与及]/u.test(ch)?ch:null):null;
   if(join&&i>at&&i+join.length<item.label.length){
    const raw=item.label.slice(at,i),label=trimLabel(raw);
    if(label)parts.push({label,start:item.start+at+raw.indexOf(label),end:item.start+at+raw.indexOf(label)+label.length});
    at=i+join.length;i+=join.length-1;
   }
  }
  if(parts.length){
   const raw=item.label.slice(at),label=trimLabel(raw);
   if(label)parts.push({label,start:item.start+at+raw.indexOf(label),end:item.start+at+raw.indexOf(label)+label.length});
   // Unknown coordinated nouns may be one business label. Keep those for
   // semantic review instead of splitting organization/compound names.
   if(parts.every(part=>inferFieldSemantics(part.label).semantic!=='text'))out.push(...parts);
   else out.push(item);
  }else out.push(item);
 }
 return out;
}

// With an explicit detail list, positive field-property clauses before it
// provide a bounded header candidate. Never lift query criteria, historical
// examples, quoted text, or negative actions into editable fields.
function narrativeHeaderFields(text,marks){
 if(marks.some(mark=>mark.scope==='header'))return [];
 const firstDetail=marks.find(mark=>mark.scope==='detail');
 if(!firstDetail)return [];
 const before=text.slice(0,firstDetail.index),out=[],seen=new Set();
 let historical=false;
 const visible=before.replace(/[^\r\n]+/gu,line=>{
  const trimmed=line.trim();
  if(/^#{1,6}\s/u.test(trimmed)){
   historical=/(?:历史|旧版|示例|此前|假设)/u.test(trimmed);
   return line.replace(/[^\r\n]/g,' ');
  }
  return historical||/^>/u.test(trimmed)?line.replace(/[^\r\n]/g,' '):line;
 });
 // Conditions and examples govern all comma/semicolon clauses of their
 // sentence, including wrapped lines. A full stop starts a new scope.
 const context=nonCurrentSourceContext;
 for(const sentence of visible.matchAll(/[^。！？!?]+/gu)){
  if(context.test(sentence[0]))continue;
  for(const clause of sentence[0].matchAll(/[^，,；;\r\n]+/gu)){
   const match=/^\s*([^，,。；;：:\s、]{1,40}?)(非必填|必填|必须填写|可(?:通过(?:日历|日期选择器|日期控件))?(?:选择|选|录入|填写|输入)|(?:允许|支持)(?:选择|录入|填写|输入))(?:[、\s]*(?:唯一|不可重复|可空|非必填|选填))*\s*$/u.exec(clause[0]);
   if(!match)continue;
   const label=trimLabel(match[1]);
   // In "部门不可选" the lexical predicate is "不可选", not "可选"
   // on a field called "部门不". Negation belongs immediately to its
   // predicate; a normal field such as "不良原因" must remain eligible.
   if(!label||seen.has(label)||/(?:不|不能|不可|不允许|不支持|不需要|无需|无须|禁止|禁用|不得|不要|不必|不准|请勿)$/u.test(label)||/[“”"'‘’「」]/u.test(match[1]))continue;
   if(/^(?:页面|列表|详情|表单|系统|用户|操作|记录|字段)$/u.test(label))continue;
   const start=sentence.index+clause.index+clause[0].indexOf(match[1])+match[1].indexOf(label);
   out.push({label,start,end:start+label.length});seen.add(label);
  }
 }
 return out;
}
// These are explicit control declarations, not guesses from business names.
// A raw TreeSelect and a business RefTree are not silently interchanged.
function strictDocumentControl(declaration){
  if(typeof declaration!=='string')return null;
  const value=declaration.trim(),token=value.toLowerCase().replace(/[\s，,、：]/gu,''),multiple=/多选|multiple/u.test(token);
  const objectReference=explicitDocumentReferenceObject(declaration);
  if(objectReference)return {semantic:'reference',proposedType:'select',...objectReference};
  let kind;
  if(/^(?:多选)?(?:树参照|树形参照|reftree)(?:多选|单选|multiple)?$/u.test(token))kind='tree';
  else if(/^(?:多选)?(?:表格参照|表参照|reftable)(?:多选|单选|multiple)?$/u.test(token))kind='table';
  else if(/^(?:多选)?(?:(?:业务)?列表参照|业务参照|参照|reference)(?:多选|单选|multiple)?$/u.test(token))kind='list';
  if(kind)return {semantic:'reference',proposedType:'select',control:'reference',reference:{kind,multiple,...(kind==='tree'?{checkStrictly:false,checkedStrategy:'child'}:{})}};
  if(/^(?:会计|核算|财务)期间(?:参照|选择(?:器)?|控件)?$/u.test(token))return {semantic:'period',proposedType:'select',control:'period',review:'NEEDS_CONFIRMATION',basis:'期间类型已明确，候选及关闭规则需逐项核对'};
  if(/^(?:单值)?(?:勾选|勾选框|复选框|checkbox)$/u.test(token))return {semantic:'boolean',proposedType:'checkbox'};
  if(/^(?:普通)?(?:文本|单行文本|文本输入|text)$/u.test(token))return {semantic:'text',proposedType:'text'};
  if(/^(?:普通)?(?:下拉|下拉单选|下拉选择|下拉选择器|select)$/u.test(token))return {semantic:'category',proposedType:'select',review:'NEEDS_CONFIRMATION',basis:'普通下拉类型已明确，候选来源仍需提供'};
  const type=token.replace(/(?:hh:mm:ss|hh:mm|yyyy-mm-dd|yyyy-mm|精确到)?(?:分钟|分|秒)$/u,'').replace(/hh:mm(?::ss)?$/u,'');
  const modes={日期:'date',date:'date',月份:'month',月选择:'month',month:'month',日期时间:'datetime',datetime:'datetime',纯时间:'time',时间:'time',time:'time',日期范围:'date',日期区间:'date',起止日期:'date',daterange:'date',月份范围:'month',monthrange:'month',日期时间范围:'datetime',datetimerange:'datetime',时间范围:'time',timerange:'time'};
  const temporalKind=Object.hasOwn(modes,type)?modes[type]:Object.hasOwn(modes,token)?modes[token]:null;
  if(!temporalKind)return null;
  const range=/范围|区间|range|^起止日期$/u.test(type),temporal={kind:temporalKind,...(range?{range:true}:{}),...(['time','datetime'].includes(temporalKind)?{precision:/秒|hh:mm:ss/u.test(token)?'second':'minute'}:{})};
  return {semantic:'temporal',proposedType:'text',control:'temporal',temporal};
}

function annotationClauses(text){
 const result=[];let start=0,closing=null;
 const pairs={'“':'”','‘':'’','"':'"',"'":"'"};
 for(let i=0;i<=text.length;i++){
  const ch=text[i];
  if(closing){if(ch===closing)closing=null;continue;}
  if(pairs[ch]){closing=pairs[ch];continue;}
  if(i===text.length||/[，,、；;]/u.test(ch||'')){const part=text.slice(start,i).trim();if(part)result.push(part);start=i+1;}
 }
 return closing?[]:result;
}
export function isGenericDocumentReferenceDeclaration(declaration){
 const head=annotationClauses(String(declaration??''))[0]?.toLowerCase().replace(/[\s：]/gu,'')||'';
 return /^(?:多选)?(?:业务参照|参照|reference)(?:多选|单选|multiple)?$/u.test(head);
}
export function explicitDocumentControl(declaration){
 if(typeof declaration!=='string')return null;
 const direct=strictDocumentControl(declaration);
 if(direct)return direct;
 const clauses=annotationClauses(declaration),head=clauses[0]||'';
 const declarations=clauses.map(strictDocumentControl),objects=declarations.filter(item=>item?.referenceObject);
 let result=strictDocumentControl(head),tail=clauses.slice(1);
 if(objects.length){
  // Object identity and presentation are independent. Only a complete explicit
  // object declaration supplies identity; a more specific UI declaration wins.
  // Two objects or conflicting UI declarations still require source review.
  if(new Set(objects.map(item=>item.referenceObject)).size!==1)return null;
  const controls=declarations.filter(item=>item&&!item.referenceObject);
  if(new Set(controls.map(item=>JSON.stringify(item))).size>1)return null;
  const control=controls[0];
  if(control&&control.control!=='reference'){
   if(!['text','category'].includes(control.semantic)||clauses.some((value,index)=>!declarations[index]))return null;
   return control;
  }
  result=control?{...control,referenceObject:objects[0].referenceObject}:objects[0];
  tail=clauses.filter((value,index)=>!declarations[index]);
 }
 if(!result)return null;
 if(result.control==='reference'){
  const selection=clauses.filter(value=>/单选|多选|multiple/iu.test(value)&&!/^候选|^列|^按/u.test(value)).join(',');
  if(/单选/u.test(selection)&&/多选|multiple/iu.test(selection))return null;
  for(const clause of tail){
   if(/^(?:单选|多选|multiple)$/iu.test(clause))continue;
   if(!/^(?:候选(?:表|项|数据|来源)?|列(?:为|是|定义|包含|包括)|按(?:唯一)?(?:编码|代码|ID|标识|名称|名字)(?:保存|存储|回填|展示|显示))/iu.test(clause))return null;
  }
  if(/多选|multiple/iu.test(selection))result.reference.multiple=true;
  return result;
 }
 if(result.control==='period')return tail.every(value=>/^(?:候选|\d{4}-\d{2})/u.test(value))?result:null;
 if(result.control!=='temporal')return null;
 const precisions=[],formats=[];
 for(const clause of tail){
  const precision=/^(?:精确到|精度(?:为)?)?(分钟|分|秒)(?:精度)?$/u.exec(clause);
  if(precision){precisions.push(precision[1]==='秒'?'second':'minute');continue;}
  const format=/^(?:(?:显示|保存)(?:(?:及|和|与)(?:显示|保存))?)?格式(?:为|是)?\s*(YYYY-MM-DD HH:mm(?::ss)?|HH:mm(?::ss)?|YYYY-MM-DD|YYYY-MM)$/iu.exec(clause);
  if(format){formats.push(format[1].toLowerCase());continue;}
  return null;
 }
 const {kind}=result.temporal;
 for(const format of formats){
  const valid=kind==='datetime'?/^yyyy-mm-dd hh:mm(?::ss)?$/u.test(format):kind==='time'?/^hh:mm(?::ss)?$/u.test(format):kind==='date'?format==='yyyy-mm-dd':format==='yyyy-mm';
  if(!valid)return null;
  if(['datetime','time'].includes(kind))precisions.push(format.endsWith(':ss')?'second':'minute');
 }
 if(precisions.length){
  if(!['datetime','time'].includes(kind)||new Set(precisions).size!==1)return null;
  result.temporal.precision=precisions[0];
 }
 return result;
}
function explicitFieldAnnotation(text){
 const declared=explicitDocumentControl(text);
 if(declared)return declared;
 const combined=/^(文本|字符串|text|数字|数值|number|金额|money|日期|date|多行文本|textarea)[ \t]*(?:(?:[，,、][ \t]*)?(?:必填|非必填|可空|唯一|全局唯一|只读)[ \t]*)+$/iu.exec(text.trim());
 if(combined){
  const {type}=resolveDocumentInputType(combined[1]);
  if(type)return {proposedType:type,semantic:type==='money'?'amount':type==='number'?'quantity':type==='date'?'date':'text',review:'NEEDS_CONFIRMATION',basis:'原文明确字段类型及规则注释；必填、唯一与只读范围仍须语义审查'};
 }
 const clauses=annotationClauses(text),head=clauses[0]||'';
 if(/^会计期间选择(?:器)?$/u.test(head)&&clauses.slice(1).every(value=>/^(?:候选|\d{4}-\d{2})/u.test(value)))
  return {semantic:'period',proposedType:'select',control:'period',review:'NEEDS_CONFIRMATION',basis:'期间类型已明确，候选及关闭规则需逐项核对'};
 if(/^(?:多行|多行文本|多行输入)$/u.test(text.trim()))return {semantic:'note',proposedType:'textarea'};
 const dropdown=/^(.+?)(?:下拉|下拉单选|下拉选择)$/u.exec(text.trim());
 if(dropdown){
  const values=dropdown[1].split(/[\/、|]/u).map(value=>value.trim());
  if(values.length>1&&values.every(value=>value&&!/[，,；;。]|待定|待确认|或者|或使用/u.test(value))&&new Set(values).size===values.length)
   return {semantic:'category',proposedType:'select',options:values.map(value=>({value,label:value}))};
 }
 // Strip only complete, recognized field-property annotations. Their business
 // predicates remain review work; this function never signs or enforces them.
 if(clauses.length&&clauses.every(value=>/^(?:必填|非必填|可空|唯一|全局唯一|只读|(?:已有|现有|已保存)(?:单据|记录)(?:的)?(?:编码|编号|单号)?(?:不可|不能|不得)(?:修改|改|更改))$/u.test(value)))
  return {review:'NEEDS_CONFIRMATION',basis:'字段规则注释已与显示名称分离，必填、唯一及只读范围仍须语义审查'};
 return null;
}
const categorySourceCache=new Map();
function categorySourceControl(label,source){
 if(!['类型','能源类型','用能类型'].includes(label)||!source)return null;
 const text=documentDefinitionSource(String(source),{preserveFences:true});
 let policy=categorySourceCache.get(text);
 if(!policy){policy=analyzeDocumentSource(text);categorySourceCache.set(text,policy);if(categorySourceCache.size>8)categorySourceCache.delete(categorySourceCache.keys().next().value);}
 if(['provided','pending'].includes(policy.dictionary.status))return {proposedType:'select',control:'reference',reference:{kind:'list',multiple:false},basis:'原文本地类型字典绑定已有列表参照；候选与回填只取本次已审字典，未决字典保留空态'};
 if(policy.demoFacts.status==='provided')return {proposedType:'select',basis:'原文给定有限类型样例，保存其原值；样例数量不决定业务档案结构'};
 return null;
}
function inferFieldSemanticsBase(label,{scope='header',source,start=0,end=label.length,terminal='pc'}={}){
  const field={key:stableKey(scope,label),scope,...(scope==='detail'?{collection:'lines'}:{}),label,semantic:'text',proposedType:'text',source:{kind:'text',start,end},sourceQuote:label,basis:'字段名推断，允许显式配置覆盖',review:'INFERRED'};
  const annotation=/^(.*?)[（(]([^（）()]*)[）)]$/u.exec(label);
  const annotationType=annotation&&/(?:会计|核算|财务)期间$/u.test(annotation[1].trim())?annotation[2].replace(/^期间(?=参照|选择)/u,'会计期间'):annotation?.[2];
  const declared=annotation&&explicitFieldAnnotation(annotationType);
  if(declared){
    label=annotation[1].trim()||label;
    if(terminal!=='mobile'&&declared.control==='reference'&&isGenericDocumentReferenceDeclaration(annotation[2])){
      const object=namedDocumentReferenceObject(label);
      if(object)Object.assign(declared,object,{reference:{...object.reference,multiple:declared.reference.multiple}});
    }
    Object.assign(field,declared,{label,basis:declared.basis||'字段原文明确声明控件类型；候选及列定义按来源配置'});
    if(declared.control==='reference')Object.assign(field,{review:'NEEDS_CONFIRMATION',basis:'参照结构已明确，候选来源'+(declared.reference.kind==='table'?'和表格列定义':'')+'仍需提供'});
    if(declared.proposedType)return field;
  }else if(annotation&&/参照|TreeSelect|RefTableTree|日期时间|日期区间|起止日期|范围|精度|格式|下拉|勾选|复选|checkbox/iu.test(annotation[2])){
    Object.assign(field,{review:'NEEDS_CONFIRMATION',pendingProperties:['controlAnnotation'],basis:'字段控件注释未能无冲突地映射为已支持类型，须核对原文后裁决'});
    return field;
  }
  const objectDeclaration=explicitDocumentReferenceObject(label);
  if(objectDeclaration){Object.assign(field,{semantic:'reference',proposedType:'select',...objectDeclaration,review:'NEEDS_CONFIRMATION',basis:'对象参照声明保留身份；展示结构及真实候选须按来源确定'});return field;}
  const temporalSuffix=label.match(/(?:日期时间范围|日期范围|日期区间|起止日期|时间范围|月份范围|日期时间|月份)$/u)?.[0];
  if(temporalSuffix){
    const declaredTemporal=explicitDocumentControl(temporalSuffix);
    // An explicit date-range suffix stays a calendar interval even when its
    // business label mentions a period. Other temporal-name inference is unchanged.
    const explicitDateRange=declaredTemporal?.temporal?.kind==='date'&&declaredTemporal.temporal.range===true;
    if(explicitDateRange||!/会计|核算|财务|期间/u.test(label)){
      Object.assign(field,declaredTemporal,{basis:'字段名明确时间粒度，允许显式配置覆盖'});return field;
    }
  }
  // Trip intervals use the existing range picker. Do not reinterpret arbitrary
  // 时间/期间 labels or the independent accounting-period control contract.
  if(/(?:出差|差旅|行程)期间$/u.test(label)){
    Object.assign(field,explicitDocumentControl('日期区间'),{basis:'出差或行程的期间为业务日期区间；显式控件声明优先'});return field;
  }
  if(/备注|说明|描述|自由文本|文本输入/u.test(label)){field.semantic=/备注/u.test(label)?'note':'text';field.proposedType=/备注/u.test(label)?'textarea':'text';return field;}
  const unit=/[（(]\s*(kWh|kW·h|m³|m3|kg|吨|小时|件|个|L|升|元)\s*[）)]/iu.exec(label);
  if(unit)field.unit=unit[1];
  if(/(?:会计|核算|财务)期间$/u.test(label)){Object.assign(field,{semantic:'period',proposedType:'select',control:'period',review:'NEEDS_CONFIRMATION',basis:'会计期间候选和关闭状态仍须来自原文或实际档案'});}
  else if(/(?:期间|账期|年月)$/u.test(label)){Object.assign(field,{review:'NEEDS_CONFIRMATION',basis:'业务期间、固定账期和月份须按原文区分，不能由词尾推为会计期间'});}
  else if(/日期|发生日|业务日/u.test(label)){Object.assign(field,{semantic:'date',proposedType:'date'});}
  else if(/编号|单号|编码/u.test(label)){Object.assign(field,{semantic:'code'});}
  else if(terminal!=='mobile'&&namedDocumentReferenceObject(label)){
    Object.assign(field,{semantic:'reference',proposedType:'select',...namedDocumentReferenceObject(label),review:'NEEDS_CONFIRMATION',basis:'对象身份与参照结构独立；展示、候选和实际企业档案绑定须按来源确定'});
    const lists=source?documentListReferenceDeclarations(source,{definitions:documentDefinitionSource(source)}).filter(item=>item.labels.includes(label)):[];
    if(lists.length===1){field.reference={kind:'list',multiple:false};field.basis='原文明确业务列表展示优先于对象默认树；候选来源仍需提供';}
    else if(lists.length>1){delete field.control;delete field.reference;delete field.referenceObject;field.proposedType='unresolved';field.pendingProperties=['controlAnnotation'];field.basis='同一对象存在多处列表参照声明，须核对范围后裁决';}
  }
  else if(/(?:组织|部门|公司|供应商|客户|经办人|负责人|员工|人员|物料|仓库|币种)$/u.test(label)){Object.assign(field,{semantic:'reference',proposedType:'select',control:'reference',review:'NEEDS_CONFIRMATION',basis:'对象名称建议离线单选参照；候选来源待提供，演示候选须标注'});}
  else if(/税率|百分比|比例|[%％]/u.test(label)){Object.assign(field,{semantic:'percentage',proposedType:'number',percentage:{storage:'ratio',decimals:2},precision:6,unit:'%'});}
  else if(/单价|价格|成本价/u.test(label)){Object.assign(field,{semantic:'unit-price',proposedType:'number',precision:4});}
  else if(/金额|费用|价税合计/u.test(label)){Object.assign(field,{semantic:'amount',proposedType:'money',precision:2});}
  else if(/数量|用量|重量|时长|面积|里程/u.test(label)){Object.assign(field,{semantic:'quantity',proposedType:'number',precision:4});}
  else if(/(?:类型|类别|分类)$/u.test(label)){Object.assign(field,{semantic:'category',review:'NEEDS_CONFIRMATION',basis:'类别名称不证明业务参照；有限选项可使用普通Select，候选来源须明确'},terminal!=='mobile'?categorySourceControl(label,source):null);}
  else if(/^项目$/u.test(label)){Object.assign(field,{review:'NEEDS_CONFIRMATION',basis:'项目所指业务对象或候选来源未明确，暂保留文字'});}
  return field;
}
export function inferFieldSemantics(label,options={}){
 const field=inferFieldSemanticsBase(label,options);
 if(options.terminal==='mobile')return field;
 if(options.source&&!field.percentage&&['number','money'].includes(field.proposedType)){
  const units=declaredCurrencyUnits(field,options.source);
  if(units.length===1&&(!field.unit||field.unit===units[0]))field.unit=units[0];
  else if(units.length){field.review='NEEDS_CONFIRMATION';field.pendingProperties=[...(field.pendingProperties||[]),'unit'];field.basis='字段单位声明有冲突，需核对原文';}
 }
 if(field.percentage&&options.source){
  const limits=declaredPercentDecimals(field,options.source);
  if(limits.length===1){field.percentage.decimals=limits[0];field.precision=limits[0]+(field.percentage.storage==='ratio'?2:0);}
  if(limits.length>1){field.pendingProperties=['precision'];field.review='NEEDS_CONFIRMATION';field.basis='原文明示的百分数小数位限制冲突，需确认后采用';}
 }
 const analysis=analyzeDocumentReferenceScenario(field,{source:options.source||field.sourceQuote,scope:options.scope||field.scope});
 // Source diagnostics may explain an invalid annotation, but cannot turn it
 // back into an executable control after the annotation parser rejected it.
 if(field.pendingProperties?.includes('controlAnnotation')){
  if(analysis.status!=='NOT_REFERENCE')field.referenceScenario=analysis.scenario;
  return field;
 }
 if(analysis.declaredControl){
  if(['number','money'].includes(field.proposedType)&&!['number','money'].includes(analysis.field.proposedType)){
   for(const key of ['precision','percentage','unit','unitSource'])delete field[key];
  }
  for(const key of ['control','reference','referenceObject','referenceScenario','temporal'])delete field[key];
  Object.assign(field,analysis.field);field.basis='字段原文明确区分普通枚举、会计期间或时间粒度';
  field.pendingProperties=(field.pendingProperties||[]).filter(key=>key!=='referenceScenario');
  if(!field.pendingProperties.length&&(analysis.field.optionSource?.kind==='provided'||analysis.field.temporal?.min))field.review='INFERRED';
  return field;
 }
 if(analysis.status==='NOT_REFERENCE')return field;
 field.semantic='reference';field.referenceScenario=analysis.scenario;
 if(field.control==='reference'||!field.pendingProperties?.includes('controlAnnotation')&&analysis.status==='SUPPORTED'&&analysis.reference?.kind){field.control='reference';field.proposedType='select';}
 if(field.control==='reference'&&analysis.reference&&Object.keys(analysis.reference).length)field.reference=analysis.reference;
 if(analysis.referenceObject&&field.control==='reference')field.referenceObject=analysis.referenceObject;
 if(analysis.status==='NEEDS_REVIEW'){
  field.review='NEEDS_CONFIRMATION';field.pendingProperties=field.pendingProperties?.includes('controlAnnotation')?field.pendingProperties:[...new Set([...(field.pendingProperties||[]),'referenceScenario'])];
  field.basis=analysis.pending.map(item=>item.message).join(' ');
 }
 return field;
}
function declaredReadonlyFieldClauses(source,declared=[]){
  const definitions=documentDefinitionSource(source),tables=documentMarkdownFieldTables(definitions),marks=fieldDeclarations(tables.definitions);
  // Office paragraphs and their physical field table are separate extractions.
  // Accept parser-owned names explicitly instead of requiring a synthetic prose list.
  const labels=new Set([...tables.rows.map(item=>item.label),...declared.map(item=>typeof item==='string'?item:item.label||item.name).filter(Boolean)]),annotations=[];
  for(let i=0;i<marks.length;i++)for(const item of declaredFields(tables.definitions,marks[i].start,marks[i+1]?.index??definitions.length)){
    const field=inferFieldSemantics(item.label,{scope:marks[i].scope});labels.add(field.label);
    if(field.label!==item.label&&/只读/u.test(item.label))annotations.push(item.label);
  }
  // A natural-language field list remains a declaration when Office parsing has
  // no physical field table. Audit-only predicates must not disable the page.
  for(const match of definitions.matchAll(/字段(?:分别)?(?:是|为|有|含|包括|包含)?[：:]\s*([^。\n；;]+)/gu)){
    for(const label of match[1].split(/[、，,]/u).map(value=>value.trim()))if(label&&label.length<=24&&!/[：:；;]|不可编辑|只读/u.test(label))labels.add(label);
  }
  // These named audit subjects are field declarations even without a separate
  // list. This does not exempt 页面/表单/所有字段 or unknown subjects.
  for(const match of definitions.matchAll(/(?:^|[。；;，,\r\n])\s*((?:(?:创建人|创建者|创建时间|修改人|修改者|修改时间|更新人|更新时间)(?:、|和|及|与|以及)?)+)(?:均|都)?(?:为|是)?(?:只读|不可编辑|不允许编辑|禁止编辑)/gu)){
    for(const label of match[1].split(/、|以及|和|及|与/u).filter(Boolean))labels.add(label);
  }
  const escape=value=>value.replace(/[.*+?^\u0024{}()|[\]\\]/g,'\\$&');
  // Only a complete clause naming an actual declared field is local. Unknown
  // subjects and whole-page/all-field prohibitions retain the existing gate.
  const names=[...labels].filter(label=>label&&!/^(?:页面|详情|字段|所有字段|全部字段|表单|单据)$/u.test(label));
  const patterns=names.map(label=>new RegExp(
    '^(?:[-*+][ \\t]+|\\d+[.)、][ \\t]*)?(?:仅|只有)?(?:(?:表头|表体|明细行|明细)(?:的)?)?(?:字段)?[“「"]?'+escape(label)+'[”」"]?(?:字段|列|单元格)?[ \\t]*(?:为|是|保持|设置为|[：:])?[ \\t]*'+
    '(?:只读|仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)(?:值|文本|展示|模式|状态)?$','u'));
  // Coordinated subjects share one predicate. Every name must be declared;
  // an unknown subject or a page-wide subject keeps the conservative page gate.
  if(names.length){
    const named='(?:字段)?[“「"]?(?:'+names.map(escape).sort((a,b)=>b.length-a.length).join('|')+')[”」"]?(?:字段|列|单元格)?';
    patterns.push(new RegExp('^(?:[-*+][ \\t]+|\\d+[.)、][ \\t]*)?(?:仅|只有)?'+named+'(?:[ \\t]*(?:、|以及|和|及|与)[ \\t]*'+named+')+[ \\t]*(?:均|都)?(?:为|是|保持|设置为|[：:])?[ \\t]*(?:只读|仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)(?:值|文本|展示|模式|状态)?$','u'));
  }
  // “回填同一行的只读单位字段” describes an existing field, even when
  // embedded in a selection instruction. Erase only that local adjective;
  // a separate page prohibition or an unknown readonly subject remains.
  const attributes=names.map(label=>new RegExp('只读(?:的)?[“「"]?'+escape(label)+'[”」"]?(?=字段|列|单元格|应|需|须|保持|对应|[、，,。；;\\s]|$)','gu'));
  attributes.push(...annotations.map(value=>new RegExp(escape(value),'gu')));
  return value=>{
    if(patterns.some(pattern=>pattern.test(value)))return true;
    let rest=value;for(const pattern of attributes)rest=rest.replace(pattern,'');
    return rest!==value&&!/(?:只读|仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)/u.test(rest);
  };
}

export function documentOperationIntent(source,{declaredFields=[]}={}){
  // Shared by suggestDocumentFields and Office attachParsedRequirement.
  // Procedural wrappers such as 只读副本 / 只读保留 describe input copies or
  // retained evidence, not the generated page. Verification meta-instructions
  // such as 不要误判只读 / 不得把可编辑单据误判成只读详情页 are classification
  // gates, not page prohibitions. Named field prohibitions stay in their
  // field scope; genuine page prohibitions still win.
  const text=String(source??''),definitions=documentDefinitionSource(text),clauses=[],queryOnlyClauses=new Set(),headings=[];let at=0,depth=0,sentenceStart=0;
  // Recognize only an affirmative page purpose, using the existing business-source,
  // clause, quotation and deferred-context boundaries. A query button or field
  // capability does not make the whole document read-only.
  const pageQueryOnly=(value,start,end)=>{
    const match=/(?:(?:页面|表单|整张单据|详情(?:页面|页)?|浏览(?:页面|页)?)(?:为|是)?仅(?:用于|供)(?:查询|查看|浏览)|仅(?:用于|供)(?:查询|查看|浏览)(?:的)?(?:页面|表单|详情(?:页面|页)?)|^仅(?:用于|供)(?:查询|查看|浏览)$)/u.exec(value);
    if(!match||definitions.slice(start,end).trim()!==value||/^>/u.test(value)||headings.at(-1)?.deferred)return false;
    if(nonCurrentSourceContext.test(text.slice(sentenceStart,end))||quotedField(value,{start:match.index,end:match.index+match[0].length}))return false;
    return !/(?:并非|并不|不是|不再|不应|不要|不得|不可|不能|不允许|不需要|无需|无须|禁止|误判(?:为|成)?)[^，。；;]{0,30}$|不$/u.test(value.slice(0,match.index));
  };
  for(let i=0;i<=text.length;i++){
    const ch=text[i];if(/[（(]/u.test(ch||''))depth++;if(/[）)]/u.test(ch||''))depth=Math.max(0,depth-1);
    if(i===text.length||!depth&&/[。；;，,\r\n]/u.test(ch||'')){
      const clause=text.slice(at,i).trim();
      if(clause){
        const heading=/^(#{1,6})\s+(.+)$/u.exec(clause);
        if(heading){const level=heading[1].length;while(headings.length&&headings.at(-1).level>=level)headings.pop();headings.push({level,deferred:/历史|旧版|以往|未来|后续|将来/u.test(heading[2])||headings.at(-1)?.deferred===true});}
        clauses.push(clause);if(pageQueryOnly(clause,at,i))queryOnlyClauses.add(clause);
      }
      at=i+1;if(ch==='。')sentenceStart=at;
    }
  }
  const readonlyPattern=/(?:只读(?!副本)|仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)/u;
  const pageReadonly=/(?:页面|详情|字段|表单|浏览态).{0,12}(?:只读|仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)|(?<!误判成)(?:只读|仅供查看)(?:的)?(?:页面|详情|字段|表单)/u;
  const metaReadonlyInstruction=/(?:不要)?误判(?:只读|成只读)|(?:不得|不要|不可)(?:再)?把.{0,40}误判成只读/u;
  const retainedEvidenceReadonly=/(?:只读副本|只读保留|输入是只读|(?:旧)?(?:请求|T0|证据)(?:、|和|及|与)*.{0,20}只读保留)/u;
  const withoutMetaInstruction=value=>value
    .replace(/不要误判只读/gu,'')
    .replace(/(?:不得|不要|不可)(?:再)?把.{0,40}误判成只读(?:详情(?:页|页面)?)?/gu,'')
    .replace(/误判成只读(?:详情(?:页|页面)?)?/gu,'');
  const proceduralReadonly=value=>{
    if(metaReadonlyInstruction.test(value)){
      const rest=withoutMetaInstruction(value);
      return !pageReadonly.test(rest)&&!readonlyPattern.test(rest);
    }
    return retainedEvidenceReadonly.test(value)&&!pageReadonly.test(value);
  };
  // A read-only inspection of development evidence is an execution instruction.
  // Remove only that bounded inspection phrase, never an independent page ban.
  const withoutOperationalReadonly=value=>value.replace(/(?:以只读方式|只读(?:模式下|地)?)(?:核对|检查|查阅|读取|查看|校验|审阅|检索)(?:(?!只读|禁止编辑|不允许编辑|不能编辑)[^，,。；;\r\n]){0,60}?(?:参照元数据|元数据|DevServer(?:接口|响应|结果)?|源码|源文件|文件|日志|文档|资料|API(?:返回|响应)?|接口(?:返回|响应)?)(?:信息|内容|证据)?/giu,(match,offset)=>
    /(?:页面|界面|(?:详情|列表|编辑|新增|浏览)(?:页面|页)?|表单|字段)(?:为|是|保持|采用)?$/u.test(value.slice(0,offset).trim())?match:'');
  const fieldReadonly=declaredReadonlyFieldClauses(source,declaredFields);
  const readonlyClause=value=>readonlyPattern.test(withoutOperationalReadonly(value))||queryOnlyClauses.has(value);
  const readonlyClauses=clauses.filter(value=>readonlyClause(value)&&!proceduralReadonly(value)&&!fieldReadonly(value));
  const scopedReadonly=value=>{
    const match=value.match(/^(.*?)(?:详情(?:浏览)?|浏览)(?:页面|页|态)?(?:为|是|保持|采用|使用|展示|显示)?(?:只读|仅供查看|仅供浏览|仅用于查询|仅用于查看|仅用于浏览|仅供查询|只能浏览|禁止编辑|不允许编辑|不支持编辑|不能编辑|不可编辑)(?:值|文本|展示|模式|状态)?$/u);
    return Boolean(match&&!/(?:录入|填写|编辑|新增|新建|表单)/u.test(match[1]));
  };
  const explicitEditing=clauses.some(value=>!readonlyClause(value)&&/录入|填写|编辑|新增|新建|表单/u.test(value.replace(/(?:禁止|禁用|不能|不可|不允许|不支持|无需|无须|不需要|不要)(?:再)?(?:录入|填写|编辑|新增|新建|表单)(?:(?:、|和|及|与)(?:录入|填写|编辑|新增|新建|表单))*/gu,'')));
  const readonly=readonlyClauses.length>0&&(!explicitEditing||readonlyClauses.some(value=>!scopedReadonly(value)));
  return {explicitEditing,readonly,editing:explicitEditing&&!readonly};
}
function markdownFieldSuggestion(item,source){
 const field=inferFieldSemantics(item.label,{scope:item.scope,source,start:item.source.cells.name.start,end:item.source.cells.name.end});
 Object.assign(field,{source:item.source,sourceQuote:item.sourceQuote,sourceRef:'markdown:L'+item.source.line,
  review:'NEEDS_CONFIRMATION',basis:'原文 Markdown 字段表；类型、选项及说明仍须逐项语义审查'});
 const type=markdownCellValue(item.source.cells.type),primitive={text:'text',文本:'text',字符串:'text',number:'number',数值:'number',数字:'number',小数:'number',money:'money',金额:'money',date:'date',日期:'date',textarea:'textarea',多行文本:'textarea',select:'select',枚举:'select',下拉:'select'};
 if(type){
  const declaration=/(?:会计|核算|财务)期间$/u.test(field.label)?type.replace(/^期间(?=参照|选择)/u,'会计期间'):type;
  const object=field.referenceObject,declared=['date','日期'].includes(type)?null:explicitDocumentControl(declaration);
  if(declared||Object.hasOwn(primitive,type)){
   for(const key of ['control','reference','referenceObject','temporal','precision','percentage'])delete field[key];
   if(declared){
    Object.assign(field,declared);
    if(declared.control==='reference'&&!declared.referenceObject&&object)field.referenceObject=object;
   }else Object.assign(field,{proposedType:primitive[type],semantic:primitive[type]==='money'?'amount':primitive[type]==='number'?'quantity':primitive[type]==='date'?'date':'text',...(primitive[type]==='money'?{precision:2}:{})});
  }else{
   for(const key of ['control','reference','referenceObject','temporal','precision','percentage'])delete field[key];
   field.proposedType='unresolved';field.pendingProperties=['type'];field.basis='原文 Markdown 字段类型尚未支持，保留原格待审：'+type;
  }
 }
 const options=markdownCellValue(item.source.cells.options);
 if(options){
  try{
   const value=JSON.parse(options);if(!Array.isArray(value))throw Error('Options must be a JSON array');
   field.options=value;field.optionSource={kind:'provided',label:'需求 Markdown 原格显式选项',sourceRef:field.sourceRef+'.options'};
  }catch{
   field.options=[];field.pendingProperties=[...(field.pendingProperties||[]),'options'];
   field.basis='原文 Markdown 选项格不是合法 JSON 数组，原格保留待审；不替换为演示候选';
  }
 }
 // The final Markdown row locator owns the row and its scoped prose. The
 // provisional name-cell text locator may stop at the heading, so bind again
 // after original type/options parsing with the same scope used by validation.
 const analysis=analyzeDocumentReferenceScenario(field,{source,scope:item.scope});
 if(analysis.status!=='NOT_REFERENCE'||field.referenceScenario!=null)field.referenceScenario=analysis.scenario;
 if(field.control==='reference'){
  if(analysis.reference&&Object.keys(analysis.reference).length)field.reference=analysis.reference;
  if(analysis.referenceObject)field.referenceObject=analysis.referenceObject;
 }
 const pending=(field.pendingProperties||[]).filter(property=>property!=='referenceScenario');
 if(analysis.status==='NEEDS_REVIEW'){
  pending.push('referenceScenario');
  field.basis+='；'+analysis.pending.map(item=>item.message).join(' ');
 }
 if(pending.length)field.pendingProperties=pending;else delete field.pendingProperties;
 return field;
}
function parsedMarkdownProperties(field){
 const properties={};
 for(const property of ['type','options']){
  const cell=field.source.cells[property];if(!cell?.raw)continue;
  const quote=cell.raw,source={kind:'markdown-field-table',line:field.source.line,start:cell.start,end:cell.end,property};
  const evidence={source,quote,evidenceId:'markdown:L'+field.source.line+'.'+property};
  let value=markdownCellValue(cell),status='confirmed',decision=null;
  if(property==='options'){
   try{value=JSON.parse(value);if(!Array.isArray(value))throw Error('Not an array');}
   catch{status='pending';value=null;decision={kind:'invalid-structured-options'};}
  }
  properties[property]={status,value,alternatives:[{value,sources:[evidence]}],sources:[evidence],decision};
 }
 return properties;
}

// A currency declaration can bind arbitrary business names, but only when every
// subject selects one declared field. A shared suffix, a sample value or a
// neighbouring amount is not a field declaration.
function applyNamedMoneyDeclarations(fields,prose){
  const declarations=new Map();
  let deferredLevel=0;
  for(const line of prose.replace(/<!--[\s\S]*?(?:-->|$)/gu,' ').split(/\r?\n/u)){
    const heading=/^\s*(#{1,6})\s+(.+)$/u.exec(line);
    if(heading){
      if(deferredLevel&&heading[1].length<=deferredLevel)deferredLevel=0;
      if(!deferredLevel&&/历史|旧版|以往|未来|后续|假设|示例/u.test(heading[2]))deferredLevel=heading[1].length;
      continue;
    }
    if(deferredLevel||/^\s*>/u.test(line))continue;
    for(const sentence of line.split(/[。！？]/u)){
      if(nonCurrentSourceContext.test(sentence))continue;
      const rule=/^\s*(?:[-*]\s+)?([^，,；;：:|]+?)(?:都|均)?(?:以(人民币元|万元|美元|欧元|元)(?:计|为单位)|单位(?:为|是)(人民币元|万元|美元|欧元|元))[，,]\s*保留([0-9零一二两三四五六七八九])位小数(?=[，,]|\s*$)/u.exec(sentence);
      if(!rule)continue;
      const subjects=rule[1].split(/以及|和|与|及|、/u).map(s=>s.trim());
      const matches=subjects.map(name=>fields.filter(f=>name===f.label||
        (f.scope==='header'?['表头','主表']:['明细','表体']).some(scope=>name===scope+f.label)));
      if(matches.some(group=>group.length!==1))continue;
      const digit=rule[4].replace('两','二');
      const spec={unit:rule[2]||rule[3],precision:/^\d$/u.test(digit)?Number(digit):'零一二三四五六七八九'.indexOf(digit)};
      for(const [field] of matches){
        const prior=declarations.get(field);
        if(prior===undefined)declarations.set(field,spec);
        else if(prior&&(prior.unit!==spec.unit||prior.precision!==spec.precision))declarations.set(field,null);
      }
    }
  }
  for(const [field,spec] of declarations){
    if(field.control||field.options||field.pendingProperties?.length||field.source.cells?.type?.raw||
       !['amount','text'].includes(field.semantic)||!['text','money'].includes(field.proposedType))continue;
    if(!spec||field.unit&&field.unit!==spec.unit){
      field.review='NEEDS_CONFIRMATION';field.pendingProperties=['precision'];field.basis='具名金额声明冲突，须核对原文';continue;
    }
    if(analyzeDocumentReferenceScenario(field,{source:prose,scope:field.scope}).declaredControl)continue;
    Object.assign(field,{semantic:'amount',proposedType:'money',...spec,basis:'原文明确指定该字段的金额单位和小数位数'});
  }
}

export function suggestDocumentFields(source){
  source=String(source??'');const definitions=documentDefinitionSource(source);
  const tables=documentMarkdownFieldTables(definitions),prose=tables.definitions;
  const marks=fieldDeclarations(prose),fields=[];
  for(const item of narrativeHeaderFields(prose,marks)){
    const field=inferFieldSemantics(item.label,{scope:'header',source,...item});
    field.review='NEEDS_CONFIRMATION';
    field.basis='原文明确字段录入或属性；明细声明前的表头归属及业务规则仍须语义审查';
    fields.push(field);
  }
  for(let i=0;i<marks.length;i++){
    const {scope,start}=marks[i];
    for(const item of declaredFields(prose,start,marks[i+1]?.index??source.length)){
      if(!item.label||/^(?:以及|和|及|字段|包含|包括)$/u.test(item.label))continue;
      const field=inferFieldSemantics(item.label,{scope,source,...item});
      fields.push(field);
    }
  }
  fields.push(...tables.rows.map(item=>markdownFieldSuggestion(item,source)));
  applyNamedMoneyDeclarations(fields,prose);
  fields.sort((a,b)=>a.source.start-b.source.start);
  const seen=new Map();
  for(const field of fields){
    const key=field.key,count=seen.get(key)||0;seen.set(key,count+1);
    if(count){field.key+='_'+count;field.review='NEEDS_CONFIRMATION';field.basis='同一作用域字段重名，保留两处来源待确认';}
  }
  const header=fields.filter(f=>f.scope==='header'),detail=fields.filter(f=>f.scope==='detail');
  const firstDeclaration=Math.min(marks[0]?.index??definitions.length,tables.blocks[0]?.start??definitions.length);
  const beforeFields=definitions.slice(0,firstDeclaration);
  // Scan the whole business definition so “可在原生预览中编辑并保存” after a
  // field list still counts as explicit editing. A scoped read-only detail
  // remains compatible with a separate editor; global prohibitions still win.
  const {readonly,editing}=documentOperationIntent(definitions);
  const query=/查询|台账|列表/u.test(beforeFields);
  const bracketTitle=beforeFields.match(/[【\[]([^】\]\r\n]+)[】\]]/u)?.[1]?.trim();
  const requestTitle=beforeFields.match(/^[ \t]*(?:请|帮我)?(?:做|生成|制作|创建|设计)一(?:张|个|份|套)(?:(?:能|可|支持)(?:新增|编辑|保存|填写|查询|浏览)(?:(?:和|及|与|、)(?:新增|编辑|保存|填写|查询|浏览))*的)?([\p{L}\d]{2,35}(?:单|表|页面))[。！？][ \t]*$/mu)?.[1];
  const title=(bracketTitle&&!/^来源：/u.test(bracketTitle)&&!/\.(?:md|txt|json)$/iu.test(bracketTitle)&&!/^[\\[{]/.test(bracketTitle)?bracketTitle:null)||beforeFields.match(/^[ \t]*(?:请|帮我)?(?:做|生成|制作|创建|设计)(?:一(?:套|个|份|张))?[ \t]*[“"「]([^”"\r\n」]{1,60})[”"」]/mu)?.[1]||beforeFields.match(/^[ \t]*#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/mu)?.[1]||requestTitle||beforeFields.replace(/^(?:请|帮我)?(?:生成|制作|创建)(?:一个|一张|一份)?/u,'').replace(/[，,\s]+$/u,'').trim();
  return {version:1,title,kind:readonly?'detail':query&&!editing?'list':editing&&header.length&&detail.length?'edit':null,
    basis:editing&&header.length&&detail.length?'录入意图＋主子结构':readonly?'显式只读声明':query?'显式查询/列表意图':'待语义审查',
    fields,header,details:detail.length?[{key:'lines',label:'明细',fields:detail}]:[],
    pending:fields.filter(f=>f.review==='NEEDS_CONFIRMATION').map(f=>({key:f.key,scope:f.scope,label:f.label,reason:f.basis})),
    constraints:{inferredRequired:false,inferredUnique:false,inferredAutoNumber:false,inferredFormula:false}};
}
// Standard lists share the bounded declaration parser with documents. Their
// columns stay a distinct scope: a query label is never an editable field.
export function standardListDefinitionSource(source){
 const text=documentDefinitionSource(String(source??'')),headings=[];
 const current=text.replace(/[^\r\n]+/gu,line=>{
  const heading=/^\s*(#{1,6})\s+(.+)$/u.exec(line);
  if(heading){while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();headings.push({level:heading[1].length,deferred:/历史|旧版|示例|未来|后续|假设|引用/u.test(heading[2])||headings.at(-1)?.deferred===true});}
  return headings.at(-1)?.deferred||/^\s*>/u.test(line)?line.replace(/[^\r\n]/gu,' '):line;
 });
 return current.replace(/[^。！？!?]+/gu,sentence=>nonCurrentSourceContext.test(sentence)?sentence.replace(/[^\r\n]/gu,' '):sentence);
}
export function suggestStandardListFields(source){
 source=String(source??'');const definitions=standardListDefinitionSource(source);
 const explicitListPage=/(?:生成|制作|创建|设计|需要|提供|交付)[^。；;\r\n]{0,60}?(?:列表|台账)(?:页面|页)?(?=[，,。；;：:\s]|$)/u.test(definitions);
 const markers=[...definitions.matchAll(/((?:列表|台账)(?:展示|显示)?(?:字段|列)|查询(?:条件|字段|项)|(?<![\p{L}\d])字段)[ \t]*(?:(?:按顺序|依次|顺序固定)[ \t]*)?(?:(?:包含|包括|为|是|有)[ \t]*[：:]?[ \t]*|[：:][ \t]*)/gu)]
  .filter(m=>(m[1]!=='字段'||explicitListPage)&&!/(?:不需要|无需|不要|不包含|不采用|不显示|不展示|不提供)[^，,。；;\r\n]{0,12}$/u.test(definitions.slice(0,m.index)));
 const declarations=[],queries=[];
 for(let i=0;i<markers.length;i++){
  const m=markers[i],isQuery=m[1].startsWith('查询');
  const items=declaredFields(definitions,m.index+m[0].length,markers[i+1]?.index??definitions.length);
  for(const item of items){
   if(/^(?:需要|支持|允许|可以|应当|要求|要能|另外|并且|不要|禁止|不允许)|(?:枚举值|枚举|可选值)(?:包含|包括|为|是|有)/u.test(item.label))break;
   if(!item.label||isNonFieldLabel(item.label))continue;
   (isQuery?queries:declarations).push(item);
  }
 }
 const pending=[],seen=new Set(),fields=[];
 for(const item of declarations){
  const field=inferFieldSemantics(item.label,{scope:'header',source,...item});
  if(seen.has(field.key)){pending.push({code:'LIST_FIELD_DUPLICATE',label:field.label,sourceQuote:item.label});continue;}
  seen.add(field.key);
  // Name/code suffixes and explicit units outrank broad money-name heuristics.
  // Precision, requiredness and business uniqueness are never inferred here.
  if(/(?:编码|编号|名称)$/u.test(item.label)){field.proposedType='text';field.semantic='text';}
  if(field.unit&&!field.control&&!/^(?:元|%)$/u.test(field.unit)){field.proposedType='number';field.semantic='quantity';}
  delete field.precision;delete field.percentage;
  if(field.control==='reference'&&!/[（(][^）)]*(?:参照|Ref|TreeSelect)/iu.test(item.label)&&!field.referenceScenario?.evidence?.length){
   for(const key of ['control','reference','referenceObject','referenceScenario'])delete field[key];
   field.proposedType='text';
   pending.push({code:'LIST_REFERENCE_BINDING_REVIEW',label:field.label,sourceQuote:item.label,message:'核对该字段的档案来源和展示结构；未确认的参照保持待审，不从对象名称推定树或表格。'});
  }
  const escaped=field.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const domains=[...definitions.matchAll(new RegExp(escaped+'[ \\t]*(?:枚举值|枚举|可选值|选项)[ \\t]*(?:包含|包括|为|是|有|[：:])[ \\t]*[：:]?[ \\t]*([^。；;\\r\\n]+)','gu'))];
  const values=domains.map(m=>m[1].split(/[、，,]/u).map(x=>x.trim()).filter(Boolean));
  if(values.length===1&&values[0].length&&!(values[0].length===1&&/[/／|]/u.test(values[0][0]))&&new Set(values[0]).size===values[0].length&&!values[0].some(v=>/待定|待确认|或者|(?:需要|支持|允许|不允许|禁止)/u.test(v))){
   for(const key of ['control','reference','referenceObject','referenceScenario','temporal','unit'])delete field[key];
   field.proposedType='select';field.semantic='category';field.options=values[0].map(value=>({value,label:value}));
   field.optionSource={kind:'provided',label:'原文明示枚举',sourceQuote:domains[0][0]};
  }else if(values.length)pending.push({code:'LIST_ENUM_REVIEW',label:field.label,sourceQuote:domains.map(m=>m[0]).join('\n'),message:'枚举声明冲突或含未定项，逐项核对原文后填写候选。'});
  field.review='NEEDS_CONFIRMATION';field.basis='原文明示列表列；类型、编辑范围和查询绑定仍须语义审查';fields.push(field);
 }
 const requestTitle=definitions.match(/(?:生成|制作|创建|设计|提供|交付)(?:一(?:个|张|份))?[ \t]*([^。；;，,\r\n]{1,60}?(?:列表|台账)(?:页面|页)?)(?=[，,。；;：:\s]|$)/u)?.[1];
 const title=requestTitle||suggestDocumentFields(source).title;
 return {version:1,title,kind:fields.length?'list':null,fields,queries,pending,definitions,
  hasDeclaration:markers.some(m=>!m[1].startsWith('查询')),
  constraints:{inferredRequired:false,inferredUnique:false,inferredAutoNumber:false,inferredFormula:false}};
}

export function suggestedPlanField(field){
  const result={key:field.key,label:field.label,type:field.proposedType,sourceQuote:field.sourceQuote,source:field.source};
  for(const key of ['control','reference','referenceObject','referenceScenario','temporal','precision','unit','unitSource','percentage','sum'])if(field[key]!=null)result[key]=structuredClone(field[key]);
  return result;
}

export const DOCUMENT_FIELD_PROPS=['protectedDisplay','control','reference','referenceObject','referenceScenario','temporal','showSearch','optionFilterProp','precision','scale','unit','unitSource','percentage','optionSource','backfill','source','sourceRef'];
const REFERENCE_STORAGE_TYPES=Object.freeze(['text','select']);
// Shared by validation and unsigned repair guidance; omitted types remain allowed.
export const DOCUMENT_CONTROL_STORAGE_TYPES=Object.freeze({
  reference:REFERENCE_STORAGE_TYPES,period:REFERENCE_STORAGE_TYPES,temporal:Object.freeze(['text'])
});
const configObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const configId=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)&&!['__proto__','constructor','prototype','prototypeFieldState'].includes(value);
const required=(condition,message)=>{if(!condition)throw Error(message);};
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
export function documentFieldAllowsArray(field){return field.control==='reference'&&field.reference?.multiple===true||field.control==='temporal'&&field.temporal?.range===true;}
export function flattenDocumentOptions(options){
  const result=[],seen=new Set();
  function visit(items,depth){
    required(Array.isArray(items)&&depth<=40,'Reference options must be an acyclic array with depth at most 40');
    for(const item of items){
      required(result.length<10000,'Reference options exceed 10000 nodes');
      if(configObject(item)){required(!seen.has(item),'Reference options contain a repeated/cyclic node');seen.add(item);}
      result.push(item);
      if(configObject(item)&&item.children!=null)visit(item.children,depth+1);
    }
  }
  visit(options||[],0);return result;
}
export function projectDocumentOptions(options,{mobile=false}={}){
  return options.map(option=>{
    if(typeof option==='string')return mobile?{value:option,text:option}:option;
    const label=option.label??option.text;
    return {value:option.value,[mobile?'text':'label']:label,...Object.fromEntries(['code','alias','disabled','data'].filter(key=>own(option,key)).map(key=>[key,structuredClone(option[key])])),...(option.children?{children:projectDocumentOptions(option.children,{mobile})}:{})};
  });
}
// Date/time storage is a local wall-clock value. Never let Date.parse silently
// normalise February 31, convert zones, or truncate a finer precision.
export function parseDocumentTemporal(value,temporal){
  if(typeof value!=='string'||!temporal)return null;
  const {kind}=temporal,seconds=temporal.precision==='second';let match;
  if(kind==='month')match=/^(\d{4})-(\d{2})$/.exec(value);
  else if(kind==='date')match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  else if(kind==='datetime')match=(seconds?/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/:/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/).exec(value);
  else if(kind==='time')match=(seconds?/^(\d{2}):(\d{2}):(\d{2})$/:/^(\d{2}):(\d{2})$/).exec(value);
  if(!match)return null;
  const parts=match.slice(1).map(Number),clock=kind==='time'?parts:parts.slice(3);
  if(kind!=='time'){
    const [year,month,day]=parts,leap=year%4===0&&(year%100!==0||year%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
    if(year<1||year>9999||month<1||month>12||kind!=='month'&&(day<1||day>days[month-1]))return null;
  }
  if(clock.length&&(clock[0]>23||clock[1]>59||(clock[2]??0)>59))return null;
  return {value,parts,hour:clock[0],minute:clock[1],second:clock[2]??0};
}
export function documentMainTableTitle(source){
 const headings=documentDefinitionSource(source).matchAll(/^[ \t]*字段(?:说明|定义)[ \t]*[（(][ \t]*主表[ \t]*[：:]([^（）()\r\n]+)[）)][ \t]*[：:]?[ \t]*$/gmu);
 const tableNames=new Set([...headings].map(match=>match[1].trim()).filter(Boolean));
 return tableNames.size===1?[...tableNames][0]:null;
}

export function documentFieldDescriptions(source){
  const definitions=documentDefinitionSource(source),rows=[];
  let description=false,tableTitle=null,block=null;
  for(const match of definitions.matchAll(/[^\r\n]+/gu)){
    const text=match[0].trim();
    const heading=/^字段(?:说明|定义)(?:[（(](主表|表头)[：:]([^）)]+)[）)])?[：:]?$/u.exec(text);
    if(heading){description=true;tableTitle=heading[1]==='主表'?heading[2].trim():null;block=match.index;continue;}
    if(!description)continue;
    const row=/^([^\s；;]{1,40})\s+((?:VAR)?CHAR\(\d+\)|INT|INTEGER|SMALLINT|BIGINT|DATETIME|TIMESTAMP)\s*(必录|必填|非必填|可空)?(?:[；;]\s*([^\n]*))?$/iu.exec(text);
    if(!row){if(text)description=false;continue;}
    const start=match.index+match[0].indexOf(text),sourceQuote=source.slice(start,start+text.length);
    rows.push({tableTitle,block,label:row[1],sqlType:row[2],required:row[3],description:row[4]||'',sourceQuote,
      source:{kind:'text',start,end:start+text.length,origin:'tree-record-field-description'}});
  }
  return rows;
}

export function selfReferenceDisplayKey(quote,tableTitle,labels,field,definitions){
  if(!tableTitle||typeof quote!=='string'||!labels||field.source?.kind!=='text')return null;
  const owned=definitions.find(row=>row.tableTitle===tableTitle&&row.label===field.label&&
    row.source.start===field.source.start&&row.source.end===field.source.end&&row.description===quote);
  if(!owned)return null;
  const declaration=/^(?:(?:此|该)字段)?(?:是|为)([^，,。；;\n]+?)的参照[，,]\s*显示([^，,。；;\n]+)。?$/u.exec(quote);
  if(!declaration||declaration[1].trim()!==tableTitle)return null;
  const display=declaration[2].trim();
  // 合同分类 + 分类名称 can share 分类 when written as 合同分类名称.
  const targets=Object.entries(labels).filter(([key,label])=>key!==field.key&&typeof label==='string'&&label.trim()&&
    (display===label||display.startsWith(tableTitle)&&display.endsWith(label)&&display.length<=tableTitle.length+label.length));
  if(targets.length!==1)return null;
  const [key,label]=targets[0],columns=definitions.filter(row=>row.block===owned.block&&row.label===label);
  return columns.length===1&&/^(?:VAR)?CHAR\(/iu.test(columns[0].sqlType)?key:null;
}

function validateReferenceConfig(field,ensure){
  const r=field.reference;
  if(r==null)return;
  ensure(field.control==='reference'&&configObject(r),'reference configuration requires control=reference');
  ensure(Object.keys(r).every(key=>['kind','multiple','checkStrictly','checkedStrategy','columns','pageSize','selfLabel','categories','selectedPanel'].includes(key)),'Unknown reference configuration property');
  ensure(['list','tree','table','tree-table'].includes(r.kind),'reference.kind must be list, tree, table or tree-table');
  if(r.categories!==undefined||r.kind==='tree-table'){
    ensure(r.kind==='tree-table'&&Array.isArray(r.categories)&&r.categories.length>0,'Tree-table reference requires declared categories');
    const categoryById=new Map();
    for(const c of r.categories){
      ensure(configObject(c)&&Object.keys(c).every(k=>['value','label','parent'].includes(k))&&typeof c.value==='string'&&c.value.trim()&&typeof c.label==='string'&&c.label.trim()&&(c.parent==null||typeof c.parent==='string'&&c.parent.trim())&&!categoryById.has(c.value),'Invalid or duplicate reference category');
      categoryById.set(c.value,c);
    }
    const checked=new Set();
    for(const start of categoryById.keys()){
      const path=new Set();let id=start;
      while(id!=null&&!checked.has(id)){
        ensure(categoryById.has(id)&&!path.has(id),'Reference category parent is missing or cyclic');
        path.add(id);id=categoryById.get(id).parent;
      }
      for(const id of path)checked.add(id);
    }
    ensure(Array.isArray(field.options)&&field.options.every(o=>configObject(o)&&!o.children&&categoryById.has(o.data?.category)),'Tree-table options must be records with a declared category');
  }
  if(r.selectedPanel!==undefined)ensure(typeof r.selectedPanel==='boolean'&&['table','tree-table'].includes(r.kind)&&r.multiple===true,'Selected panel requires a multiple table reference');
  if(r.selfLabel!==undefined){
    const binding=r.selfLabel;
    ensure(r.kind==='list'&&r.multiple!==true&&field.referenceObject==null,'Same-entity display binding requires a single list reference');
    ensure(configObject(binding)&&Object.keys(binding).every(key=>['targetLabelKey','sourceQuote'].includes(key))&&configId(binding.targetLabelKey)&&binding.targetLabelKey!==field.key&&typeof binding.sourceQuote==='string'&&binding.sourceQuote.trim(),'Same-entity reference needs a distinct display field and its source quote');
  }
  if(r.multiple!=null)ensure(typeof r.multiple==='boolean','reference.multiple must be boolean');
  for(const key of ['checkStrictly','checkedStrategy'])if(r[key]!=null)ensure(r.kind==='tree','Tree selection settings require reference.kind=tree');
  if(r.checkStrictly!=null)ensure(typeof r.checkStrictly==='boolean','reference.checkStrictly must be boolean');
  if(r.checkedStrategy!=null)ensure(['child','parent','all'].includes(r.checkedStrategy),'reference.checkedStrategy must be child, parent or all');
  if(r.pageSize!=null)ensure(['table','tree-table'].includes(r.kind)&&Number.isInteger(r.pageSize)&&r.pageSize>=1&&r.pageSize<=100,'Table pageSize must be an integer from 1 to 100');
  if(['table','tree-table'].includes(r.kind)){
    ensure(Array.isArray(r.columns)&&r.columns.length>0&&r.columns.length<=30,'Table reference requires explicit columns');
    const keys=new Set();for(const column of r.columns){
      ensure(configObject(column)&&Object.keys(column).every(key=>['key','label','width'].includes(key))&&configId(column.key)&&typeof column.label==='string'&&column.label.trim(),'Reference column requires a stable key and label');
      ensure(!keys.has(column.key),'Duplicate reference column key');keys.add(column.key);
      if(column.width!=null)ensure(Number.isInteger(column.width)&&column.width>=40&&column.width<=1000,'Reference column width must be 40–1000');
    }
  }else ensure(r.columns==null,'Reference columns require kind=table');
}
function validateTemporalConfig(field,ensure){
  const t=field.temporal;
  if(field.control!=='temporal'){ensure(t==null,'temporal configuration requires control=temporal');return;}
  ensure(field.type===undefined||DOCUMENT_CONTROL_STORAGE_TYPES.temporal.includes(field.type),'Temporal control uses text storage');
  ensure(configObject(t)&&Object.keys(t).every(key=>['kind','range','precision','min','max','minuteStep','secondStep'].includes(key)),'Invalid temporal configuration');
  ensure(['date','month','time','datetime'].includes(t.kind),'temporal.kind must be date, month, time or datetime');
  if(t.range!=null)ensure(typeof t.range==='boolean','temporal.range must be boolean');
  if(t.precision!=null)ensure(['time','datetime'].includes(t.kind)&&['minute','second'].includes(t.precision),'Temporal precision must be minute or second on time/datetime');
  for(const key of ['min','max'])if(t[key]!=null)ensure(!!parseDocumentTemporal(t[key],t),'Invalid temporal '+key+' or precision mismatch');
  if(t.min!=null&&t.max!=null)ensure(t.min<=t.max,'Temporal min must not exceed max');
  for(const key of ['minuteStep','secondStep'])if(t[key]!=null){
    ensure(['time','datetime'].includes(t.kind)&&Number.isInteger(t[key])&&t[key]>=1&&t[key]<=60,'Temporal step must be an integer from 1 to 60 on time/datetime');
    if(key==='secondStep')ensure(t.precision==='second','secondStep requires second precision');
  }
  ensure(field.options==null&&field.reference==null&&field.backfill==null,'Temporal fields do not accept reference options or backfill');
}
export function validateDocumentControlValue(field,value,ensure=required){
  if(field.type==='checkbox'){ensure(value===undefined||typeof value==='boolean','Checkbox value must be boolean');return;}
  if(value==null)return;
  if(field.control==='reference'&&field.reference){
    const many=field.reference.multiple===true;
    ensure(many?Array.isArray(value):typeof value==='string','Reference value must be '+(many?'a string array':'a scalar string'));
    const values=many?value:value===''?[]:[value],known=new Set(flattenDocumentOptions(field.options).map(option=>String(configObject(option)?option.value:option)));
    ensure(values.every(key=>typeof key==='string'&&key!==''&&known.has(key))&&new Set(values).size===values.length,'Reference values must be unique stable IDs present in options');
  }else if(field.control==='temporal'){
    const t=field.temporal||{},range=t.range===true;
    ensure(range?Array.isArray(value)&&(value.length===0||value.length===2):typeof value==='string','Temporal value must be '+(range?'an empty array or a start/end pair':'a scalar string'));
    const values=range?value:value===''?[]:[value];
    for(const item of values){
      const parsed=parseDocumentTemporal(item,t);ensure(!!parsed,'Invalid temporal value or precision mismatch');
      ensure(t.min==null||item>=t.min,'Temporal value precedes min');ensure(t.max==null||item<=t.max,'Temporal value exceeds max');
      if(parsed&&t.minuteStep!=null)ensure(parsed.minute%t.minuteStep===0,'Temporal minute does not match minuteStep');
      if(parsed&&t.secondStep!=null)ensure(parsed.second%t.secondStep===0,'Temporal second does not match secondStep');
    }
    if(range&&values.length)ensure(values[0]<=values[1],'Temporal range start must not exceed end');
  }
}
export function validateDocumentFieldConfig(field,ensure=(condition,message)=>{if(!condition)throw Error(message);}){
  validateProtectedField(field,ensure);
  if(field.type==='checkbox')for(const key of ['options','control','reference','referenceObject','temporal','showSearch','optionFilterProp','precision','unit','unitSource','percentage','backfill','optionSource','min','exclusiveMin'])ensure(field[key]===undefined,'Checkbox does not accept '+key);
  if(field.referenceScenario!=null)validateReferenceScenarioMetadata(field.referenceScenario,ensure);
  if(field.control!=null){ensure(['reference','period','temporal'].includes(field.control),'Unsupported document field control');if(field.control!=='temporal'){ensure(field.type===undefined||REFERENCE_STORAGE_TYPES.includes(field.type),'Reference/period control needs a text/select storage type');ensure(Array.isArray(field.options),'Reference/period control requires an explicit candidate list');}}
  if(field.referenceObject!=null)ensure(field.control==='reference'&&configObject(field.reference)&&DOCUMENT_REFERENCE_OBJECTS.includes(field.referenceObject),'referenceObject requires a supported explicit object and reference control');
  validateReferenceConfig(field,ensure);validateTemporalConfig(field,ensure);
  if(field.showSearch!=null||field.optionFilterProp!=null){
    ensure(Array.isArray(field.options)&&['text','select',undefined].includes(field.type)&&
      (field.control==null||field.control==='period'||field.control==='reference'&&field.reference?.kind==='list'),
      'Select search requires an ordinary Select, period or list reference candidate control');
    if(field.showSearch!=null)ensure(typeof field.showSearch==='boolean','showSearch must be boolean');
    if(field.optionFilterProp!=null)ensure(field.showSearch===true&&['value','label'].includes(field.optionFilterProp),
      'optionFilterProp requires showSearch=true and must be value or label');
  }
  if(field.scale!=null)ensure(field.type==='money'&&field.scale===2&&!field.percentage&&(field.precision==null||field.precision===field.scale),'Money scale must be 2 and agree with any explicit precision');
  if(field.precision!=null)ensure(Number.isInteger(field.precision)&&field.precision>=0&&field.precision<=12&&['number','money'].includes(field.type),'precision must be 0–12 on a numeric field');
  if(field.unit!=null)ensure(typeof field.unit==='string'&&field.unit.length<=64,'unit must be a short string');
  if(field.unitSource!=null){const u=field.unitSource;ensure(configObject(u)&&Object.keys(u).every(key=>['reference','from','mode'].includes(key))&&configId(u.reference)&&configId(u.from)&&['fixed','per-row'].includes(u.mode)&&['number','money'].includes(field.type),'unitSource needs a scoped reference, data property and fixed/per-row mode');ensure(u.mode!=='fixed'||typeof field.unit==='string'&&field.unit.trim(),'Fixed unit source must preserve an explicit unit');}
  if(field.percentage!=null){const p=field.percentage;ensure(configObject(p)&&Object.keys(p).every(key=>['storage','decimals'].includes(key))&&['ratio','percent'].includes(p.storage)&&Number.isInteger(p.decimals??2)&&(p.decimals??2)>=0&&(p.decimals??2)<=8&&['number','money'].includes(field.type),'percentage needs numeric storage and explicit ratio/percent convention');}
  if(field.optionSource!=null){const s=field.optionSource;ensure(configObject(s)&&['demo','provided'].includes(s.kind)&&typeof s.label==='string'&&s.label.trim(),'optionSource must identify demo/provided candidates');}
  if(field.source!=null)ensure(configObject(field.source)&&typeof field.source.kind==='string','Field source must preserve its kind and locator');
  if(field.sourceRef!=null)ensure(typeof field.sourceRef==='string'&&field.sourceRef.trim(),'sourceRef must be a nonempty locator');
  if(field.backfill!=null){ensure(field.control==='reference'&&Array.isArray(field.backfill)&&!field.reference?.multiple,'Backfill requires a single reference control; multiple selection needs an explicit aggregation contract');for(const rule of field.backfill){ensure(configObject(rule)&&Object.keys(rule).every(key=>['from','to','policy'].includes(key))&&configId(rule.from)&&configId(rule.to)&&rule.to!==field.key&&['preserve-manual','always',undefined].includes(rule.policy),'Backfill must map an explicit option-data key to another field in the same scope');}ensure(new Set(field.backfill.map(rule=>rule.to)).size===field.backfill.length,'Backfill targets must be unique');}
  const keys=new Set();for(const option of flattenDocumentOptions(field.options||[])){
    if(field.reference){const key=configObject(option)?option.value:option;ensure(typeof key==='string'&&key.trim()&&!keys.has(key),'Reference option IDs must be nonempty globally unique strings');keys.add(key);}
    if(!configObject(option))continue;
    if(option.children!=null)ensure(field.reference?.kind==='tree','Nested reference options require kind=tree');
    for(const key of ['code','alias'])if(option[key]!=null)ensure(typeof option[key]==='string','Reference '+key+' must be a string');
    if(option.disabled!=null)ensure(typeof option.disabled==='boolean','Option disabled flag must be boolean');
    if(option.data!=null)ensure(configObject(option.data)&&Object.entries(option.data).every(([key,value])=>configId(key)&&(value==null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))),'Option data must contain scalar values with stable keys');
  }
  if(own(field,'default'))validateDocumentControlValue(field,field.default,ensure);
}
export function validateDocumentBackfillScope(fields,ensure=(condition,message)=>{if(!condition)throw Error(message);}){
  for(const field of fields)if(field.unitSource)ensure(fields.some(item=>item.key===field.unitSource.reference&&item.control==='reference'&&!item.reference?.multiple),'Unit source requires a single reference within this header/row scope: '+field.unitSource.reference);
  for(const field of fields)for(const rule of field.backfill||[]){const target=fields.find(item=>item.key===rule.to);ensure(!!target,'Backfill target is outside this header/row scope: '+rule.to);ensure(!documentFieldAllowsArray(target),'Scalar option data cannot backfill an array field: '+rule.to);ensure(!target.backfill?.length,'Chained reference backfill is not supported');}
}

export function proseParsedFields(source){
  const suggestion=suggestDocumentFields(source);
  return suggestion.fields.map((field,index)=>({
    id:'field_prose_'+field.key,
    kind:'field',
    name:field.label,
    unitKey:'',
    order:index+1,
    status:'extracted',
    scope:{object:'document',section:field.scope,table:field.scope==='detail'?(field.collection||'lines'):'header'},
    properties:{name:{status:'confirmed',value:field.label,alternatives:[{value:field.label,sources:[]}],sources:[],decision:null},
      ...(field.source.kind==='markdown-field-table'?parsedMarkdownProperties(field):{})},
    runtimeKey:field.key,
    // Keep the complete declaration. Re-inferring from the display label would
    // erase explicit reference, period, ordinary Select and date-range controls.
    sourceQuote:field.sourceQuote,
    source:{...field.source,kind:field.source.kind==='markdown-field-table'?'markdown-field-table':'prose-field-list',origin:'suggestDocumentFields'},
    sources:[]
  }));
}

/** When Office tables are absent, keep explicit markdown header/detail lists. */
export function attachProseDocumentFields(parsed){
  if(!parsed||!Array.isArray(parsed.fields))return parsed;
  const source=parsed.normalizedText;
  if(typeof source!=='string'||!source.trim())return parsed;
  const existing=new Set(parsed.fields.map(field=>String(field.scope?.section||'')+'\0'+String(field.name||'')));
  const added=proseParsedFields(source).filter(field=>!existing.has(field.scope.section+'\0'+field.name));
  if(!added.length)return parsed;
  parsed.fields=parsed.fields.concat(added);
  if(parsed.summary)parsed.summary.fields=parsed.fields.length;
  return parsed;
}

// Shared interpretation of the existing Office type property, including its legacy date storage.
export const DOCUMENT_INPUT_TYPES=Object.freeze({ text:'text', 文本:'text', 字符串:'text', number:'number', 数值:'number', 数字:'number', 小数:'number',
  money:'money', 金额:'money', date:'date', 日期:'date', textarea:'textarea', 多行文本:'textarea',
  select:'select', 枚举:'select', 下拉:'select', 参照:'select', reference:'select', 期间:'select', checkbox:'checkbox', 勾选:'checkbox', 勾选框:'checkbox', 复选框:'checkbox' });
export function resolveDocumentInputType(value){
 const declared=['date','日期'].includes(value)?null:explicitDocumentControl(value);
 const type=typeof value==='string'&&Object.hasOwn(DOCUMENT_INPUT_TYPES,value)?DOCUMENT_INPUT_TYPES[value]:undefined;
 return {declared,type};
}
