import crypto from 'node:crypto';
import {validateTitleSourceQuote} from './source-title-ownership.mjs';
import {documentDefinitionSource} from './document-field-semantics.mjs';
import {documentListReferenceDeclarations,suppliedListDomain} from './document-reference-objects.mjs';

const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const copy=value=>structuredClone(value);
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const absent=()=>({status:'absent',sourceQuote:'',source:null});
const issue=(code,message,extra={})=>({code,message,...extra});
const locator=(source,start,end)=>({sourceQuote:source.slice(start,end),source:{kind:'text',start,end}});
function markdownHeadings(source){
 const headings=[],fencedRanges=[];let fence=null,ignoredFencedHeadings=0;
 for(const match of source.matchAll(/[^\r\n]+/gu)){
  const line=match[0],marker=/^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
  if(marker){
   if(!fence)fence={char:marker[1][0],length:marker[1].length,start:match.index};
   else if(marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim()){fencedRanges.push({start:fence.start,end:match.index+line.length});fence=null;}
   continue;
  }
  const heading=/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u.exec(line);
  if(!heading)continue;
  if(fence){ignoredFencedHeadings++;continue;}
  headings.push({...locator(source,match.index,match.index+line.length),level:heading[1].length,text:heading[2].trim()});
 }
 if(fence)fencedRanges.push({start:fence.start,end:source.length});
 return {headings,ignoredFencedHeadings,fencedRanges};
}
function statements(source){
 return [...source.matchAll(/[^\r\n。！？]+[。！？]?/gu)].map(match=>{
  const offset=match[0].search(/\S/u),text=match[0].trim();
  return {text,start:match.index+offset,end:match.index+offset+text.length};
 }).filter(item=>item.text);
}
const listReferenceDeclarations=source=>documentListReferenceDeclarations(source,{definitions:documentDefinitionSource(source)});

