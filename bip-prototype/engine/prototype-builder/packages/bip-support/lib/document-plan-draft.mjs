import {simpleDiagramScope} from './diagram-scope-quote.mjs';
import {buildTreeRecordPlanDraft} from './tree-record-plan-draft.mjs';
import {hasDeclaredDocumentEditor} from './document-reference-scenarios.mjs';
import {documentInitialRecords} from './document-initial-records.mjs';
import {planDocumentSupport} from './document-support.mjs';
import {normalizeBipDetailListCarriers} from './document-list-carrier.mjs';
import crypto from 'node:crypto';
import {bindWorksheetFacts} from './requirement-input-planning.mjs';
import {validateUsageIntent,applyUsageIntent} from './usage-intent.mjs';
import {suggestedPlanField,DOCUMENT_FIELD_PROPS,documentOperationIntent} from './document-field-semantics.mjs';
import {withDocumentDemoOptions,applyDocumentDemoDictionaries} from './document-demo-data.mjs';
import {analyzeDocumentDraftSourceEvidence,applyDocumentReferenceEvidence,applyDeclaredListReferenceCandidates} from './document-draft-source-evidence.mjs';
import {applyDetailColumnRuleSuggestions} from './detail-column-rules.mjs';
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const copy=value=>structuredClone(value);
const keyPattern=/^[A-Za-z][A-Za-z0-9_-]*$/;
const digest=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
const pendingItem=(code,message,extra={})=>({code,message,...extra});
// A shared prohibition prefix applies only to a flat list of known actions.
// Horizontal spacing and list conjunctions may join items; punctuation, newlines
// and unrecognized/affirmative items end the list. Existing single-action
// predicates below keep their own vocabulary and independent action scope.
function readProhibitedActionList(source){
 const action=/^(?:(增行|新增明细|添加明细)|(删行|删除明细)|((?:新增|新建|创建)(?:单据|记录|页面)?))(?=[ \t]*(?:、|以及|和|及|与|[，,。.；;！？!?\r\n]|$))/u;
 const separator=/^[ \t]*(?:、|以及|和|及|与)[ \t]*/u;
 let remaining=String(source);const actions=[];
 for(;;){
  const match=action.exec(remaining);if(!match)break;
  actions.push(match[1]?'add-row':match[2]?'delete-row':'create');
  remaining=remaining.slice(match[0].length);
  const next=separator.exec(remaining);
  if(!next||!action.test(remaining.slice(next[0].length)))break;
  remaining=remaining.slice(next[0].length);
 }
 return {actions,remaining};
}
function coordinatedActionProhibitions(source){
 const prohibited=new Set(),text=String(source);
 for(const prefix of text.matchAll(/(?:禁止|不允许|不支持|不可|不能)[ \t]*/gu)){
  const {actions}=readProhibitedActionList(text.slice(prefix.index+prefix[0].length));
  if(actions.length>1)for(const key of actions)prohibited.add(key);
 }
 return prohibited;
}
// Only current, direct business requirements may remove a global capability.
// This draft guard does not turn quotations or conditional statements into
// sealable evidence; directDocumentActionProhibitions keeps its own grammar.
function directDocumentCreationContext(source,index){
 const before=source.slice(0,index),line=before.slice(before.lastIndexOf('\n')+1);
 const tail=source.slice(index).match(/^[^。；;！？!?\r\n]*/u)?.[0]||'';
 const frame=(before.split(/[。；;！？!?\n]/u).at(-1)||'')+tail;
 if(/^\s*>|^(?: {4}|\t)|\|/u.test(line)||/(?:文案|提示语|字样|引用|引文|引述|转述|摘录|抄录|举例|原话)/u.test(frame))return false;
 if(/<!--(?:(?!-->)[\s\S])*$/u.test(before)||/[“「『‘][^”」』’]*$/u.test(before)||
    (line.match(/"/gu)||[]).length%2||(line.match(/'/gu)||[]).length%2||(before.split(String.fromCharCode(96)).length-1)%2||
    (before.match(/^ {0,3}~{3,}/gmu)||[]).length%2)return false;
 const headings=[];
 for(const row of before.split(/\r?\n/u)){
  const heading=/^ {0,3}(#{1,6})[ \t]*(.+)$/u.exec(row);
  if(heading){while(headings.length&&headings.at(-1)[1].length>=heading[1].length)headings.pop();headings.push(heading);}
 }
 const historical=/历史|旧版|旧需求|原方案|原要求|原需求|示例|引用|引文|条件|假设|如果/u;
 if(headings.some(heading=>historical.test(heading[2])||conditionalDiagramDraft(heading[2])))return false;
 const previousLine=before.slice(0,before.lastIndexOf('\n')).split(/\r?\n/u).at(-1)||'';
 if(/(?:旧版|旧需求|原方案|原要求|历史要求)[^。；;\n]{0,40}[：:]/u.test(frame)||
    /^[ \t]*(?:旧版|历史|原方案|原要求|以前|曾经)/u.test(frame)||
    /^(?:[ \t]*)(?:旧版|历史|原方案|原要求|引用|提示语|文案)(?:要求|需求|说明)?[：:][ \t]*$/u.test(previousLine))return false;
 const conditional=text=>conditionalDiagramDraft(text)||/如果|假如|假设|(?:^|[：:，, \t])若|(?:审批|审核|流转|冻结|锁定)(?:中|期间|完成前)/u.test(text);
 if(conditional(frame))return false;
 // Read only an adjacent continuation that points back to this restriction.
 // An unrelated following workflow must not weaken a direct prohibition.
 const following=source.slice(index+tail.length).match(/^[。.!?！？；;][ \t]*(?:\r?\n[ \t]*)?([^。；;！？!?\r\n]+)/u)?.[1]||'';
 if(/^(?:(?:此|该|上述|这项|这一)(?:限制|要求|规则)|(?:仅|只)(?:在|当))/u.test(following)&&conditional(following))return false;
 return true;
}

// Creation restrictions must name a complete document action. A field,
// diagram or dictionary object must not be swallowed by the optional noun in
// "no create". Keep this draft-only interpretation separate from the narrower
// directDocumentActionProhibitions evidence grammar.
function draftDocumentCreationProhibited(source){
 const text=String(source);
 for(const prefix of text.matchAll(/(?:禁止|不允许|不支持|不可|不能|无需|不需要)[ \t]*(?:再[ \t]*)?/gu)){
  if(!directDocumentCreationContext(text,prefix.index))continue;
  const tail=text.slice(prefix.index+prefix[0].length);
  if(/^(?:新增|新建|创建)[ \t]*(?:任何|任意|新的?|一[张条个])?[ \t]*(?:单据|记录|页面)(?=[ \t]*(?:、|以及|和|及|与|或|[，,。.；;！？!?\r\n]|$))/u.test(tail))return true;
  const {actions,remaining}=readProhibitedActionList(tail);
  if(actions.includes('create')){
   const scanned=tail.slice(0,tail.length-remaining.length);
   const explicitDocument=/(?:新增|新建|创建)(?:单据|记录|页面)/u.test(scanned);
   // A bare verb followed by an unknown coordinated item may share that
   // item's object: "无需新增、修改字段" is not a document restriction.
   if(explicitDocument||!/^[ \t]*(?:、|以及|和|及|与)/u.test(remaining))return true;
  }
  // Conversely, a complete shared document object keeps the restriction:
  // "禁止新增和修改单据" must not acquire create merely due to coordination.
  const shared=/^((?:(?:新增|新建|创建|修改|编辑|更新|删除)[ \t]*(?:、|以及|和|及|与|或(?:者)?)[ \t]*)+(?:新增|新建|创建|修改|编辑|更新|删除))[ \t]*(?:任何|任意|新的?|一[张条个])?[ \t]*(?:单据|记录|页面)(?=[ \t]*(?:[，,。.；;！？!?\r\n]|$))/u.exec(tail);
  if(shared&&/(?:新增|新建|创建)/u.test(shared[1]))return true;
 }
 for(const restriction of text.matchAll(/(?:只|仅)(?:允许|能)编辑(?:已有|现有)(?:单据|记录|页面)?(?=[ \t]*(?:、|以及|和|及|与|[，,。.；;！？!?\r\n]|$))/gu)){
  if(directDocumentCreationContext(text,restriction.index))return true;
 }
 return false;
}

// A verifier may use only a complete direct flat prohibition clause. The same
// token scanner drives draft projection; this narrower API never infers source
// ownership, historical context, or the absence of an undeclared capability.
export function directDocumentActionProhibitions(source){
 const text=String(source).trim();if(/[\r\n]/u.test(text))return [];
 const prefix=/^(?:禁止|不允许|不支持|不可|不能)[ \t]*/u.exec(text);
 if(!prefix)return [];
 const {actions,remaining}=readProhibitedActionList(text.slice(prefix[0].length));
 return actions.length&&/^[ \t]*[。.!?！？]?[ \t]*$/u.test(remaining)?[...new Set(actions)]:[];
}
// These surrounding clauses can qualify a skip even when the qualification
// follows a sentence stop. Keep this draft-only guard separate from sealable quotes.
const conditionalDiagramDraft = text => /只要|只在|前提|视情况|可能|未确定|待确认|取决于|一旦|要是|倘若|倘使|(?:^|[：:，,；;\s])如(?!下|图|上|何)|(?:情况下|模式下)|(?:通过|满足|完成|启用|选择|获批|批准|同意|许可|允许|确认|审核|审批|授权)(?:之)?(?:后|时|才)|(?:须|需|要|必须)经[^，,。；;！？!?\r\n]{0,24}(?:批准|同意|许可|确认|审核|审批|授权)|(?:等到|等待|待)[^，,。；;！？!?\r\n]{0,24}(?:批准|同意|许可|确认|审核|审批|授权)/u.test(text);
// Draft routing never treats a workbook cell, quotation, or competing diagram request
// as the user's scope. The production quote grammar remains unchanged.
export function draftDiagramChoice({businessFlowDiagram,source,parsedInput},requirementSha256){
 if(['skip','generate'].includes(businessFlowDiagram))return {decision:{choice:businessFlowDiagram}};
 if(typeof source!=='string'||!source.includes('流程图'))return {};
 if((requirementSha256&&requirementSha256!==digest(source))||(parsedInput&&parsedInput.normalizedText!==source))return {};
 const clauses=[...source.matchAll(/[^，,。；;！？!?\r\n]+/gu)].filter(m=>m[0].includes('流程图'));
 const separated=source.replace(/[，,]/gu,'；');
 let evidence;
 for(const clause of clauses){
  const sourceQuote=clause[0].trim().replace(/^(?:[-*]|\d+[.)、])[ \t]+/u,'');
  const scope={choice:'skip',sourceQuote};
  if(!simpleDiagramScope(scope,separated))return {};
  const start=clause.index+clause[0].indexOf(sourceQuote),end=start+sourceQuote.length;
  if(parsedInput&&!parsedInput.sourceMap?.some(span=>span.source?.kind==='text'&&span.start<=start&&span.end>=end))return {};
  const before=source.slice(0,start);
  const line=before.slice(before.lastIndexOf('\n')+1);
  const frame=before.split(/[。；;！？!?\n]/u).filter(part=>part.trim()).at(-1)||'';
  const tail=source.slice(end).match(/^[^。；;！？!?\r\n]*[。；;！？!?]?/u)[0];
  // Read one adjacent continuation, without borrowing a different paragraph.
  const following=source.slice(end+tail.length).match(/^[ \t]*(?:\r?\n[ \t]*)?([^。；;！？!?\r\n]+)/u)?.[1]||'';
  if(/[?？]$/u.test(tail)||conditionalDiagramDraft(frame+tail)||conditionalDiagramDraft(following))return {};
  if(/^\s*>|^(?: {4}|\t)|\|/u.test(line)||/(?:文案|提示语|字样|引用|引文|引述|转述|摘录|抄录|举例|原话)/u.test(frame))return {};
  if(/<!--(?:(?!-->)[\s\S])*$/u.test(before)||/[“「『‘][^”」』’]*$/u.test(before)||
     (before.match(/'/gu)||[]).length%2||(before.match(/"/gu)||[]).length%2||(before.match(/`/gu)||[]).length%2)return {};
  const headings=[];
  for(const line of before.split(/\r?\n/u)){
   const heading=/^ {0,3}(#{1,6})\s+(.+)$/u.exec(line);
   if(heading){while(headings.length&&headings.at(-1)[1].length>=heading[1].length)headings.pop();headings.push(heading);}
  }
  const priorLines=before.slice(0,before.lastIndexOf('\n')+1);
  if(/(?:文案|提示语|引用|引文|引述|转述|摘录|抄录|举例|原话)[^。；;\n]{0,30}[：:]\s*$/u.test(priorLines)||/~~/u.test(line))return {};
  if(headings.some(h=>/历史|旧版|原方案|引用|引文|示例|条件|假设|如果/u.test(h[2])||conditionalDiagramDraft(h[2])))return {};
  evidence??={sourceQuote,start,end,sourceSha256:digest(source)};
 }
 if(!evidence)return {};
 const decision={choice:'skip'};
 // A comma-delimited choice is valid draft input but not a sealable standalone
 // diagramScope quotation. Keep its exact span on the unsigned review record.
 if(simpleDiagramScope({...decision,sourceQuote:evidence.sourceQuote},source))decision.sourceQuote=evidence.sourceQuote;
 return {decision,evidence};
}
function toPlanField(field){
 const result=suggestedPlanField(field);
 for(const property of ['required','requiredOnCreate','readonly','disabled','min','options','default','group','sourceRef','sum',...DOCUMENT_FIELD_PROPS])if(own(field,property))result[property]=copy(field[property]);
 return result;
}
function inferredFields(page,recommendation){
 if(Array.isArray(page?.fieldSuggestions)&&page.fieldSuggestions.length)return page.fieldSuggestions;
 const definition=page?.documentFields||recommendation.documentFields;
 if(Array.isArray(definition?.fields))return definition.fields;
 return [...(definition?.header||[]).map(field=>({...field,scope:'header'})),...(definition?.details||[]).flatMap(table=>(table.fields||[]).map(field=>({...field,scope:'detail',collection:table.key||'lines'})))];
}
// A concatenated parser bundle is not a page citation. For a single
// explicitly named document, the original page-request span (not an attachment
// wrapper or a response describing its fields) can anchor the draft pages.
// This is a proposal only: whole-source review and production provenance stay intact.
function namedDocumentDraftQuote(source,parsedInput,title){
 if(parsedInput?.normalizedText!==source||!(parsedInput.documents?.length>1))return null;
 const wanted=String(title||'').trim().replace(/(?:录入|编辑|详情|浏览)?页(?:面)?$/u,'').trim();
 if(!wanted)return null;
 const slots=parsedInput.sourceMap||[];
 const exact=[];
 for(const span of slots){
  if(!span.evidenceId||span.source?.kind!=='text'||!parsedInput.documents.some(d=>d.inputId===span.source?.inputId))continue;
  const {start,end}=span;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>source.length)continue;
  const quote=source.slice(start,end).trim();
  const named=/^(?:请|帮我|请帮我)?(?:生成|构建|做)(?:一个|一份)?\s*【([^】]+)】\s*(?:页面|页)/u.exec(quote);
  if(!named)continue;
  const name=named[1].trim(),base=name.replace(/(?:录入|编辑|详情|浏览)$/u,'').trim();
  if(name===wanted||base===wanted||wanted===name+'编辑'||wanted===name+'录入')exact.push(quote);
 }
 return exact.length===1?exact[0]:null;
}
function addDocumentListEntry(plan,{entityKey,title,request,explicitEntry,pending}){
 const listRequested=/(?:列表|清单)(?:页(?:面)?)?(?:作为入口|为入口)|(?:清单|列表)(?:页(?:面)?)?(?:上|中)?(?:可以|可|允许|支持)?(?:直接)?(?:新建|新增|创建)(?!明细|行)|(?:提供|生成|需要|包含)[^，。；、\n]{0,12}(?:列表页|清单页)/u.test(request);
 try{
  normalizeBipDetailListCarriers(plan,{source:request,listTitle:(title.replace(/(?:详情|浏览)(?:页面|页)?$/u,'')||title)+'列表',
   preferListEntry:!explicitEntry&&(listRequested||(plan.entities[entityKey].records?.length||0)>=2)});
 }catch(error){
  if(!error.code?.startsWith('BIP_DETAIL_LIST_'))throw error;
  pending.push(pendingItem('RECORD_ENTRY_REVIEW',error.message,{rule:error.code}));
 }
}
/**
 * Draft only: no reviewer, semantic signature, generation, approval, or business rule
 * is fabricated. Caller writes plan and this separate review report, then reviews it.
 */
export function buildDocumentPlanDraft(recommendation,options={}){
 const treeRecord=buildTreeRecordPlanDraft(recommendation,options);
 if(treeRecord)return treeRecord;
 const pending=[],pages=recommendation?.pages||[];
 if(recommendation?.terminal&&recommendation.terminal!=='pc')return {version:1,status:'NOT_APPLICABLE',plan:null,pending:[pendingItem('PC_ONLY','单据草案仅适用当前 PC 主子表规格。')]};
 const page=pages.find(item=>item.kind==='edit'&&inferredFields(item,recommendation).length);
 if(!page)return {version:1,status:'NOT_APPLICABLE',plan:null,pending:[pendingItem('NO_EDITABLE_DOCUMENT','推荐结果没有可生成的 PC 主子表编辑建议；只读/查询/看板意图不会改成编辑页。')]};
 const suggestions=inferredFields(page,recommendation),header=suggestions.filter(field=>field.scope==='header'),details=suggestions.filter(field=>field.scope==='detail');
 if(!header.length||!details.length)return {version:1,status:'NEEDS_FIELD_REVIEW',plan:null,pending:[pendingItem('MASTER_DETAIL_REQUIRED','需要分别可定位的表头及至少一个明细来源。')]};
 const source=options.source??pages.filter(item=>item.deliveryKind!=='dashboard').map(item=>item.sourceQuote||'').filter(Boolean).join('\n');
 const sheet=options.parsedInput?.facts?.some(row=>row.source?.kind==='xlsx')&&bindWorksheetFacts(options.parsedInput,source,[],{groupRows:true});
 if(sheet){
  const reject=message=>({version:1,status:'NEEDS_SOURCE_REVIEW',plan:null,pending:[pendingItem('WORKSHEET_DOCUMENT_REVIEW',message)]});
  if(sheet.error)return reject(sheet.error);
  const mapped=suggestions.map(field=>sheet.fields.find(column=>column.label===field.label));
  const identity=header.find(field=>sheet.fields.find(column=>column.label===field.label)?.key===sheet.identity);
  if(!identity||mapped.some(column=>!column)||new Set(mapped.map(column=>column.key)).size!==sheet.fields.length||new Set(mapped).size!==mapped.length||new Set(details.map(field=>field.collection||'lines')).size!==1)return reject('请明确唯一单据标识、表头及明细列的完整归属。');
  const collection=details[0].collection||'lines',grouped=new Map();
  for(const row of sheet.records){
   const value=row[sheet.identity];
   if(typeof value!=='string')return reject('单据显示标识必须是文本，以免丢失编码精度。');
   const record=grouped.get(value)||{id:'doc-'+digest(value).slice(0,20),details:{[collection]:[]}},line={id:row.id};
   for(const [index,field] of suggestions.entries()){
    const cell=row[mapped[index].key],target=field.scope==='header'?record:line;
    if(cell!=null&&cell!==''&&(['number','money'].includes(field.proposedType)?typeof cell!=='number':typeof cell!=='string'))return reject('单元格类型与表单字段不一致：'+field.label);
    if(own(target,field.key)&&target[field.key]!==cell)return reject('相同单据号的表头值有冲突：'+field.label);
    target[field.key]=cell;
   }
   record.details[collection].push(line);grouped.set(value,record);
  }
  const records=[...grouped.values()];
  if(own(options,'records')&&JSON.stringify(options.records)!==JSON.stringify(records))return reject('调用方记录与工作表不一致。');
  options={...options,identity:identity.key,records};
 }
 const requirement=options.requirement||'requirements.md',name=options.name||'document-'+String(recommendation.requirementSha256||digest(source)).slice(0,12);
 const entityKey=options.entityKey||'document',prefix=options.pagePrefix||'Document';
 if(!keyPattern.test(entityKey)||!keyPattern.test(prefix))throw Error('Document draft entityKey/pagePrefix must be stable identifiers');
 const editKey=prefix+'Edit',detailKey=prefix+'Detail',title=options.title||page.title||'业务单据';
 const draftEvidence=analyzeDocumentDraftSourceEvidence(source,{pageTitle:title,pageKey:editKey,...(own(options,'source')?{expectedSourceSha256:recommendation.requirementSha256}:{})});
 pending.push(...draftEvidence.pending);
 const strippedTitle=title.replace(/(?:录入|编辑)(?:页面|页)?$/u,''),detailTitle=strippedTitle&&strippedTitle!==title?strippedTitle:/(?:详情|浏览)(?:页面|页)?$/u.test(title)?title:title+'详情';
 const identitySuggestion=header.find(field=>field.semantic==='code'&&!field.control)||header.find(field=>field.proposedType==='text'&&!field.control);
 const identity=options.identity||identitySuggestion?.key||'UNRESOLVED_IDENTITY';
 if(!header.some(field=>field.key===identity))pending.push(pendingItem('IDENTITY_REQUIRED','请选择现有表头中的展示标识字段；草案不新增自动编号或唯一性规则。',{key:identity}));
 const coordinated=coordinatedActionProhibitions(source);
 const noCreate=draftDocumentCreationProhibited(source);
 const noAddRow=coordinated.has('add-row')||/(?:禁止|不允许|不支持|不可|不能)(?:增行|新增明细|添加明细)/u.test(source);
 const noDeleteRow=coordinated.has('delete-row')||/(?:禁止|不允许|不支持|不可|不能)(?:删行|删除明细)/u.test(source);
 const actions=['edit','save','cancel',...(!noAddRow?['add-row']:[]),...(!noDeleteRow?['delete-row']:[]),...(!noCreate?['create','save-next']:[])];
 const collections=new Map();for(const field of details){const key=field.collection||'lines';if(!keyPattern.test(key))throw Error('Document draft detail collection needs a stable key: '+key);if(!collections.has(key))collections.set(key,[]);collections.get(key).push(field);}
 const referenceEvidence=applyDocumentReferenceEvidence(header.map(toPlanField),draftEvidence.company,{records:options.records,recordsProvided:own(options,'records')});
 pending.push(...referenceEvidence.pending);
 const usageIntent=validateUsageIntent(options.usageIntent,{source:options.source});
 const listReferences=applyDeclaredListReferenceCandidates(referenceEvidence.fields,draftEvidence,{usageIntent,recordsProvided:own(options,'records'),empty:options.empty===true});
 const suppliedLists=new Set(listReferences.policies.filter(policy=>policy.status==='provided').map(policy=>policy.field));
 for(const field of suggestions){
  const properties=field.pendingProperties||[];
  const remaining=suppliedLists.has(field.key)?properties.filter(item=>item.property!=='options'||item.evidence?.kind!=='missing-reference-options'):properties;
  if(field.proposedType==='unresolved'||remaining.length||field.review==='NEEDS_CONFIRMATION'&&!properties.length&&!suppliedLists.has(field.key))pending.push(pendingItem('FIELD_PROPERTY_REVIEW','字段存在未裁决或未支持的属性，不能签署为已实现。',{
   key:field.key,label:field.label,properties:copy(remaining),
   ...Object.fromEntries(['review','basis','sourceQuote','source','sourceRef'].filter(key=>own(field,key)).map(key=>[key,copy(field[key])]))
  }));
 }
 pending.push(...listReferences.pending);
 const fields=withDocumentDemoOptions(listReferences.fields),detailSchemas=[],dictionaries=[],sourcePolicies=[];
 const reviewObjectCandidates=fields=>{
  const missing=fields.filter(field=>field.referenceObject&&!field.options?.length&&!field.optionSource&&
   !pending.some(item=>item.code==='REFERENCE_SOURCE_REVIEW'&&(item.key===field.key||item.field===field.key)));
  // Bare archive names share one clarification. Preserve each source locator
  // and its unresolved structure, and leave explicit constraints independent.
  const grouped=pending.filter(item=>item.code==='FIELD_PROPERTY_REVIEW'&&item.properties?.length&&
   item.properties.every(prop=>(prop.property||prop)==='referenceScenario')&&missing.some(field=>
    field.key===item.key&&!field.reference?.kind&&field.referenceScenario?.evidence.length===0&&!field.referenceScenario.requiredFeatures.length));
  if(grouped.length>1){
   for(const item of grouped)pending.splice(pending.indexOf(item),1);
   pending.push(pendingItem('REFERENCE_SOURCE_REVIEW',grouped.map(item=>item.label).join('、')+'各用哪种选择方式，有哪些可用的编码和名称？缺少来源的字段可先保留空态。',{fields:grouped}));
  }
  for(const field of missing){
   if(grouped.length>1&&grouped.some(item=>item.key===field.key))continue;
   pending.push(pendingItem('REFERENCE_SOURCE_REVIEW','对象身份已识别，但候选档案和稳定ID尚未提供；保留空态，展示结构仍按场景依据确定。',{key:field.key,label:field.label,sourceQuote:field.sourceQuote,source:copy(field.source||{})}));
  }
 };
 reviewObjectCandidates(fields);
 for(const [key,list] of collections){
  const applied=applyDocumentDemoDictionaries(source,list.map(toPlanField),{allowDemo:!own(options,'records')&&options.empty!==true}),columns=withDocumentDemoOptions(applied.fields);
  reviewObjectCandidates(columns);
  for(const issue of applied.pending||[])pending.push(pendingItem('SOURCE_POLICY_REVIEW',issue.message||issue.reason||'原文字典或初始数据仍需逐项确认。',{collection:key,sourceCode:issue.code,sourceQuote:issue.sourceQuote,source:copy(issue.source??null)}));
  dictionaries.push(...applied.applied.map(item=>({...item,collection:key})));
  sourcePolicies.push({collection:key,...copy(applied.sourcePolicy)});
  const definition=(page.documentFields?.details||[]).find(item=>item.key===key);
  detailSchemas.push({key,label:definition?.label||'明细',fields:columns});
 }
 const flatSelectKeys=new Set();
 const config=editable=>({tabs:detailSchemas.map(table=>({key:table.key,label:table.label,source:table.key})),tables:Object.fromEntries(detailSchemas.map(table=>['detail-'+table.key,{columns:table.fields.map(field=>{
  const {sourceQuote,default:defaultValue,...column}=field;
  return {...column,type:column.type==='select'?'text':column.type,...(flatSelectKeys.has(field.key)?{editorType:'select'}:{}),width:column.control?145:column.percentage?95:125,editable:editable&&!field.readonly};
 })}]))});
 const entity={identity,fields,details:Object.fromEntries(detailSchemas.map(table=>[table.key,[]]))};
 const mdf=Object.fromEntries(Object.entries(draftEvidence.businessObject).filter(([,evidence])=>evidence.status==='provided').map(([key,evidence])=>[key,evidence.value]));
 if(Object.keys(mdf).length)entity.mdf=mdf;
 if(own(options,'records'))entity.records=copy(options.records);
 else if(options.empty===true)entity.records=[];
 const initial=!sheet&&!own(options,'records')&&options.empty!==true?documentInitialRecords({source,fields,identity,collections:detailSchemas}):null;
 if(initial){
  entity.records=initial.records||[];
  if(initial.status==='pending'){
   pending.push(pendingItem('SOURCE_POLICY_REVIEW',initial.message+'；按原文复核表头 '+initial.headerFields.join('、')+' 与明细 '+initial.detailColumns.join('、')+'。',{sourceQuote:initial.sourceQuote,recordLines:initial.recordLines}));
  }else{
   for(const field of [...fields,...detailSchemas.flatMap(t=>t.fields)]){
    const domain=initial.domains.get(field.key);
    if(!domain||field.options?.length)continue;
    const declaration=suggestions.find(item=>item.key===field.key);
    if(field.type==='text'&&!field.control&&!field.referenceScenario&&!declaration?.editorType&&!declaration?.pendingProperties?.length&&
       !field.source?.cells?.type?.raw&&domain.items.every(item=>!item.children)&&
       !hasDeclaredDocumentEditor(field,{source,scope:declaration?.scope})){
     field.type='select';flatSelectKeys.add(field.key);
    }
    if(field.control==='reference'||field.type==='select'&&!field.control){
     field.options=copy(domain.items);field.optionSource={kind:'provided',label:'原文明确的演示选项',sourceQuote:domain.quote};
    }
   }
  }
 }
 pending.unshift(pendingItem('SEMANTIC_REVIEW_REQUIRED','这是可审查草案，需由实际宿主核对原文、字段、数据来源、动作及交付范围后填写 reviewer 并签署。'));
 if(!sheet&&!initial)pending.push(pendingItem('DEMONSTRATION_SCOPE','未提供原文初始数据时保持空表；仅录入原文明示的演示明细，已有 records（含空数组）保持不变。企业字典、财务公式、组织关联和权限均未推定。'));
 if(dictionaries.length)pending.push(pendingItem('UNIT_POLICY','保留原字段单位；仅明确配置行级单位时采用候选单位，候选单位不一致会显示待确认。'));
 if(usageIntent)pending.push(pendingItem('USAGE_INTENT_REVIEW','核对使用场景、工作台范围与交付格式；无工作台交付仍需原文支持的 shell:frame=none 审查。',{sourceQuote:usageIntent.sourceQuotes[0]}));
 const scope=recommendation.deliveryScope?.scope||'document';
 if(scope==='both')pending.push(pendingItem('DASHBOARD_SEPARATE_PLAN','本草案只覆盖单据部分；联合交付还需独立看板计划及共享快照核对。'));
 // Initial editing intent follows the recommended title. The shared BIP carrier
 // then replaces a detail entry with its list; explicit editing entries stay valid.
 const defaultEntry=documentOperationIntent(source).editing&&/(?:录入|编辑)(?:页面|页)?$/u.test(String(page.title||'').trim())?editKey:detailKey;
 const owned=quote=>typeof quote==='string'&&quote.trim()?quote:null;
 const originalTitleQuote=namedDocumentDraftQuote(source,options.parsedInput,page.title||title);
 const fallback=owned(page.sourceQuote)||source;
 const pageQuote=originalTitleQuote&&!originalTitleQuote.includes(fallback.trim())?originalTitleQuote:fallback;
 const plan={version:1,name,terminal:'pc',title,requirement,frame:'workbench',theme:options.theme||'red',
  semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:pending.map(item=>item.message)},
  entities:{[entityKey]:entity},pages:[
   {key:editKey,title,kind:'edit',entity:entityKey,actions,sourceQuote:draftEvidence.sourceOwnership.headings.find(heading=>heading.status==='proposed')?.sourceQuote||pageQuote,routes:{detail:detailKey},config:config(true)},
   {key:detailKey,title:detailTitle,kind:'detail',entity:entityKey,actions:['edit',...(!noCreate?['create']:[])],detailEditPolicy:{mode:'editable',sourceQuote:pageQuote},sourceQuote:pageQuote,routes:{edit:editKey},config:config(false)}
  ],entry:options.entry==='edit'?editKey:options.entry==='detail'?detailKey:defaultEntry,
  requirementAttestation:{delivered:'PARTIAL',reason:'可审查草案，尚未签署语义审查、宿主测试及完整交付。'}};
 for(const document of plan.pages){
  const support=planDocumentSupport(sheet?.request||source,{kind:document.kind});
  if(support)document.config.documentSupport=support;
 }

 addDocumentListEntry(plan,{entityKey,title:strippedTitle||title,request:sheet?.request||source,explicitEntry:options.entry,pending});
 const detailRulePending=applyDetailColumnRuleSuggestions(plan,source);pending.push(...detailRulePending);
 const decidedCollections=new Set(detailRulePending.filter(item=>item.rule==='row-decision').map(item=>item.collection));
 const decidedFields=new Map((plan.pages.find(item=>item.kind==='edit')?.config.tabs||[]).filter(tab=>decidedCollections.has(tab.source||tab.key)).flatMap(tab=>plan.pages.find(item=>item.kind==='edit').config.tables['detail-'+tab.key].columns.map(field=>[field.key,field])));
 plan.semanticReview.unresolved=pending.map(item=>item.message);
 applyUsageIntent(plan,usageIntent,{source:options.source});
 const diagram=draftDiagramChoice(options,recommendation.requirementSha256);
 if(diagram.decision)plan.businessFlowDiagram=diagram.decision;
 else pending.push(pendingItem('FLOW_DIAGRAM_CHOICE','生成前明确流程图 generate/skip 选择，草案不会替用户确认。'));
 return {version:1,status:'DRAFT_REQUIRES_REVIEW',plan,pending,...(diagram.evidence?{businessFlowDiagramEvidence:diagram.evidence}:{}),requestedScope:scope,generatedScope:'document',requirementSha256:recommendation.requirementSha256||digest(source),
  fieldMapping:suggestions.map(field=>({key:field.key,label:field.label,scope:field.scope,collection:field.collection,semantic:field.semantic,type:decidedFields.has(field.key)?(decidedFields.get(field.key).editorType==='select'?'select':decidedFields.get(field.key).type):flatSelectKeys.has(field.key)?'select':field.proposedType,...(decidedFields.has(field.key)?Object.fromEntries(['options','precision','visibleWhen','formula','required'].filter(key=>own(decidedFields.get(field.key),key)).map(key=>[key,copy(decidedFields.get(field.key)[key])])):{}),...Object.fromEntries(['control','reference','referenceObject','referenceScenario','temporal'].filter(key=>own(field,key)).map(key=>[key,copy(field[key])])),source:copy(field.source||{}),sourceQuote:field.sourceQuote,sourceRef:field.sourceRef})),
  dictionaries,sourcePolicies,sourceOwnership:draftEvidence.sourceOwnership,businessObjectMetadata:draftEvidence.businessObject,referencePolicies:{company:referenceEvidence.policy,lists:listReferences.policies,scenarios:suggestions.filter(field=>field.referenceScenario).map(field=>({key:field.key,scope:field.scope,collection:field.collection,scenario:copy(field.referenceScenario)}))},defaults:{records:initial?.status==='pending'?'initial source records require review':own(entity,'records')?'provided':sourcePolicies.some(item=>item.demoFacts.status==='provided')?'original requirement supplies initial demonstration rows':sourcePolicies.some(item=>item.demoFacts.status==='forbidden')?'original requirement explicitly excludes initial demonstration data':'no initial source rows; omitted records remain empty',newRecordDetails:copy(entity.details),entry:plan.entry,createAllowed:!noCreate},
  note:'Draft creation does not materialize a delivery or sign any semantic review.'};
}