function companyCodes(source,sourceMismatch,fencedRanges){
 // Search behavior says how to find an identity, not which identities exist.
 // Only these complete, recognized declarations are excluded; an actual code
 // list, missing attachment, conflicting candidates or unknown syntax stays pending.
 const behaviorStarts=new Set(listReferenceDeclarations(source).map(item=>item.source.start));
 const declarations=statements(documentDefinitionSource(source,{preserveFences:true})).filter(part=>!behaviorStarts.has(part.start)&&/公司/u.test(part.text)&&/编码/u.test(part.text)&&/示例|模拟|演示|参照|候选|附件|另见|目录/u.test(part.text));
 if(!declarations.length)return absent();
 const evidence=locator(source,declarations[0].start,declarations.at(-1).end);
 const pending=reason=>({status:'pending',...evidence,reason,labelsProvided:false});
 if(sourceMismatch)return pending('本次 source 与推荐记录的摘要不一致，不能将新原文编码自动用于旧字段建议。');
 if(declarations.some(declaration=>fencedRanges.some(range=>declaration.start<range.end&&declaration.end>range.start)))return pending('公司编码声明位于代码围栏内；需实际判断示例文本是否属于本次候选，不自动启用。');
 if(declarations.length!==1)return pending('存在多段公司编码声明，需明确采用范围，不能自动选择或合并。');
 const match=/^(?:(?:本地)?(?:示例|模拟|演示)公司|公司(?:的)?(?:本地)?(?:示例|模拟|演示)(?:参照|候选)?)(?:的?名称(?:可以|允许)?相同[，,]?\s*(?:但)?)?[，,]?\s*编码(?:分别)?(?:为|是|[：:])?\s*([A-Za-z0-9][A-Za-z0-9_.-]*(?:\s*[与和、,，]\s*[A-Za-z0-9][A-Za-z0-9_.-]*)*)\s*(不同)?(?:[，,]\s*选择和保存必须使用编码识别)?[。！？]?$/u.exec(declarations[0].text);
 if(!match)return pending('公司编码声明未提供完整、受支持的本地示例编码列表，需核对附件、名称或其他约束。');
 const codes=match[1].split(/[与和、,，]/u).map(value=>value.trim());
 if(new Set(codes).size!==codes.length)return pending('公司编码重复，不能把同一编码当作不同候选。');
 if(match[2]&&codes.length<2)return pending('原文要求不同公司编码，但没有提供至少两个编码。');
 return {status:'provided',...evidence,entries:codes.map(value=>({value,label:value})),labelsProvided:false,
  sameNameAllowed:/名称(?:可以|允许)?相同/u.test(declarations[0].text),displayPolicy:'Use the provided code until an actual name is supplied; do not invent company names.'};
}
function businessObjectMetadata(source,sourceMismatch,pending){
 // Reuse the field-source view so prompt wrappers and fenced examples cannot
 // supply business metadata. Keep offsets in the original source for review.
 const definitions=documentDefinitionSource(source).replace(/<!--[\s\S]*?(?:-->|$)/gu,text=>text.replace(/[^\r\n]/gu,' '));
 const declarations={name:[],category:[]},headings=[];
 for(const line of definitions.matchAll(/[^\r\n]+/gu)){
  const heading=/^ {0,3}(#{1,6})[ \t]+(.+)$/u.exec(line[0]);
  if(heading){while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();headings.push({level:heading[1].length,unsafe:/历史|旧版|旧方案|原方案|此前|假设|假如|条件|示例|引用|待确认/u.test(heading[2])});continue;}
  if(!/业务对象名称|业务分类/u.test(line[0]))continue;
  const clauses=[...line[0].matchAll(/[^。！？!?，,；;]+[。！？!?，,；;]?/gu)].filter(part=>part[0].trim());
  const direct=clauses.every(part=>/^[ \t]*(?:业务对象名称|业务分类)[ \t]*(?:为|是|[：:])/u.test(part[0]));
  for(const clause of clauses){
   const key=/业务对象名称/u.test(clause[0])?'name':/业务分类/u.test(clause[0])?'category':null;if(!key)continue;
   const text=clause[0].trim(),start=line.index+clause.index+clause[0].search(/\S/u),evidence=locator(source,start,start+text.length);
   const match=/^(?:业务对象名称|业务分类)[ \t]*(?:为|是|[：:])[ \t]*([^。！？!?，,；;]+?)[ \t]*[。！？!?，,；;]?$/u.exec(text);
   const value=match?.[1].trim();
   const reason=sourceMismatch?'原文与推荐摘要不一致':!direct||headings.some(item=>item.unsafe)?'声明处于引用、历史、条件或非直接声明上下文':
    !value||/[？?]/u.test(text)||/[<>\x60|“”‘’"']/u.test(value)||/待确认|待明确|待定|未声明|未明确|未确定|未确认|未决定|是否|可能|^(?:unknown|todo)$/iu.test(value)?'声明没有可直接采用的明确值':
    key==='category'&&!['档案类','单据类'].includes(value)?'业务分类不是已支持的档案类或单据类':null;
   declarations[key].push({...evidence,value,reason});
  }
 }
 return Object.fromEntries(Object.entries(declarations).map(([key,items])=>{
  if(!items.length)return [key,absent()];
  const evidence=locator(source,items[0].source.start,items.at(-1).source.end),values=[...new Set(items.map(item=>item.value))];
  const reason=items.find(item=>item.reason)?.reason||(values.length!==1?'存在冲突声明，不能自动选择业务对象元数据':null);
  if(reason){pending.push(issue('BUSINESS_OBJECT_METADATA_REVIEW','业务对象'+(key==='name'?'名称':'分类')+'仍需审查：'+reason,{property:key,...evidence}));return [key,{status:'pending',...evidence,reason}];}
  return [key,{status:'provided',...evidence,value:values[0]}];
 }));
}
/** Evidence suggestions only: never signs semantic review or converts a draft to FULL. */
export function analyzeDocumentDraftSourceEvidence(input,{pageTitle='',pageKey,expectedSourceSha256}={}){
 const source=String(input??''),sourceSha256=sha(source),sourceMismatch=Boolean(expectedSourceSha256&&expectedSourceSha256!==sourceSha256),pending=[];
 if(sourceMismatch)pending.push(issue('DRAFT_SOURCE_MISMATCH','本次原文与推荐记录的摘要不一致；需重新推荐或核对来源，草案不会自动移用标题与参照编码。',{expectedSourceSha256,actualSourceSha256:sourceSha256}));
 const parsed=markdownHeadings(source),headings=parsed.headings.map(heading=>{
  let titleError=null;
  try{validateTitleSourceQuote({source,page:{key:pageKey,title:pageTitle,titleSourceQuote:heading.sourceQuote}});}
  catch(error){titleError=error.message;}
  // The validator requires an exact, unique title matching the supplied business
  // page. Surrounding headings remain separate review items; no context/body is
  // discharged merely because its neighboring business title has a candidate.
  const proposed=!sourceMismatch&&!titleError;
  const reason=sourceMismatch?'原文与推荐摘要不一致':titleError?'正式标题来源校验未通过：'+titleError:'唯一匹配给定业务页的完整标题通过正式来源校验；其他标题与正文归属仍待实际语义审查';
  const result={...heading,status:proposed?'proposed':'needs-review',candidatePage:pageKey,reason};
  pending.push(issue(proposed?'BUSINESS_TITLE_REVIEW':'STRUCTURAL_SOURCE_REVIEW',proposed?'草案已建议将本业务标题逐行绑定编辑页；请核对其实际语义范围。':'结构标题尚未获得明确归属；请核对完整原文并直接绑定真实页面或按实际未覆盖范围保留。',{sourceQuote:heading.sourceQuote,source:copy(heading.source),candidatePage:pageKey,reason}));
  return result;
 });
 return {sourceSha256,sourceMismatch,pending,sourceOwnership:{headings,ignoredFencedHeadings:parsed.ignoredFencedHeadings,
  bindingRule:'Only one exact, unique title matching the supplied business page may be proposed. Other structural headings and body requirements remain subject to real review; findings or attested alone do not prove delivery.'},
  businessObject:businessObjectMetadata(source,sourceMismatch,pending),company:companyCodes(source,sourceMismatch,parsed.fencedRanges),listReferences:listReferenceDeclarations(source)};
}
function sameCodes(options,entries){
 if(!Array.isArray(options)||options.length!==entries.length)return false;
 const codes=options.map(option=>String(typeof option==='object'&&option!==null?option.value:option)),given=new Set(entries.map(entry=>entry.value));
 return new Set(codes).size===codes.length&&codes.every(code=>given.has(code));
}
/** Preserve caller options/defaults/records, and apply only an unambiguous supplied code list. */
export function applyDocumentReferenceEvidence(input,sourcePolicy,{records,recordsProvided=false}={}){
 const fields=copy(input),policy=copy(sourcePolicy),pending=[],targets=fields.filter(field=>field.control==='reference'&&/公司/u.test(field.label||''));
 if(policy.status==='absent')return {fields,policy,pending};
 policy.targetKeys=targets.map(field=>field.key);
 const add=(code,message,extra={})=>pending.push(issue(code,message,{sourceQuote:policy.sourceQuote,source:copy(policy.source),...extra}));
 const markUnconfiguredPending=()=>{
  for(const field of targets)if(!own(field,'options')&&!own(field,'default')){
   field.options=[];field.optionSource={kind:'provided',label:'原文公司参照候选尚待核对',sourceQuote:policy.sourceQuote,source:copy(policy.source)};
  }
 };
 if(policy.status==='pending'){
  add('REFERENCE_SOURCE_REVIEW',policy.reason);markUnconfiguredPending();return {fields,policy,pending};
 }
 if(targets.length!==1){
  policy.status='pending';policy.reason='通用公司编码声明需要唯一公司参照字段；当前字段目标缺失或不唯一。';
  add('REFERENCE_TARGET_REVIEW',policy.reason,{targetKeys:policy.targetKeys});markUnconfiguredPending();return {fields,policy,pending};
 }
 const field=targets[0],codes=new Set(policy.entries.map(entry=>entry.value));
 if(field.reference&&field.reference.kind!=='list'){
  policy.status='pending';policy.reason='通用公司编码段没有声明树层级或表格行结构；保留现有结构化参照，需按字段来源核对，不能套用平铺候选。';
  add('REFERENCE_STRUCTURE_REVIEW',policy.reason,{field:field.key});return {fields,policy,pending};
 }
 const matches=value=>{if(value==null||value==='')return true;return Array.isArray(value)&&field.reference?.multiple?value.every(key=>codes.has(String(key))):codes.has(String(value));};
 if(own(field,'options')&&!sameCodes(field.options,policy.entries)||own(field,'default')&&!matches(field.default)){
  policy.status='pending';policy.reason='原文明示编码与调用方已有候选或默认值冲突；保留调用方配置，需实际裁决。';
  add('REFERENCE_CONFIG_CONFLICT',policy.reason,{field:field.key});return {fields,policy,pending};
 }
 if(recordsProvided&&Array.isArray(records)&&records.some(record=>record&&own(record,field.key)&&!matches(record[field.key]))){
  policy.status='pending';policy.reason='已提供记录的公司编码不在本次原文候选中；记录保持原样，需实际裁决来源范围。';
  add('REFERENCE_RECORD_CONFLICT',policy.reason,{field:field.key});markUnconfiguredPending();return {fields,policy,pending};
 }
 if(!own(field,'options')){
  field.options=copy(policy.entries);field.optionSource={kind:'provided',label:'原文给定的本地示例公司编码；未提供名称时显示编码',sourceQuote:policy.sourceQuote,source:copy(policy.source)};
  policy.applied=true;
 }else policy.applied=false;
 return {fields,policy,pending};
}

/** Apply only scoped demo candidates; behavior declarations never become provided data. */
export function applyDeclaredListReferenceCandidates(input,evidence,{usageIntent,recordsProvided=false,empty=false}={}){
 const fields=copy(input),pending=[],policies=[];
 const allowDemo=!evidence.sourceMismatch&&!recordsProvided&&!empty&&usageIntent?.status==='resolved'&&
  usageIntent.scenario==='customer-demo'&&usageIntent.frame==='none'&&usageIntent.deliveryFormat==='single-html'&&
  usageIntent.assessment?.purpose.value==='customer-demo';
 for(const field of fields){
  if(field.control!=='reference'||field.reference&&field.reference.kind!=='list'||own(field,'options')||own(field,'default'))continue;
  const declarations=(evidence.listReferences||[]).filter(item=>item.labels.includes(field.label));
  if(!declarations.length)continue;
  if(declarations.length!==1){
   field.options=[];
   pending.push(issue('REFERENCE_SOURCE_REVIEW','同一业务列表参照有多处声明，候选范围须核对。',{field:field.key}));
   continue;
  }
  const declaration=declarations[0],authorized=allowDemo&&Boolean(declaration.demoRequest);
  const domain=suppliedListDomain(field,fields,declaration);
  const supplied=domain&&!evidence.sourceMismatch&&!recordsProvided&&!empty&&field.reference?.kind==='list';
  if(supplied){
   const {entries,evidence:origin}=domain;
   field.options=copy(entries);field.optionSource={kind:'provided',label:entries.length?'原文明示的本地模拟档案':'原文明示候选为空',sourceQuote:origin.sourceQuote,source:copy(origin.source)};
   if(domain.conflict)pending.push(issue('REFERENCE_SOURCE_REVIEW','原文同时给出候选和空集，保留空态并核对来源。',{field:field.key,sourceQuote:origin.sourceQuote,source:copy(origin.source)}));
  }else if(authorized){
   field.options=['A','B'].map((suffix,index)=>({value:'DEMO-'+field.key+'-'+suffix,label:field.label+'演示'+(index?'乙':'甲')}));
   field.optionSource={kind:'demo',label:'独立客户演示的本地模拟候选，非企业真实编码',sourceQuote:declaration.sourceQuote,source:copy(declaration.source),demoAuthorization:copy(declaration.demoRequest),requirementSha256:evidence.sourceSha256};
  }else{
   // An empty unresolved domain is not a supplied domain. Keep the provenance
   // review visible and prevent generic demonstration fallback from filling it.
   field.options=[];
   pending.push(issue('REFERENCE_SOURCE_REVIEW','原文未提供企业候选；仅有搜索行为不足以生成数据，须具备独立客户演示用途及本次明确的演示候选要求。',{field:field.key,sourceQuote:declaration.sourceQuote,source:copy(declaration.source)}));
  }
  policies.push({field:field.key,status:supplied?'provided':authorized?'demo':'pending',sourceQuote:declaration.sourceQuote,source:copy(declaration.source),...(declaration.demoRequest?{demoRequest:copy(declaration.demoRequest)}:{})});
 }
 return {fields,pending,policies};
}
