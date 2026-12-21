import {directReadonlyDetail} from '../lib/readonly-detail-source.mjs';
import {inspectMobileVoucherStatuses,assertMobileVoucherStatuses} from '../lib/mobile-status-planning.mjs';
import {implicitMobileSections,mobilePageTitle,mobilePageKind} from '../lib/mobile-page-draft.mjs';
import {planDocumentSupport} from '../lib/document-support.mjs';
import {sourceParts} from '../lib/source-disposition.mjs';
import {assertSourceVisualReview} from '../lib/source-visual-review.mjs';
import {compileBusinessDialogs,hasBusinessDialog} from '../lib/business-dialogs.mjs';
import {compileInlineAlerts} from '../lib/inline-alerts.mjs';
import {pageSourceQuotes} from '../lib/page-source-evidence.mjs';
import {isDeepStrictEqual} from 'node:util';
import {documentMarkdownFieldTables} from '../lib/document-markdown-fields.mjs';
import {validateTitleSourceQuote} from '../lib/source-title-ownership.mjs';
import {resolveStructureContext,stageStructureParent} from '../lib/source-structure-context.mjs';
import {resolveDeliveryReviewContext,stageDeliveryReviewParent,deliveryReviewSummary} from '../lib/delivery-review-context.mjs';
import {isFindingControlKey} from '../lib/review-mechanics.mjs';
import {populateDocumentDemoRecords} from '../lib/document-demo-data.mjs';
import {normalizeProjectedNumericRecords} from '../lib/numeric-record-values.mjs';
import {normalizeBipDetailListCarriers} from '../lib/document-list-carrier.mjs';
import {validateTreeRecordIdentityDataset} from '../lib/tree-record-identity.mjs';
import {treeRecordDefaultGroups} from '../lib/tree-record-plan-draft.mjs';
import {documentOperationIntent,suggestDocumentFields,suggestStandardListFields,documentDefinitionSource,DOCUMENT_FIELD_PROPS,validateDocumentFieldConfig,validateDocumentControlValue,validateDocumentBackfillScope,projectDocumentOptions} from '../lib/document-field-semantics.mjs';
import {declaredCurrencyUnits} from '../lib/document-reference-scenarios.mjs';
import {validatePlanReferenceScenarios} from '../lib/reference-scenario-projection.mjs';
import {validatePlanEditStatePolicies} from '../lib/edit-state-policy-evidence.mjs';
import {loadParsedRequirementInput,stageParsedRequirementInput,requiresParsedRequirementInput,verifiedRequirementInput} from '../lib/requirement-input.mjs';
import {suggestDocumentScope} from '../lib/input-source-ownership.mjs';
import {verifyWorkflowObligations,workflowObligationKinds} from '../lib/workflow-obligations.mjs';
import {validateDetailColumnRules} from '../lib/detail-column-rules.mjs';
import {resolveDeliveryScope,suggestDashboardMetrics} from '../lib/dashboard-metric-planning.mjs';
import {assertDashboardShell} from '../lib/dashboard-shell-scope.mjs';
import {validateUsageIntent} from '../lib/usage-intent.mjs';
import {assertSupportedLayout,maskingRequirement,unsupportedLayoutEvidence,isLeftTableCardComposition,LEFT_TABLE_CARD_RECIPE} from '../lib/layout-support-policy.mjs';
import {validateDocumentEditAppearance} from '../lib/document-edit-appearance.mjs';
import { PRODUCT_STATE_DIR, LEGACY_STATE_DIRS } from '../../core/src/product-identity.mjs';
import fs from'node:fs/promises';import{realpathSync}from'node:fs';import path from'node:path';import{fileURLToPath,pathToFileURL}from'node:url';import crypto from'node:crypto';
import{sealProductionReview}from'./review-production.mjs';import{query as queryMemory}from'./memory/store.mjs';import{loadProductAdapter,installedProductAdapters}from'../lib/product-runtime.mjs';import{readReferenceFidelityRequest}from'../lib/reference-fidelity.mjs';
import{priorDeliveryEvidence}from'../lib/coverage-audit.mjs';
import{classifySaveNavigationQuote,confirmedTarget}from'../lib/save-navigation-quote.mjs';
import{hasExplicitUniqueEvidence}from'../lib/foreign-key-evidence.mjs';
import{inspectRequiredRules}from'../lib/required-rule-review.mjs';
import{inspectEditReturnSection,isDirectEditReturnQuote,inspectEditCancelSection,isDirectEditCancelQuote,isLegacyEditCancelQuote}from'../lib/edit-return-source.mjs';
import{hasBusinessKeyEvidence}from'../lib/business-intent.mjs';
import{assertBusinessDeclarations,businessEntityLabels}from'../lib/business-declarations.mjs';
// Adapters are loaded per terminal, so a PC plan no longer imports the mobile builder's modules and a
// mobile plan no longer imports PC business-instance/composition. The catalogue gate and the page
// helpers each product owns itself; this file keeps only the shared planning sequence.
// Each terminal's adapter is looked up in the closure that owns it (a Pack once it ships one, otherwise the
// runtime mount), so planning or cataloguing one product never needs the other product's tree to exist.
async function loadAdapter(terminal){return loadProductAdapter(terminal);}
async function installedAdapters(){const found=[];for(const runtime of installedProductAdapters()){try{found.push(await loadProductAdapter(runtime.terminal));}catch{}}return found;}
function navigationListTitle(plan,page){
 const choices=plan.pages.filter(item=>item.entity===page.entity&&['list','tree-list'].includes(item.kind));
 const target=page.routes?.list?choices.find(item=>item.key===page.routes.list):choices.length===1?choices[0]:null;
 return target?.title;
}
export const modes={dashboard:'StandardDashboardTinperTemplate',list:'StandardListTinperTemplate',detail:'DetailPageTinperTemplate',edit:'DetailPageTinperTemplateEdit',flow:'DetailPageFlowTinperTemplate',switch:'DetailPageLayoutSwitchTinperTemplate','tree-list':'ApiSupportPublish',workbench:'StandardWorkbenchTinperTemplate'};
const requireValue=(ok,message)=>{if(!ok)throw Error('Plan: '+message)};
// What each terminal actually accepts, and what the control becomes. The committed
// matrix in references/field-type-matrix.json is asserted against these, so the
// docs cannot claim a type the planner would reject (task 2.5).
export const PC_FIELD_TYPES={text:'text',number:'number',money:'money',date:'date',textarea:'textarea',select:'select',checkbox:'checkbox'};
export const MOBILE_FIELD_TYPES={text:'text',number:'number',money:'number',date:'datetime',textarea:'textarea',select:'picker',switch:'switch',checkbox:'checkbox',radio:'radio',selector:'selector',datetime:'datetime'};
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(x)&&!['constructor','prototype','__proto__'].includes(x);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
export {directReadonlyDetail} from '../lib/readonly-detail-source.mjs';
export function validCreateOnlySource(source,field){
 const quote=field.sourceQuote;
 if(typeof quote!=='string'||!quote.trim()||!source.includes(quote)||!quote.includes(field.label)||!/(?:新增|新建|创建)时必填/.test(quote)||/(?:历史|旧版|此前|如果|假如|仅当|除非|无需|不需要|不要求|不必|取消|不再|可能|待定|示例)/.test(quote)||/[“”‘’"'`]/.test(quote))return false;
 let historical=false,fence=false;
 for(const raw of source.split(/\r?\n/)){
  const line=raw.trim();if(/^(?:`{3,}|~{3,})/.test(line)){fence=!fence;continue;}if(fence)continue;
  if(/^#{1,6}\s*/.test(line))historical=/(?:历史|旧版|此前|条件|假设)/.test(line);
  if(historical||/^(?:>|历史|此前|之前|如果|假如|仅当|除非)/.test(line))continue;
  if(line===quote.trim())return true;
  if(!line.startsWith('|')&&line.split(/[。！？!?]/).some(part=>part.trim()===quote.trim().replace(/[。！？!?]$/,'')))return true;
 }
 return false;
}
const allowed=(obj,keys,where)=>{requireValue(obj&&typeof obj==='object'&&!Array.isArray(obj),where+' must be an object');for(const key of Object.keys(obj))requireValue(keys.includes(key),'unsupported '+where+'.'+key);};
// Hints are quotations for semantic review, never automatic plan declarations or proof.
export function businessRuleHints(source) {
 const hints=[];let unsafeSection=false,inFence=false;
 for (const line of source.split(/\r?\n/)) {
  const quote=line.trim();
  if (/^(?:`{3,}|~{3,})/.test(quote)) { inFence=!inFence; continue; }
  if (inFence) continue;
  if (/^#{1,6}\s*/.test(quote)) unsafeSection=/(?:历史|旧版|此前|条件|假设)/.test(quote);
  if (unsafeSection) continue;
  if (!quote.startsWith('|') || !quote.endsWith('|')) continue;
  const cells=quote.slice(1,-1).split('|').map(x=>x.trim());
  if(cells.length<3 || !cells[0] || /^(?:字段|类型|示例与约束|-+:?)$/.test(cells[0])) continue;
  const context=cells.slice(2).join(' | ');
  if (/[“”‘’"'`]/.test(context) || /(?:历史|之前|此前|旧版|如果|假如|仅当|除非|不要求|无需|不必|不再|不一定|未决定|待确认|允许重复|可以重复)/.test(context)) continue;
  if (hasBusinessKeyEvidence(source,quote,{fieldLabel:cells[0]})) hints.push({kind:'business-key',fieldLabel:cells[0],sourceQuote:quote,review:'NEEDS_SEMANTIC_REVIEW',suggestedDeclaration:{target:'entity.businessKeyPolicy',unique:true,readonlyOnEdit:true},planHint:'PC entity.businessKeyPolicy: field, unique:true, readonlyOnEdit:true, sourceQuote；仅适用已确认的本地模拟规则，必须做新增、编辑和重复写入反例。'});
  if (/(?:^|[，,；; ])非负(?:$|[，,；; ])/.test(context)) hints.push({kind:'nonnegative',fieldLabel:cells[0],sourceQuote:quote,review:'NEEDS_SEMANTIC_REVIEW',suggestedDeclaration:{target:'entity.fields[].min',value:0},planHint:'核对字段类型为 number 或 money 后声明 min:0，实测负数拒绝和零值通过。'});
 }
 unsafeSection=false;inFence=false;
 for (const line of source.split(/\r?\n/)) {
  if (/^\s*(?:`{3,}|~{3,})/.test(line)) { inFence=!inFence; continue; }
  if (inFence) continue;
  if (/^#{1,6}\s*/.test(line)) unsafeSection=/(?:历史|旧版|此前|条件|假设)/.test(line);
  if (unsafeSection || /[“”‘’"'`]/.test(line) || /(?:历史|之前|此前|旧版|如果|假如|仅当|除非|不要求|无需|不必|不再)/.test(line)) continue;
  for (const piece of line.split(/[。！？!?；;]/)) {
  const quote=piece.trim();
  if (/^取消(?:后)?返回列表且不保存修改$/.test(quote)) hints.push({kind:'cancel-list',sourceQuote:quote,review:'NEEDS_SEMANTIC_REVIEW',suggestedDeclaration:{target:'page.cancelNavigation',value:{target:'list'}},planHint:'核对编辑页面及同实体列表路由后声明 cancelNavigation:{target:"list",sourceQuote}，真实验证取消不保存与落点。'});
 }
 }
 return hints;
}
// Layout words inside a reference describe that component, not its host page.
// Keep original text for field/source review; mask only the separate page-layout
// reading. Explicit page subjects reset the local reference scope.
const pageLayoutRules=[
 [/左(?:表|列表).*右(?:详情|卡)|左侧列表.*右侧(?:详情|卡)/u,'detail','record-workspace-left-list-detail.v1'],
 [/左树.*右详情/u,'detail','tree-detail-workspace.v1'],
 [/左树.*右表|分类树.*列表/u,'tree-list'],
 [/上下双表|并列多表|多表联动/u,'list','table-group-workspace.v1'],
 [/页签.*(?:栅格|弹窗)|多区组合|组合组件/u,'detail','component-workspace.v1'],
 [/上下分栏|纵向容器|上下布局/u,'detail','basic-vertical-layout.v1'],
 [/详情.*(?:业务助手|辅助区)/u,'detail','detail-with-assistant.v1'],
 [/三栏|左中右|左右分栏|横向容器/u,'detail','basic-horizontal-layout.v1'],
 [/布局切换|标准\/流式/u,'switch'],[/流式|锚点/u,'flow']
];
function pageLayoutNarrative(source,{excluded=[]}={}) {
 const reference = /参照|reftabletree|reftable|reftree|treeselect/iu;
 const pageSubject = text => {
  const direct=/^\s*([^，,。；;]{0,40}?)(?:页面|界面|工作区|整页)(?:布局)?\s*(?:采用|使用|为|是|设置为|设计为|呈现为)/u.exec(text);
  if(direct&&!reference.test(direct[1]))return true;
  const request=/^\s*(?:生成|创建|设计|制作)([^，,。；;]{0,50}?)(?:页面|界面|工作区)/u.exec(text);
  return !!request&&!reference.test(request[1]);
 };
 return documentDefinitionSource(source).split(/([。；;！？!?\r\n])/u).map(sentence=>{
  if(/^[。；;！？!?\r\n]$/u.test(sentence))return sentence;
  let referenceScope=false;
  return sentence.split(/([，,])/u).map(clause=>{
   if(/^[，,]$/u.test(clause))return clause;
   if(pageSubject(clause))referenceScope=false;
   else if(reference.test(clause))referenceScope=true;
   if(referenceScope)return clause.replace(/[^\r\n]/gu,' ');
   // Shell choice belongs to usage intent. Bare "带工作台" is also a frame
   // choice; keep explicitly named workbench home/pages as page evidence.
   // Negative declarations remain in the source, not positive page evidence.
   return clause.replace(/工作台(?:的)?(?:外壳|框架|壳)|(?:带上|带)[ \t]*(?:(?:标准|完整|现有|默认)[ \t]*)?工作台(?!首页|主页|页面|页|应用|功能)/gu,value=>' '.repeat(value.length)).replace(
    /(?:不是|并非|不采用|不使用|不用|不要|无需|无须|不需要|不生成|不制作|不做|不包含|不含|不带)(?:(?:扩展成|生成|制作|采用|使用)[ \t]*)?(?:标准)?[ \t]*(工作台(?:首页)?|首页|左树[^，,。；;\r\n]{0,24}?右(?:可编辑表|编辑|详情|表)|分类树[^，,。；;\r\n]{0,24}?列表|左(?:侧列表|列表|表)[^，,。；;\r\n]{0,24}?右(?:侧)?详情|上下双表|并列多表|多表联动|多区组合|组合组件|上下分栏|纵向容器|上下布局|三栏|左中右|左右分栏|横向容器|布局切换|标准\/流式|流式|锚点)(?:页面|页|布局)?/gu,
    (value,layout)=>{excluded.push(layout);return ' '.repeat(value.length);});
  }).join('');
 }).join('');
}

function requestsStandardListCardView(text){
 const clauses=text.split(/[，,。；;！？!?\r\n]/u).filter(clause=>!/(?:不要|不需要|无需|不用|不使用|不采用|不生成|不做|不是|并非|禁止|不支持|不提供|不允许|不能)[^，。]{0,16}(?:视图|工作区|组合|标准列表)/u.test(clause));
 const list=clauses.some(clause=>/列表|台账|standardlisttinpertemplate/iu.test(clause));
 const named=clauses.some(clause=>/左(?:表|列表)右(?:卡片?|详情)(?:模式|视图)/u.test(clause));
 if(!list&&!named)return false;
 if(clauses.some(clause=>/工作区组合|组合工作区|受控组合|组合页|组合布局|record-workspace-left-list-detail\.v1/u.test(clause)))return false;
 return named||clauses.some(clause=>/(?:点(?:击|选)?|切换|打开)[^，。]{0,16}卡片视图|卡片视图[^，。]{0,12}(?:切换|切回)/u.test(clause));
}

// The first-use template picker is a page declaration, even when the heading
// only names an application. Keep the original quotation and field suggestions;
// selecting a template does not establish field ownership or business facts.
function selectedPcTemplateKinds(text) {
 const narrative=pageLayoutNarrative(text);
 const choices=[...narrative.matchAll(/(?:^|[。；;\r\n])[ \t]*页面(?:模板)?(?:用|使用|采用)[ \t]*【([^】]+)】/gu)];
 if(choices.length!==1)return [];
 const labels=choices[0][1].split(/[+＋]/u).map(value=>value.trim());
 const kinds={'标准列表':'list','标准工作台':'workbench','左树右表':'tree-list','详情主子表':'detail'};
 if(!labels.length||labels.some(label=>!kinds[label])||new Set(labels).size!==labels.length)return [];
 const intent=documentOperationIntent(text);
 const readonly=intent.readonly||/(?:^|[。；;\r\n])[ \t]*详情(?:页面|页)?(?:为|是)?(?:只读|仅供查看|仅供浏览)(?=[，,。；;\r\n]|$)/u.test(narrative);
 const creation=[...documentDefinitionSource(text).matchAll(/(?:^|[【、，,。；;\r\n])[ \t]*((?:创建|新建|新增|录入|编辑)[^、，,。；;【】\r\n]{0,24}(?:订单|单据|表单))(?=[、，,。；;】\r\n]|$)/gu)].length>0;
 return labels.map(label=>kinds[label]==='detail'&&!readonly&&(intent.editing||creation)?'edit':kinds[label]);
}

export async function recommend(source,{terminal='pc',memoryRoot}={}){
 const layoutSupport=assertSupportedLayout({source,terminal,stage:'recommend'});
 requireValue(['pc','mobile'].includes(terminal),'unknown terminal');const closure=await loadAdapter(terminal);const adapter=closure.adapter;
 const deliveryScope=terminal==='pc'?resolveDeliveryScope(source):null;
 const mobileVoucherStatusReview=terminal==='mobile'?inspectMobileVoucherStatuses({source}):null;
 const dashboardPlanning=terminal==='pc'&&['dashboard','both'].includes(deliveryScope.scope)?suggestDashboardMetrics(source,suggestDocumentFields(source).fields):null;
 await adapter.validateRecommendCatalog({root:closure.root,fs,path,requireValue,modes});
 const sections=source.split(/(?=^#{1,3}\s*(?:页面|page)\s*[:：])/im).filter(s=>s.trim()),explicitUnits=sections.filter(s=>/^#{1,3}\s*(?:页面|page)\s*[:：]/im.test(s));
 const ordinary=source.split(/(?=^#{1,3}\s+)/m).filter(s=>/^#{1,3}\s*(?:列表|详情|编辑|工作台|看板|仪表板|数据大屏|详情和编辑|详情与编辑)\s*$/m.test(s.split('\n')[0]));
 const units=explicitUnits.length?explicitUnits:ordinary;const mobileParts=terminal==='mobile'&&!units.length?implicitMobileSections(source):[];const parts=units.length?units:mobileParts.length?mobileParts:[source];const pages=[];let hasLayoutConflict=false;
 for(const[at,text]of parts.entries()){const documentSuggestion=terminal==='pc'?(()=>{const document=suggestDocumentFields(text),list=suggestStandardListFields(text);return list.fields.length&&!document.fields.length?{...document,...list,basis:'原文明示标准列表字段，操作和查询仍待语义审查'}:document;})():null,layoutExclusions=[];const heading=text.split('\n')[0].replace(/^#+\s*(?:页面|page)?\s*[:：]?\s*/i,'').trim(),body=text.toLowerCase(),layoutBody=pageLayoutNarrative(text,{excluded:layoutExclusions}).toLowerCase(),layoutHeading=pageLayoutNarrative(heading),layoutRule=pageLayoutRules.find(([pattern,,recipe])=>pattern.test(layoutBody)&&(recipe!=='detail-with-assistant.v1'||(documentSuggestion?.kind!=='edit'&&planDocumentSupport(layoutBody,{kind:'detail'})?.business)));const explicitWorkbench=/(?:^|制作|生成|创建|设计)(?:一个|一张|一份)?(?:标准)?(?:工作台(?:首页)?|首页)(?:页面|页)?[。！!]?$/u.test(layoutHeading);let kind,recipe;
  const listCardView=terminal==='pc'&&(!layoutRule||['record-workspace-left-list-detail.v1','basic-horizontal-layout.v1'].includes(layoutRule[2]))&&requestsStandardListCardView(layoutBody);
  if(terminal==='mobile'){kind=mobilePageKind(mobilePageTitle(heading),text);}
  else if(/看板|仪表板|数据大屏|dashboard/i.test(heading.replace(/(?:不需要|无需|不要|不含|不做|不生成|不包含)(?:生成|制作)?(?:数据|运营|经营)?(?:看板|仪表板|数据大屏|dashboard)/gi,'')))kind='dashboard';
  else if(/工作台|首页/.test(layoutHeading)&&!/三栏|左树|左表|多表|组合/.test(layoutHeading)&&(units.length||explicitWorkbench||documentSuggestion?.kind!=='edit'))kind='workbench';
  else if(listCardView)kind='list';
  else if(layoutRule){[,kind,recipe]=layoutRule;}
  // Purpose prose can mention the shell while requesting an editable document.
  // Explicit page sections and composition recipes retain their own page scope.
  else if(!units.length&&!explicitWorkbench&&documentSuggestion?.kind==='edit')kind='edit';
  else if(/工作台|首页/.test(layoutHeading))kind='workbench';
  else if(/列表|台账/.test(heading))kind='list';
  else if(documentSuggestion?.kind)kind=documentSuggestion.kind;
  else if(/编辑|新增|表单/.test(heading))kind='edit';
  else if(/详情|浏览/.test(heading))kind='detail';
  else if(/列表|表格/.test(body)&&/查询|分页|筛选/.test(body))kind='list';
  else if(/表单|录入|填写/.test(body)&&/保存|提交/.test(body))kind='edit';
  if(layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED'&&unsupportedLayoutEvidence(text)){kind=layoutSupport.decision.target===LEFT_TABLE_CARD_RECIPE?'list':'tree-list';recipe=null;}
  const ambiguity=[];
  if(terminal==='pc'){
   const pageClauses=layoutBody.split(/[，,。；;！？!?\r\n]/u).filter(clause=>!/(?:不采用|不使用|无需|不需要|不要|不做|不是|排除)[^，,。]{0,10}(?:树状表|日程视图|左树右卡)/u.test(clause));
   const capability=pageClauses.some(clause=>/树状表|(?:表格)?首列[^。]{0,14}(?:逐级|层级|展开子)/u.test(clause))?'TREE_GRID_NEEDS_REVIEW：树状表要求在表格行中逐级展开，请审查父子关系、选中策略及可用的树状表模板。':
    pageClauses.some(clause=>/日程视图|日历视图|排班日历/u.test(clause))?'CALENDAR_VIEW_NEEDS_REVIEW：日程需要时间段、日周切换及事件布局；普通列表无法交付该视图。':
    pageClauses.some(clause=>/左树右(?:卡片?|详情卡)/u.test(clause))?'TREE_CARD_NEEDS_REVIEW：确认左侧树选中记录与右侧浏览卡的绑定；该页面不自动降为详情页。':null;
   if(capability){kind=null;recipe=null;ambiguity.push(capability);hasLayoutConflict=true;}
   if(maskingRequirement(text))ambiguity.push('MASKING_SOURCE_REVIEW_REQUIRED：待绑定权限服务、已脱敏数据及导出范围；禁止将明文写入离线产物。');
  }
  if(terminal==='pc'&&kind&&layoutExclusions.some(text=>{
   const rejected=pageLayoutRules.find(([pattern])=>pattern.test(text))||(/工作台|首页/u.test(text)?[null,'workbench']:null);
   return rejected&&rejected[1]===kind&&(rejected[2]||null)===(recipe||null);
  })){hasLayoutConflict=true;kind=null;recipe=null;ambiguity.push('同一页面存在相互冲突的布局声明，须确认采用或排除的结构');}
  if(terminal==='pc'&&!explicitUnits.length&&heading==='列表'&&kind!=='list'&&kind!=='tree-list'){kind=null;recipe=null;ambiguity.push('列表标题与正文布局建议冲突，需审查实际页面结构');}if(!explicitUnits.length&&ordinary.length&&at===0)ambiguity.push('普通章节仅提供候选，需检查前言及其他章节是否还要求页面');if(!explicitUnits.length&&/^(?:详情和编辑|详情与编辑)$/.test(heading)){kind=null;recipe=null;ambiguity.push('章节同时涉及详情和编辑，需审查是否拆成两个页面');}if(!kind)ambiguity.push('无法确定正式页型，需Agent拆解页面范围');if(!units.length&&(!listCardView||/(?:独立|单独)(?:的)?(?:编辑|详情)页/u.test(body))&&/列表/.test(body)&&/详情|编辑/.test(body)&&!recipe)ambiguity.push('同段包含列表与详情/编辑，应拆成页面单元而非只选一个模板');
  pages.push({suggestedKey:'Page'+(at+1),title:terminal==='mobile'?mobilePageTitle(heading):documentSuggestion?.fields.length&&documentSuggestion.title?documentSuggestion.title:heading,...(documentSuggestion?.fields.length?{fieldSuggestions:documentSuggestion.fields,fieldInference:{basis:documentSuggestion.basis,pending:documentSuggestion.pending,constraints:documentSuggestion.constraints}}:{}),kind:kind||'unresolved',template:terminal==='pc'?modes[kind]||null:kind,recipe:recipe||null,sourceQuote:text.trim(),ambiguity});
 }
 if(terminal==='pc'&&!hasLayoutConflict&&parts.length===1&&!units.length){
  const selected=selectedPcTemplateKinds(source),primary=pages[0];
  if(selected.length){
   const application=/\bPC[ \t]*【([^】]+)】/iu.exec(source)?.[1]||primary.title;
   const suffix={list:'列表',workbench:'工作台',detail:'详情',edit:'编辑','tree-list':'列表'};
   const ambiguity=primary.ambiguity.filter(message=>!message.startsWith('无法确定正式页型')&&!message.startsWith('同段包含列表与详情/编辑'));
   pages.splice(0,pages.length,...selected.map((kind,index)=>{
    const page={...primary,suggestedKey:'Page'+(index+1),title:application+suffix[kind],kind,template:modes[kind],recipe:null,ambiguity:[...ambiguity]};
    if(kind==='workbench'){delete page.fieldSuggestions;delete page.fieldInference;}
    return page;
   }));
  }
 }
 if(terminal==='pc'&&!hasLayoutConflict&&parts.length===1&&!units.length&&pages.length===1&&deliveryScope.scope!=='unresolved'){
  const primary=pages[0],doc=suggestDocumentFields(source);
  if(deliveryScope.scope==='both'){
   const documentRequest=deliveryScope.requests.find(item=>item.kind==='document'),dashboardRequest=deliveryScope.requests.find(item=>item.kind==='dashboard');
   pages.splice(0,pages.length,
    {...primary,suggestedKey:'Page1',title:doc.title||documentRequest.sourceQuote,kind:doc.kind||'edit',template:modes[doc.kind||'edit'],recipe:null,sourceQuote:source.trim(),ambiguity:[],deliveryKind:'document'},
    {suggestedKey:'Page2',title:'经营看板',kind:'dashboard',template:modes.dashboard,recipe:null,sourceQuote:dashboardRequest.sourceQuote,ambiguity:[],deliveryKind:'dashboard'});
  }else if(primary.kind==='unresolved'){
   const kind=deliveryScope.scope==='dashboard'?'dashboard':doc.kind||'edit';
   Object.assign(primary,{kind,template:modes[kind],recipe:null,ambiguity:[],deliveryKind:deliveryScope.scope});
  }
 }
 const related=memoryRoot?await queryMemory(memoryRoot,{text:'',hops:0}):null;
 const limits=terminal==='pc'?(await displayBoundariesFor(adapter))?.planningLimits:null;
 return{version:1,status:pages.some(p=>p.ambiguity.length)||mobileVoucherStatusReview?.pending.length?'NEEDS_SEMANTIC_REVIEW':'READY_FOR_SEMANTIC_REVIEW',requirementSha256:sha(source),terminal,...(layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED'?{layoutSupport}:{}),...(limits?{planningLimits:limits}:{}),pages,...(terminal==='pc'?{deliveryScope,...(dashboardPlanning?{dashboardPlanning}:{}),businessRuleHints:businessRuleHints(source)}:{}),...(mobileVoucherStatusReview?{mobileVoucherStatusReview}:{}),businessFlowDiagramGate:{status:'REQUIRED_CHOICE',choices:['generate','skip'],requiredBefore:'materialize-and-produce',instruction:'在审查计划中写 businessFlowDiagram.choice，或在 produce 时显式传 --business-flow-diagram generate|skip；未选择不能把页面生成当作流程图已处理。'},memory:related?{warnings:related.warnings,rules:related.hits.filter(n=>n.type==='rule'&&n.active&&n.evidenceCurrent&&n.ruleCurrent),unavailableRules:related.hits.filter(n=>n.type==='rule'&&n.active&&(!n.evidenceCurrent||!n.ruleCurrent)),issues:related.hits.filter(n=>n.type==='issue_pattern')}:null,note:'结构建议不签发语义审查；Agent必须填写实体字段、数据、动作、流程图选择及依据后物化。'};
}
// An entity-level state machine: states, and the jumps the requirement actually
// asked for. Kept out of the materialise loop so the brace nesting stays legible.
export function compileLifecycle(name, entity, {requireValue, allowed, quote}) {
  const lc = entity.lifecycle;
  if (!lc) return;
  allowed(lc, ['statusField', 'states', 'transitions'], 'lifecycle');
  requireValue(entity.fields.some(field => field.key === lc.statusField), 'lifecycle.statusField must name an entity field');
  requireValue(Array.isArray(lc.states) && lc.states.length > 0, 'lifecycle.states must list at least one state');
  const values = lc.states.map(state => typeof state === 'string' ? state : state.value);
  requireValue(values.every(value => typeof value === 'string' && value.trim()) && new Set(values).size === values.length, 'lifecycle states need unique non-empty values');
  const states = values.map(value => { const found = lc.states.find(state => (typeof state === 'string' ? state : state.value) === value); return typeof found === 'string' ? { value: found, label: found } : found; });
  requireValue(Array.isArray(lc.transitions) && lc.transitions.length > 0, 'lifecycle.transitions must list at least one transition');
  const transitions = lc.transitions.map(move => {
    allowed(move, ['from', 'to', 'label', 'danger', 'sourceQuote'], 'lifecycle transition');
    const froms = (Array.isArray(move.from) ? move.from : [move.from]).map(String);
    requireValue(froms.length && froms.every(value => values.includes(value)), `transition from "${froms}" names a state outside lifecycle.states`);
    requireValue(values.includes(String(move.to)), `transition target "${move.to}" names a state outside lifecycle.states`);
    requireValue(typeof move.label === 'string' && move.label.trim(), 'a lifecycle transition needs a label');
    requireValue(move.danger == null || typeof move.danger === 'boolean', 'transition danger must be a boolean');
    quote(move.sourceQuote, `${name} 迁移 ${froms}→${move.to}`);
    return { from: froms, to: String(move.to), label: move.label, ...(move.danger ? { danger: true } : {}) };
  });
  entity.lifecycle = { statusField: lc.statusField, states, transitions };
}

// A plan reference is data, not a path to trust: it must resolve inside the directory that
// holds the plan, judged on the final target so a symlink cannot smuggle a read out.
export async function resolveRequirementPath(planFile, ref, label = 'plan.requirement') {
  requireValue(typeof ref === 'string' && ref.trim(), label + ' must be a path');
  const root = await fs.realpath(path.dirname(path.resolve(planFile)));
  const target = path.resolve(root, ref);
  let probe = target;
  const missing = [];
  for (;;) {
    try { await fs.access(probe); break; }
    catch (error) {
      if (error.code !== 'ENOENT') throw Error(label + ' 无法解析：' + error.code);
      missing.unshift(path.basename(probe));
      const parent = path.dirname(probe);
      if (parent === probe) throw Error(label + ' 指向不存在的目录：' + target);
      probe = parent;
    }
  }
  const real = path.join(await fs.realpath(probe), ...missing);
  requireValue(real === root || real.startsWith(root + path.sep),
    label + ' 越出规划文件所在目录，已拒绝读取：' + target + '（允许根 ' + root + '）');
  return real;
}

// 需求归属档位只此一处判定：materialize 用它登记，produce 用它决定能否出包。
// STRICT=本次确实跑过 recommend（凭工具落盘的登记文件）；WAIVED=计划指向盘上可核验的既往交付；
// NOT_REQUIRED=没有登记也没有豁免（库调用保持既有行为，正式出包入口会拒绝它）。
// 「这份计划是否声明了审计合同」按字段形状判，不按关键词或自然语言判：
// 这些字段都是 r14-r4 新增的具名承诺，旧入口生成的计划里没有它们。
export function speaksAuditContract(plan){
 const top=['requirementAttestation','requirementCoverage','requiredRuleProbes','requiredRuleWithdrawals','shellScope','coverageWaiver','sourceStructureParent','deliveryReviewParent'].some(key=>plan[key]!=null);
 if(top)return true;
 for(const page of plan.pages||[]){
  if(page&&(Object.hasOwn(page,'sourceQuotes')||page.titleSourceQuote!=null||page.displayScopes!=null||page.actionScopes!=null||page.saveNavigation!=null||page.saveScope!=null))return true;
 }
 for(const finding of plan.semanticReview?.findings||[]){
  if(finding&&finding.deliveredBy!=null)return true;
 }
 return false;
}

export async function resolveCoverageAudit({plan,planFile,source,memoryRoot}){
 const pc=plan.terminal==='pc';
 // 移动交付与 reference-fidelity 演示档不在本门禁范围内，明确返回 NOT_APPLICABLE，
 // 与"PC 正式交付但没登记"区分开，后者才会被 produce 拒绝。
 const referenceFidelity=(plan.deliveryProfile||'production')==='reference-fidelity';
 if(!pc||referenceFidelity)return {mode:'NOT_APPLICABLE'};
 const project=memoryRoot||path.dirname(path.resolve(planFile));
 const requirementDigest=sha(source);
 for(const [name,category] of [[PRODUCT_STATE_DIR,'recommendations-v2'],...[PRODUCT_STATE_DIR,...LEGACY_STATE_DIRS].map(n=>[n,'recommendations'])]){const file=path.join(project,name,category,requirementDigest+'.json');let text;try{text=await fs.readFile(file,'utf8');}catch(error){if(error.code==='ENOENT')continue;throw error;}let recorded;try{recorded=JSON.parse(text);}catch{throw Error('Invalid recommendation record: '+file);}if(recorded?.requirementSha256!==requirementDigest||recorded?.terminal!==plan.terminal||(category==='recommendations-v2'&&recorded?.structureAuditPolicy!=='STRUCTURE_V2'))throw Error('Conflicting recommendation record: '+file);return {mode:'STRICT'};}
 if(!plan.coverageWaiver){
  // 兼容旧入口：计划只用合同前的字段、也没跑过 recommend —— 这是 r14 之前就存在的直调形状，
  // 按「未登记的旧计划」出未审计档（可生成、明确标注、不可认证），不是静默跳过：档位与来历都写进回执。
  // 计划一旦开口声明任何审计合同（attested／具名范围／展示承诺／保存去向／deliveredBy），就必须真的经过登记：
  // 「说了新合同却没登记」既不能当旧计划豁免，也不能落进未审计档，只能被拒——否则未审计就成了绕开审查的后门。
  if(!speaksAuditContract(plan))return {mode:'UNAUDITED_LEGACY'};
  return {mode:'NOT_REQUIRED'};
 }
 allowed(plan.coverageWaiver.priorDelivery||{},['file','manifestSha256'],'coverage waiver prior delivery');
 const prior=path.isAbsolute(plan.coverageWaiver.priorDelivery.file)?plan.coverageWaiver.priorDelivery.file:path.resolve(path.dirname(path.resolve(planFile)),plan.coverageWaiver.priorDelivery.file);
 const actual=await fs.readFile(path.join(prior,'delivery-manifest.json'),'utf8').then(bytes=>sha(bytes),()=>null);
 requireValue(actual&&actual===plan.coverageWaiver.priorDelivery.manifestSha256,'coverageWaiver 声称的既往交付必须盘上真实存在且摘要相符，才能按旧计划放行：'+plan.coverageWaiver.priorDelivery.file+(actual?'（实测 '+actual.slice(0,12)+'…）':'（读不到 delivery-manifest.json）'));
 const evidence=priorDeliveryEvidence(prior);
 requireValue(evidence&&evidence.production&&evidence.production.requirementSha256===requirementDigest,'coverageWaiver 指向的旧包不属于本次需求（登记 '+String(evidence?.production?.requirementSha256??'无').slice(0,12)+'…，本次 '+requirementDigest.slice(0,12)+'…）：豁免只认同一需求的旧计划重跑，不能随手拿一个旧包顶数。');
 return {mode:'WAIVED',waiver:{priorDelivery:prior,requirementSha256:requirementDigest,priorRequirementSha256:evidence.production.requirementSha256,priorInstanceSha256:evidence.production.instanceSha256??null,manifestSha256:evidence.sha256}};
}
// Older reviews sometimes called the system save button a toolbar action when the
// cited requirement only asked to save. Keep an explicitly placed action for
// the renderer's normal surface check, even when its quote is a short excerpt.
export function normalizeEditSaveScopes(plan, source) {
 if (plan.terminal !== 'pc' || plan.layout || plan.deliveryProfile === 'reference-fidelity') return;
 const clauses = source.match(/[^。！？；;\n]+[。！？；;]?/gu) || [];
 // Accept only a plain save requirement. If the clause names a location,
 // custom operation or condition, preserve the author's scope for validation.
 const plainSave = /^(?:需(?:要)?|应(?:当)?|必须)?(?:支持|允许|可以|可|能|提供)?(?:编辑[与并和、及]?)?(?:正式)?保存(?:操作|功能|单据)?[。.]?$/u;
 for (const page of plan.pages) {
  if (page.kind !== 'edit' || !Array.isArray(page.actionScopes)) continue;
  if (Array.isArray(page.config?.toolbar?.actions) && page.config.toolbar.actions.includes('save')) continue;
  for (const scope of page.actionScopes) {
   if (scope?.action !== 'save' || scope.surface !== 'toolbar' || typeof scope.sourceQuote !== 'string') continue;
   const quote = scope.sourceQuote.trim();
   if (!quote.includes('保存')) continue;
   const quotedClauses = clauses.filter(clause => clause.includes(quote));
   const generic = clause => {
    const text = clause.trim().replace(/^[-*]\s+/u,'');
    const subject = [page.title,plan.title,'编辑页','页面','表单','单据'].find(name => name && text.startsWith(name));
    return plainSave.test(text.slice(subject?.length || 0).trim());
   };
   if (quotedClauses.length && quotedClauses.every(generic)) scope.surface = 'footer';
  }
 }
}

/**
 * Shared plan-to-instance projection. It performs no file writes, semantic approval,
 * contract sealing, generation or browser verification. Production retains its gates.
 */
// YonDesign 表格列宽公共规范 (https://docs.yonyoucloud.com/l/17E8a6e36A1F),
// Chinese defaults, rows 4–45; B2 defines title/content measurement and the 80% target.
// Explicit page.config.tables still replaces these generated defaults below.
function defaultPcColumnWidth(field,records){
 const label=String(field.label||''),name=label.replace(/[（(][^）)]*[）)]/gu,'').trim();
 if(field.type==='checkbox'||field.display==='checkbox')return 40;
 if(/^(序号|行号)$/u.test(name))return 46;
 const temporal=field.temporal;
 let base,fixed=false;
 if(temporal?.kind==='datetime'){base=temporal.precision==='second'?160:140;fixed=!temporal.range;}
 else if(temporal?.kind==='time'){base=temporal.range?160:80;fixed=true;}
 else if(temporal?.kind==='month'){base=80;fixed=!temporal.range;}
 else if(temporal?.kind==='date'||field.type==='date'){base=temporal?.range?190:100;fixed=true;}
 else if(/年度|年份/u.test(name)){base=60;fixed=true;}
 else if(/期间|年月/u.test(name)){base=80;fixed=true;}
 else if(/证件号|身份证|银行卡号/u.test(name))base=180;
 else if(/编码|编号|代码|单据号|单号|流水号/u.test(name))base=150;
 else if(/手机|电话/u.test(name))base=150;
 else if(/邮箱|电子邮件/u.test(name))base=180;
 else if(/详细地址/u.test(name))base=300;
 else if(/行政区/u.test(name))base=200;
 else if(/城市/u.test(name))base=90;
 else if(/^(年龄|性别)$/u.test(name))base=46;
 else if(/计量单位/u.test(name)||name==='单位')base=60;
 else if(/(?:部门|组织|公司|客户|供应商|单位|机构)(?:名称)?$/u.test(name))base=200;
 else if(/姓名|人员名称|报销人$|申请人$|制单人$|经办人$|审核人$|审批人$|负责人$|联系人$|业务员$/u.test(name))base=80;
 else if(/备注|描述|说明|处理结果/u.test(name)||field.type==='textarea')base=200;
 else if(/名称|品名/u.test(name))base=200;
 else if(field.percentage||/比例|折扣率|税率/u.test(name))base=90;
 else if(/单价/u.test(name))base=90;
 else if(field.type==='money'||/金额/u.test(name))base=120;
 else if(/次数/u.test(name))base=80;
 else if(field.type==='number'||/数量/u.test(name))base=100;
 else if(/币种/u.test(name))base=90;
 else if(/启用状态|发布状态/u.test(name))base=80;
 else if(/状态/u.test(name)||field.display==='status')base=100;
 else if(/类型|类别/u.test(name))base=100;
 else if(/附件|图片/u.test(name))base=80;
 else base=80; // Unclassified short text: expand from the actual title and common values.
 const measure=value=>20+Array.from(String(value)).reduce((width,char)=>width+(
  /[0-9]/u.test(char)?8:char==='-'?8:char==='*'?10:/[A-Za-z]/u.test(char)?12:/[\x00-\x7f]/u.test(char)?4:13),0);
 // Match the projected select/reference display text, including nested options;
 // short stored keys must not be mistaken for the visible label width.
 const optionLabels=new Map();
 const collect=options=>{for(const option of options){const object=option&&typeof option==='object';optionLabels.set(String(object?option.value:option),String(object?option.label??option.value:option));if(object&&option.children)collect(option.children);}};
 collect(projectDocumentOptions(field.options||[]));
 const rendered=value=>{
  if(value==null||value==='')return '';
  if(field.control==='reference')return (Array.isArray(value)?value:[value]).map(key=>optionLabels.get(String(key))??String(key)).join('、');
  if(optionLabels.has(String(value)))return optionLabels.get(String(value));
  if(Array.isArray(value))return value.map(rendered).join(' 至 ');
  if(typeof value==='object')return String(value.label??value.name??'');
  if(['number','money'].includes(field.type)&&typeof value!=='boolean'&&String(value).trim()!==''&&Number.isFinite(Number(value))){
   const percentage=field.percentage,number=Number(value)*(percentage?.storage==='ratio'?100:1),precision=percentage?.decimals??field.precision??(field.type==='money'?2:undefined);
   return number.toLocaleString('zh-CN',{minimumFractionDigits:precision??0,maximumFractionDigits:precision??20})+(percentage?'%':'');
  }
  return String(value);
 };
 const widths=fixed?[]:records.map(row=>rendered(row[field.key])).filter(value=>value!=='').map(measure).sort((a,b)=>a-b);
 const common=widths.length?widths[Math.ceil(widths.length*.8)-1]:0,needed=Math.max(measure(label),common);
 return needed>base?Math.ceil(needed/10)*10:base;
}

export function projectPlanInstance(plan,{source,cleaned=source,parsedInput,referenceFidelity=null,linkedFieldSchemas=new Set(),pcTemplates,mobileModes,requireShellReview=true,warn=message=>console.warn(message)}={}){
 const layoutSupport=assertSupportedLayout({source,plan,stage:'projection'});
 requireValue(typeof source==='string'&&typeof cleaned==='string','projection requires the actual source text');
 if(!referenceFidelity&&pcTemplates?.list==='StandardListTinperTemplate'&&pcTemplates?.detail==='DetailPageTinperTemplate')normalizeBipDetailListCarriers(plan,{source});
 if(plan.terminal==='pc'){validatePlanEditStatePolicies(plan,{source,ensure:requireValue});validatePlanReferenceScenarios(plan,{source,parsedInput,ensure:requireValue});}
 const usageIntent=validateUsageIntent(plan.usageIntent,{source,required:layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED'});
 if(usageIntent)requireValue(plan.terminal==='pc'&&plan.frame===usageIntent.frame,'USAGE_INTENT_INVALID: plan.frame must match the resolved PC usageIntent');
 if(plan.terminal==='mobile')assertMobileVoucherStatuses(plan,{source});
 normalizeEditSaveScopes(plan,source);
 const quote=(text,label)=>requireValue(typeof text==='string'&&text.trim()&&(source+'\n'+cleaned).includes(text),'missing source quote: '+label);
 const pc=plan.terminal==='pc',datasets={};if(!pc)requireValue(plan.theme==null&&['none','app',undefined].includes(plan.frame),'mobile uses native light/dark runtime and frame none/app');if(!pc)requireValue(plan.shellException==null,'shellException is only supported by PC production');const plannedFrame=pc?(plan.frame||(plan.layout?'none':'workbench')):null;if(pc)requireValue(['none','workbench'].includes(plannedFrame),'PC frame must be none or workbench');if(referenceFidelity)requireValue(plannedFrame==='workbench'&&plan.shellException==null,'reference-fidelity requires the PC workbench frame');let shellException=null;if(pc&&plan.layout){requireValue(plannedFrame==='none','composition requires PC frame=none');requireValue(plan.shellException==null,'composition derives its own shellException');shellException={kind:'composition',sourceQuote:plan.layout.sourceQuote};}else if(pc&&plannedFrame==='none'){requireValue(plan.shellException&&typeof plan.shellException==='object'&&!Array.isArray(plan.shellException),'frame=none requires an explicit shellException');allowed(plan.shellException,['kind','sourceQuote'],'shellException');requireValue(plan.shellException.kind==='standalone','frame=none without composition requires shellException.kind=standalone');requireValue(typeof plan.shellException.sourceQuote==='string'&&plan.shellException.sourceQuote.trim(),'standalone shellException requires sourceQuote');quote(plan.shellException.sourceQuote,'shellException');shellException={kind:'standalone',sourceQuote:plan.shellException.sourceQuote};}else if(pc)requireValue(plan.shellException==null,'shellException is only allowed with frame=none');for(const[name,e]of Object.entries(plan.entities))datasets[name]=pc?{records:e.records.map(row=>({id:row.id||'r-'+sha(String(row[e.identity])).slice(0,12),...row})),...((linkedFieldSchemas.has(name)||e.fields.some(f=>f.reference?.selfLabel||f.protectedDisplay)||e.editStatePolicy||e.businessKeyPolicy||e.detailTotal||plan.pages.some(page=>page.entity===name&&page.businessDialogs?.length))?{declaredFields:e.fields.map(field=>field.key),declaredFieldLabels:Object.fromEntries(e.fields.map(field=>[field.key,field.label]))}:{}),...(e.defaults?{recordDefaults:e.defaults}:{}),...(e.audit?{audit:e.audit}:{}),...(e.details?{defaultDetails:e.details}:{}),...(e.lifecycle?{lifecycle:e.lifecycle}:{}),...(e.editStatePolicy?{editStatePolicy:e.editStatePolicy}:{}),...(e.businessKeyPolicy?{businessKeyPolicy:e.businessKeyPolicy}:{}),...(e.receiptLink?{receiptLink:e.receiptLink}:{}),...(e.detailTotal?{detailTotal:e.detailTotal}:{})}:e.records;
 // 标准 PC 页面默认进入工作台壳；裸页只能由带原文依据的 standalone 例外或受控组合显式产生，避免 Agent 偶发把普通业务页写成无壳交付。
 const businessObjects=Object.fromEntries(Object.entries(plan.entities).filter(([,entity])=>Object.hasOwn(entity,'mdf')).map(([name,entity])=>[name,entity.mdf]));
 const instance={version:2,...(pc?{terminal:'pc',frame:plannedFrame,theme:plan.theme||'red',...(shellException?{shellException}:{})}:{shell:plan.frame==='app',datasetOptions:Object.fromEntries(Object.entries(plan.entities).map(([key,e])=>[key,{recordKey:e.identity}]))}),...(usageIntent?{usageIntent}:{}),name:plan.name,entry:plan.entry||plan.pages[0].key,productionContract:referenceFidelity?'reference-fidelity-contract.json':'production-contract.json',datasets,...(Object.keys(businessObjects).length?{businessObjects}:{}),pages:[]};
 const pcField=(f,detail=false)=>{requireValue(f.more==null,'more is a mobile field option');requireValue(PC_FIELD_TYPES[f.type],'unsupported PC field '+f.type);return{key:f.key,label:f.label,type:PC_FIELD_TYPES[f.type],...(detail&&f.readonly&&f.display==='link'&&f.linkTarget?.relation==='foreign-key'?{linkTarget:f.linkTarget}:{}),...Object.fromEntries(['required','requiredOnCreate','readonly','disabled','min',...DOCUMENT_FIELD_PROPS].filter(k=>f[k]!=null).map(k=>[k,f[k]])),...(f.requiredOnCreate?{requiredOnCreateQuote:f.sourceQuote}:{}),...(f.options?{options:projectDocumentOptions(f.options)}:{})};};
 const mobileBrowseUnit=f=>{
  if(!['money','number'].includes(f.type)||f.unitSource?.mode==='per-row')return {};
  const units=f.unit?[f.unit]:declaredCurrencyUnits(f,source);
  return units.length===1?{unit:units[0]}:{};
 };
 const mobileBrowseGroup=(field,page)=>{
  if(!field.group)return {};
  requireValue(typeof field.group==='string'&&field.group.trim(),'mobile browse field group must be nonempty text');
  if(page.kind==='mobile-detail-browse')requireValue(
   typeof page.sourceQuote==='string'&&source.includes(page.sourceQuote)&&page.sourceQuote.includes(field.group)&&page.sourceQuote.includes(field.label)&&/分组|字段组/u.test(page.sourceQuote),
   'mobile browse group requires the original page quotation naming its title and field: '+field.key);
  return {group:field.group};
 };
 const mobileField=(f,allowGroup=false)=>{
  requireValue(f.protectedDisplay===undefined,'Protected field display currently requires a PC source-bound DTO');
  requireValue(f.reference?.selfLabel===undefined,'Same-entity reference display currently supports PC document controls only');
  requireValue(f.referenceObject==null,'Explicit object-reference mapping currently supports PC document controls only');
  requireValue(MOBILE_FIELD_TYPES[f.type],'unsupported mobile field '+f.type);
  requireValue(f.control==null||['reference','temporal'].includes(f.control),'unsupported mobile document control');
  requireValue(f.min==null&&(!f.disabled||f.control==='reference'||f.control==='temporal')&&(!f.group||allowGroup)&&!f.requiredOnCreate,'mobile min/disabled/create-only required not supported for this field');
  if(f.control==='reference'||f.control==='temporal')validateDocumentFieldConfig(f,requireValue);
  const wheel=f.type==='select'&&!f.control;
  if(wheel){
   requireValue(f.multiple!==true,'mobile select '+f.key+': official single-column Picker does not support multiple selection');
   requireValue(!(f.options||[]).some(option=>option?.disabled===true),'mobile select '+f.key+': official Picker has no disabled candidate contract; clarify the field control');
   requireValue(!(f.options||[]).some(option=>Array.isArray(option?.children)&&option.children.length),'mobile select '+f.key+': official single-column Picker has no nested candidate contract; clarify the field control');
  }
  const type=f.control==='reference'?'picker':f.control==='temporal'?'datetime':MOBILE_FIELD_TYPES[f.type];
  return {key:f.key,label:f.label,type,...(wheel?{pickerMode:'wheel'}:{}),...Object.fromEntries(['required','readonly','default','more',...(f.control==='reference'||f.control==='temporal'?['disabled','control','reference','temporal','backfill','optionSource']:[])].filter(k=>f[k]!=null).map(k=>[k,structuredClone(f[k])])),...(f.type==='date'?{dateMode:'day'}:{}),...(f.reference?.multiple!=null?{multiple:f.reference.multiple}:{}),...(f.options?{options:projectDocumentOptions(f.options,{mobile:true})}:{})};
 };
 for(const p of plan.pages){allowed(p,['key','title','kind','entity','fieldKeys','query','actions','routes','config','fieldMap','searchFields','sourceQuote','sourceQuotes','titleSourceQuote','collections','tree','home','statusField','actionScopes','displayScopes','saveNavigation','returnNavigation','cancelNavigation','detailEditPolicy','editAppearance','businessDialogs','inlineAlerts','hierarchy','adaptive','dashboard','visibleFieldsLimit'],'page');requireValue(ident(p.key)&&typeof p.title==='string'&&Array.isArray(p.actions),'page key/title/actions required');quote(p.sourceQuote,p.key);
 requireValue(!p.config||!Object.hasOwn(p.config,'editAppearance'),'declare page.editAppearance rather than config.editAppearance: '+p.key);
 if(pc)requireValue(!['hierarchy','adaptive','dashboard','visibleFieldsLimit'].some(k=>Object.hasOwn(p,k)),'mobile presentation options require a mobile page');
 if(!pc){
  requireValue(p.hierarchy===undefined||p.kind==='mobile-list-card','hierarchy belongs to a mobile list');
  requireValue(p.adaptive===undefined||p.kind==='mobile-list-card','adaptive layout belongs to a mobile list');
  requireValue(p.dashboard===undefined||p.kind==='mobile-dashboard','dashboard configuration requires mobile-dashboard');
  requireValue(p.visibleFieldsLimit===undefined||['mobile-detail-browse','mobile-detail-flow-browse'].includes(p.kind),'visibleFieldsLimit belongs to a mobile browse detail');
 }
 if (!pc && p.kind === 'mobile-workbench') {
  requireValue(mobileModes.includes(p.kind) && p.key === instance.entry && !instance.shell, 'mobile-workbench must be the standalone plan entry');
  for (const key of Object.keys(p)) requireValue(['key','kind','title','actions','sourceQuote','home'].includes(key), 'mobile-workbench does not support page.' + key);
  instance.pages.push({key:p.key,reviewPage:p.title,mode:p.kind,title:p.title,home:structuredClone(p.home),fields:[],listFields:[],requiredActions:p.actions});
  continue;
 }
 const documentPage=pc&&['detail','edit','flow','switch'].includes(p.kind);
 if(p.config?.documentSupport!==undefined)requireValue(documentPage,'documentSupport requires a PC document page');
 const supportSource=Object.keys(plan.entities).length===1?source:[p.sourceQuote,...(p.sourceQuotes||[])].filter(Boolean).join('\n');
 const documentSupport=documentPage?planDocumentSupport(supportSource,{kind:p.kind,lifecycle:plan.entities[p.entity]?.lifecycle,configured:p.config?.documentSupport}):undefined;
 let editAppearance;
 if(Object.hasOwn(p,'editAppearance')){
  requireValue(pc&&['detail','edit','flow','switch'].includes(p.kind),'editAppearance belongs to a PC document page: '+p.key);
  editAppearance=validateDocumentEditAppearance(p.editAppearance,{source,where:p.key+'.editAppearance'});
 }
 if(Object.hasOwn(p,'sourceQuotes')){requireValue(pc,'sourceQuotes is PC-only');pageSourceQuotes({source,page:p});}if(Object.hasOwn(p,'titleSourceQuote')){requireValue(pc,'titleSourceQuote is PC-only');validateTitleSourceQuote({source,page:p});}if(p.detailEditPolicy!=null){requireValue(pc&&['detail','flow','switch'].includes(p.kind),'detailEditPolicy belongs to a PC detail page: '+p.key);allowed(p.detailEditPolicy,['mode','sourceQuote'],'detailEditPolicy');}if(p.actionScopes!=null){requireValue(Array.isArray(p.actionScopes),'page actionScopes must be an array');const scoped=new Set();for(const s of p.actionScopes){allowed(s,['action','surface','sourceQuote'],'action scope');requireValue(ident(s.action)&&typeof s.surface==='string','action scope needs action and surface');requireValue(p.actions.includes(s.action),'action scope for an undeclared action: '+p.key+'.'+s.action);requireValue(!scoped.has(s.action+'@'+s.surface),'duplicate action scope: '+p.key+'.'+s.action+'@'+s.surface);scoped.add(s.action+'@'+s.surface);quote(s.sourceQuote,p.key+'.'+s.action+'@'+s.surface);}}// 保存去向（saveNavigation）是行为声明，不是可达性声明：routes 说"能到哪"，saveNavigation 说
// "保存成功后去哪"。机器不解析"回到列表"四个字——需求句到目标的映射由审查 agent 以
// {target, sourceQuote} 结构化给出，sourceQuote 必须回指需求里的具体句子且不得复用页级引文；
// 封存时与模型 saveNavigation 做三方一致性核对（validatePcReview），浏览器门禁断言真实落点。
let cancelNavigation=null;
if(p.cancelNavigation!=null){
 requireValue(pc&&p.kind==='edit','cancelNavigation belongs to PC edit pages: '+p.key);allowed(p.cancelNavigation,['target','sourceQuote'],'cancelNavigation');requireValue(p.cancelNavigation.target==='list','cancelNavigation.target must be list');
 const q=p.cancelNavigation.sourceQuote,titles=plan.pages.filter(page=>page.kind==='edit').map(page=>page.title);
 requireValue(typeof q==='string'&&isDirectEditCancelQuote(q,p.title,titles,navigationListTitle(plan,p)),'cancelNavigation requires a direct cancel-to-list sentence');
 quote(q,p.key+'.cancelNavigation');requireValue(source.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'cancelNavigation quote must be a complete sentence');
 if(!isLegacyEditCancelQuote(q)){
  const fields=(plan.entities[p.entity]?.fields||[]).filter(field=>!p.fieldKeys||p.fieldKeys.includes(field.key)),check=inspectEditCancelSection(source,p.title,fields.map(field=>field.label),titles,navigationListTitle(plan,p));
  requireValue(check.state==='SCOPED'&&check.direct.includes(q.trim().replace(/[。！？!?]$/,'')),'CANCEL_SCOPE_NEEDS_REVIEW: cancelNavigation requires its original edit-page section: '+p.key);
  requireValue(p.sourceQuote.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'cancelNavigation quote must be a complete sentence in this edit page quote: '+p.key);
 }
 cancelNavigation={target:'list',sourceQuote:q};
}
let returnNavigation=null;
if(p.returnNavigation!=null){requireValue(pc&&p.kind==='edit','returnNavigation belongs to PC edit pages: '+p.key);allowed(p.returnNavigation,['target','sourceQuote'],'returnNavigation');requireValue(p.returnNavigation.target==='list','returnNavigation.target must be list: '+p.key);const q=p.returnNavigation.sourceQuote;requireValue(typeof q==='string'&&isDirectEditReturnQuote(q,p.title,plan.pages.filter(page=>page.kind==='edit').map(page=>page.title),navigationListTitle(plan,p)),'returnNavigation requires a direct, unambiguous return-to-list sentence: '+p.key);requireValue(p.sourceQuote.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'returnNavigation quote must be a complete sentence in this edit page quote: '+p.key);quote(q,p.key+'.returnNavigation');returnNavigation={target:'list',sourceQuote:q};}
let saveNavigation=null;
if(p.saveNavigation!=null){requireValue(pc,'saveNavigation is a PC-only declaration: '+p.key);requireValue(p.kind==='edit','saveNavigation belongs to edit pages: '+p.key);allowed(p.saveNavigation,['target','sourceQuote','confirmationId'],'saveNavigation');saveNavigation=p.saveNavigation.target;requireValue(['list','detail','stay'].includes(saveNavigation),'saveNavigation.target must be list, detail or stay: '+p.key);requireValue(typeof p.saveNavigation.sourceQuote==='string'&&p.saveNavigation.sourceQuote.trim(),'saveNavigation requires its own requirement sourceQuote: '+p.key);requireValue(p.saveNavigation.sourceQuote!==p.sourceQuote,'saveNavigation sourceQuote must name the specific requirement sentence, not reuse the page-level quote: '+p.key+'；用户未指定保存去向时不要填写 saveNavigation，保留兼容默认；明确指定时引用对应原句');quote(p.saveNavigation.sourceQuote,p.key+'.saveNavigation');const verdict=classifySaveNavigationQuote(p.saveNavigation.sourceQuote),confirmId=p.saveNavigation.confirmationId;if(confirmId!=null)requireValue(typeof confirmId==='string'&&/^[\w.-]+$/.test(confirmId),'saveNavigation.confirmationId must be a short identifier: '+p.key);if(verdict.state==='explicit'){requireValue(verdict.target===saveNavigation,'saveNavigation.target='+saveNavigation+' contradicts its sourceQuote“'+p.saveNavigation.sourceQuote+'”（该句写明'+verdict.target+'）：'+p.key+' — 声明的保存去向必须与需求原句一致');if(confirmId!=null){const c=(plan.userConfirmations||[]).find(x=>x.id===confirmId);requireValue(c&&c.page===p.key&&c.action==='save'&&confirmedTarget([c],{target:saveNavigation,page:p.key}),'saveNavigation.confirmationId 指认的确认没有绑定本页 save 动作或没有指向 '+saveNavigation+'：'+p.key+' -> '+confirmId);}}else{requireValue(confirmId!=null,'saveNavigation.sourceQuote 不能作为明确依据（'+verdict.state+'：'+verdict.reasons.join('；')+'）：'+p.key+' — 需在 plan.userConfirmations 中逐字记录用户对该页保存去向的确认，并用 saveNavigation.confirmationId 指向它');const c=(plan.userConfirmations||[]).find(x=>x.id===confirmId);requireValue(c,'saveNavigation.confirmationId 指向不存在的用户确认：'+p.key+' -> '+confirmId);requireValue(c.page===p.key,'确认记录必须绑定本页（confirmation.page='+JSON.stringify(c.page)+'，页面='+p.key+'）：'+confirmId);requireValue(c.action==='save','确认记录必须绑定 save 动作（confirmation.action='+JSON.stringify(c.action)+'）：'+confirmId);requireValue(confirmedTarget([c],{target:saveNavigation,page:p.key}),'确认记录的引语没有明确指向 '+saveNavigation+'：'+confirmId);}}if(p.displayScopes!=null){requireValue(Array.isArray(p.displayScopes),'page displayScopes must be an array');const shown=new Set();for(const s of p.displayScopes){allowed(s,['display','sourceQuote'],'display scope');requireValue(typeof s.display==='string'&&s.display.trim(),'display scope needs the surface name');requireValue(!shown.has(s.display),'duplicate display scope: '+p.key+'.'+s.display);shown.add(s.display);quote(s.sourceQuote,p.key+'.'+s.display);}}const e=plan.entities[p.entity];requireValue(e,'unknown entity');const fields=p.fieldKeys?p.fieldKeys.map(key=>{const f=e.fields.find(f=>f.key===key);requireValue(f,'unknown field '+key);return f;}):e.fields;let routes=p.routes;
  const businessDialogs=pc?compileBusinessDialogs(p.businessDialogs,{page:p,entity:e,source}):undefined;
  requireValue(pc||p.businessDialogs===undefined,'businessDialogs currently supports PC lists only');
  requireValue(pc||p.inlineAlerts===undefined,'inlineAlerts currently supports PC only');
  const inlineAlerts=pc?compileInlineAlerts(p.inlineAlerts,{source,scope:'page'}):undefined;
  if(!routes&&pc){routes={};for(const[role,kinds]of Object.entries({list:['list','tree-list'],detail:['detail','flow','switch'],edit:['edit']})){const choices=plan.pages.filter(other=>other.entity===p.entity&&kinds.includes(other.kind));requireValue(choices.length<=1,'ambiguous '+role+' route; provide explicit routes');if(choices.length)routes[role]=choices[0].key;}if(['list','tree-list'].includes(p.kind))delete routes.list;if(['detail','flow','switch'].includes(p.kind))delete routes.detail;if(p.kind==='edit')delete routes.edit;}
  if(pc&&p.kind==='tree-list'&&routes&&p.actions.some(action=>['create','edit','copy'].includes(action)&&!hasBusinessDialog(p,action))&&!Object.hasOwn(routes,'edit')){const choices=plan.pages.filter(other=>other.entity===p.entity&&other.kind==='edit');requireValue(choices.length===1,'tree-list '+p.key+' requires exactly one same-entity edit page for its declared create/edit/copy actions, or an explicit edit route');routes={...routes,edit:choices[0].key};}
  if(!saveNavigation&&p.kind==='edit'){const own=classifySaveNavigationQuote(p.sourceQuote);if(own.state==='explicit')warn('[prototype-builder] saveNavigation 未声明：'+p.key+' 的页面引语写着保存后去 '+own.target+'，产物将按运行时默认（routes.detail 优先，否则 stay）决定去向，这不等于用户选择');}if(saveNavigation==='list'){requireValue(routes?.list,'saveNavigation=list requires routes.list to name an existing list page: '+p.key);const navTarget=plan.pages.find(other=>other.key===routes.list);requireValue(navTarget&&['list','tree-list'].includes(navTarget.kind),'saveNavigation=list must target a list page: '+p.key);}
  if(cancelNavigation){const target=plan.pages.find(other=>other.key===routes?.list);requireValue(target&&target.entity===p.entity&&['list','tree-list'].includes(target.kind)&&p.actions.includes('cancel'),'cancelNavigation requires a same-entity list and cancel action');}
  if(returnNavigation){const target=plan.pages.find(other=>other.key===routes?.list);requireValue(target&&target.entity===p.entity&&['list','tree-list'].includes(target.kind),'returnNavigation=list requires a same-entity list route: '+p.key);requireValue(p.actions.includes('return'),'returnNavigation requires a return action: '+p.key);}
  if(saveNavigation==='detail')requireValue(routes?.detail,'saveNavigation=detail requires routes.detail to name an existing detail page: '+p.key);
  if (pc && p.kind === 'dashboard') {
   requireValue(!referenceFidelity && !plan.layout, 'dashboard requires standard PC production, without composition');
    assertDashboardShell({...plan,frame:plannedFrame},{source,review:plan.semanticReview,requireReview:requireShellReview});
    if(plannedFrame==='none')requireValue(usageIntent?.scenario==='code-generation'||plan.pages.every(page=>page.kind==='dashboard'),'standalone dashboard requires a dashboard-only plan or verified code-generation intent');
   for (const key of ['fieldKeys','query','tree','home','statusField','fieldMap','searchFields','collections','displayScopes']) {
    requireValue(p[key] == null, 'dashboard does not support page.' + key);
   }
   requireValue(!p.routes || Object.keys(p.routes).length === 0, 'dashboard routes are internal actions');
   allowed(p.config, ['dashboard'], 'dashboard config');
   const dashboard = p.config.dashboard;
   requireValue(dashboard && typeof dashboard.sources === 'object' && dashboard.sources !== null && !Array.isArray(dashboard.sources), 'dashboard sources required');
   for (const [name, types] of Object.entries(dashboard.sources)) {
    requireValue(Object.hasOwn(plan.entities, name), 'unknown dashboard entity ' + name);
    requireValue(types && typeof types === 'object' && !Array.isArray(types), 'dashboard source fields required: ' + name);
    for (const [key, type] of Object.entries(types)) {
     const field = plan.entities[name].fields.find(item => item.key === key);
     requireValue(field, 'unknown dashboard field ' + name + '.' + key);
     const declared = ['number', 'money'].includes(field.type) ? 'number' : field.type === 'date' ? 'date' : 'text';
     requireValue(type === declared, 'dashboard source field type mismatch: ' + name + '.' + key);
    }
   }
   instance.pages.push({key:p.key, reviewPage:p.title, template:pcTemplates.dashboard, title:p.title, dataset:p.entity,
    config:{dashboard:structuredClone(dashboard)}, routes:{}, requiredActions:p.actions});
   continue;
  }
  if(pc){requireValue(!p.fieldMap&&!p.searchFields&&!p.collections,'mobile-only configuration in PC plan');requireValue(!p.home||p.kind==='workbench','home belongs to workbench');requireValue(!p.query?.length||['list','tree-list'].includes(p.kind),'query belongs to list');requireValue(pcTemplates[p.kind],'unknown formal PC kind '+p.kind+'（不在产品公布的页型里：'+Object.keys(pcTemplates).join('／')+'）');const list=['list','tree-list'].includes(p.kind),home=p.kind==='workbench';const groups=[];const treeDefaults=!list&&!home&&p.config?.treeRecord&&!fields.some(field=>field.group)&&p.config.groups===undefined&&p.config.groupColumns===undefined?treeRecordDefaultGroups(fields,p.config.treeRecord):null;if(treeDefaults)for(const group of treeDefaults)groups.push({...group,fields:group.fields.map(f=>pcField(f,p.kind==='detail'&&p.actions.includes('browse')))});else if(!list&&!home)for(const f of fields){const title=f.group||'基本信息';let g=groups.find(g=>g.title===title);if(!g){g={key:'group'+groups.length,title,expanded:true,fields:[]};groups.push(g);}g.fields.push(pcField(f,p.kind==='detail'&&p.actions.includes('browse')));}const defaults={...e.defaults,...Object.fromEntries(e.fields.filter(f=>f.default!==undefined).map(f=>[f.key,f.default]))};const config={identity:e.identity,groups,queryFields:list?(p.query||[]):[],tabs:[],tables:list?{'main-table':{columns:fields.map(f=>({key:f.key,label:f.label,type:f.display||(f.type==='checkbox'?'checkbox':f.type==='money'?'money':f.type==='number'?'number':f.type==='date'?'date':'text'),width:defaultPcColumnWidth(f,e.records),...(f.reference?.selfLabel?{source:structuredClone(f.source)}:{}),...Object.fromEntries(['protectedDisplay','control','reference','referenceObject','referenceScenario','temporal','optionSource','precision','unit','unitSource','percentage'].filter(key=>f[key]!=null).map(key=>[key,structuredClone(f[key])])),...(f.options?{options:pcField(f).options}:{}),...(f.sum!=null?{sum:f.sum}:{}),...(f.statusColors?{statusColors:f.statusColors}:{}),...(f.linkTarget?{linkTarget:f.linkTarget}:{})})),rowActions:p.actions.filter(a=>['browse','edit','copy','delete'].includes(a)&&(a!=='browse'||routes?.detail)).map(a=>({key:a==='browse'?'detail':a,text:{browse:'查看',edit:'编辑',copy:'复制',delete:'删除'}[a]}))}}:{},...(!home?{recordDefaults:defaults}:{}),...(p.statusField?{statusField:p.statusField}:{}),...(p.tree?{tree:p.tree}:{}),...(home?{workbenchHome:p.home}:{}),...p.config,...(documentSupport?{documentSupport}:{}),...(editAppearance?{editAppearance}:{})};instance.pages.push({key:p.key,reviewPage:p.title,template:pcTemplates[p.kind],title:p.title,dataset:p.entity,config,routes:routes||{},requiredActions:p.actions,...(inlineAlerts?{inlineAlerts}:{}),...(businessDialogs?{businessDialogs}:{}),...(saveNavigation?{saveNavigation:saveNavigation}:{}),...(returnNavigation?{returnNavigation}: {}),...(cancelNavigation?{cancelNavigation}: {})});}
  else if(p.kind==='mobile-dashboard'){
   requireValue(mobileModes.includes(p.kind)&&p.dashboard,'mobile-dashboard requires the mobile dashboard catalog and a declared dashboard configuration');
   requireValue(!p.config&&!p.home&&!p.tree&&!p.routes,'mobile-dashboard uses chart detail targets, not document page controls');
   instance.pages.push({key:p.key,reviewPage:p.title,mode:p.kind,title:p.title,dataset:p.entity,
    fields:fields.map(f=>mobileField(f)),listFields:[],requiredActions:p.actions,dashboard:structuredClone(p.dashboard)});
  }
  else{requireValue(mobileModes.includes(p.kind),'unknown mobile mode：'+p.kind+' 不在移动产品自己发布的页型里（'+mobileModes.join('／')+'）');requireValue(!p.config&&!p.tree&&!p.home&&!p.query&&!p.statusField&&!p.actionScopes&&!p.saveNavigation&&!p.returnNavigation&&!p.cancelNavigation&&!p.displayScopes,'PC-only configuration in mobile plan');if(p.routes)allowed(p.routes,['list','detail'],'mobile routes');const list=p.kind==='mobile-list-card';const peers=plan.pages.filter(other=>other.entity===p.entity&&(list?['mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'].includes(other.kind):other.kind==='mobile-list-card'));requireValue(peers.length<=1||p.routes,'ambiguous mobile association');const target=p.routes?.[list?'detail':'list']||peers[0]?.key;instance.pages.push({key:p.key,reviewPage:p.title,mode:p.kind,title:p.title,dataset:p.entity,fields:list?[]:fields.map(f=>({...mobileField(f,['mobile-detail-browse','mobile-detail-flow-browse'].includes(p.kind)),...(['mobile-detail-browse','mobile-detail-flow-browse'].includes(p.kind)?{readonly:true,...mobileBrowseUnit(f),...mobileBrowseGroup(f,p)}:{})})),listFields:list?fields.map(f=>{const mapped=mobileField(f,true);return Object.fromEntries(['key','label','type','pickerMode','control','reference','temporal','readonly','disabled','optionSource','multiple','options','dateMode'].filter(key=>mapped[key]!=null).map(key=>[key,mapped[key]]));}):[],requiredActions:p.actions,...(target?{[list?'detailPage':'listPage']:target}:{}),...(list?{actions:p.actions.filter(a=>['edit','copy','delete'].includes(a))}:{}),...(p.fieldMap?{fieldMap:p.fieldMap}:{}),...(p.searchFields?{searchFields:p.searchFields}:{}),...(p.collections?{collections:p.collections}:{}),...Object.fromEntries(['hierarchy','adaptive','dashboard','visibleFieldsLimit'].filter(key=>Object.hasOwn(p,key)).map(key=>[key,structuredClone(p[key])]))});}
 }
  for(const page of instance.pages)for(const [key,table]of Object.entries(page.config?.tables||{}))if((table.columns||[]).some(column=>column.visibleWhen||column.formula?.op==='sum')){
   requireValue(pc&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity'&&key.startsWith('detail-')&&['DetailPageTinperTemplate','DetailPageTinperTemplateEdit'].includes(page.template),'Detail rules require standard PC document detail tables');
   validateDetailColumnRules({columns:table.columns,headerFields:(page.config.groups||[]).flatMap(group=>group.fields||[]),source,where:page.key+'.'+key});
  }
  if(pc)for(const page of instance.pages.filter(page=>page.config?.treeRecord?.fields?.id)){
   const entity=plan.entities[page.dataset],key=page.config.treeRecord.fields.id;
   requireValue(key===entity.identity&&page.config.identity===entity.identity,'treeRecord identity must match the actual entity identity: '+page.key);
   if(page.config.groups.some(group=>group.fields.some(field=>field.key===key)))continue;
   const original=entity.fields.find(field=>field.key===key);
   requireValue(original?.required===true&&original.type==='text','hidden treeRecord identity must be an actual required text entity field: '+page.key);
   requireValue(typeof original.sourceQuote==='string'&&original.sourceQuote.trim()&&source.includes(original.sourceQuote),'hidden treeRecord identity requires its own sourceQuote: '+page.key);
   const dataset=instance.datasets[page.dataset];
   dataset.identityField={...pcField(original),readonly:true};
   dataset.declaredFields=entity.fields.map(field=>field.key);
   dataset.declaredFieldLabels=Object.fromEntries(entity.fields.map(field=>[field.key,field.label]));
  }
  if(pc)for(const name of Object.keys(instance.datasets))validateTreeRecordIdentityDataset(instance,name);
  normalizeProjectedNumericRecords(plan,instance);
  return {pc,instance};
}

/**
 * Unsigned inspection for the currently supported standard PC drafts. Work on a copy,
 * share production normalization/projection and ask the actual runtime for its keys.
 * The returned instance is an in-memory inspection object, never a production contract.
 */
export async function projectUnsignedReviewPlan({plan,source,cleaned=source,requirementFile}={}){
 assertSupportedLayout({source,plan,stage:'review'});
 const cardLayout=isLeftTableCardComposition(plan);
 const unsupported=!plan||plan.version!==1||plan.terminal!=='pc'||plan.layout&&!cardLayout||plan.deliveryProfile==='reference-fidelity'||!Array.isArray(plan.pages)||!plan.pages.length||plan.pages.some(page=>!['list','tree-list','edit','detail','dashboard'].includes(page.kind));
 if(unsupported)return {status:'UNAVAILABLE',reason:'Review controls support standard PC drafts and the existing left-table/right-card recipe',approval:'NOT_ASSESSED'};
 const input=structuredClone(plan),warnings=[];
 for(const page of input.pages)if(page.detailEditPolicy?.mode==='readonly')requireValue(!page.actions.includes('edit'),'明确只读的详情不得声明编辑动作：'+page.key);
 const inputContext=await loadParsedRequirementInput({requirementFile,source,required:requiresParsedRequirementInput(plan,source)});
 requireValue(input.entities&&typeof input.entities==='object'&&!Array.isArray(input.entities),'projection entities required');
 const quote=(text,label)=>requireValue(typeof text==='string'&&text.trim()&&(source+'\n'+cleaned).includes(text),'missing source quote: '+label);
 const demoSnapshots=populateDocumentDemoRecords(input,{source});
 const linkedFieldSchemas=new Set();
 for(const[name,entity]of Object.entries(input.entities)){
  requireValue(Array.isArray(entity.fields)&&Array.isArray(entity.records),'projection fields and records required');
  compileLifecycle(name,entity,{requireValue,allowed,quote});
  for(const field of entity.fields)if(field.linkTarget?.relation==='foreign-key'){linkedFieldSchemas.add(name);linkedFieldSchemas.add(field.linkTarget.entity);}
  if(entity.receiptLink){linkedFieldSchemas.add(name);linkedFieldSchemas.add(entity.receiptLink.orderEntity);}
 }
 const product=await loadAdapter('pc'),adapter=product.adapter;
 const {instance}=projectPlanInstance(input,{source,cleaned,parsedInput:inputContext?.parsedInput,linkedFieldSchemas,pcTemplates:adapter.pageTemplates,mobileModes:adapter.pageModes,requireShellReview:false,warn:message=>warnings.push(message)});
 if(cardLayout){const {validateComposition}=await import(new URL('./composition.mjs',pathToFileURL(product.adapterFile)).href);validateComposition(input.layout,instance);}
 const business=await adapter.businessInstanceModule();
 const dashboardPages=instance.pages.filter(page=>page.template==='StandardDashboardTinperTemplate');
 const documentPages=instance.pages.filter(page=>page.template!=='StandardDashboardTinperTemplate');
 // The runtime continues to reject mixed final deliveries. Unsigned guidance
 // aggregates the real registries from each supported child projection.
 const groups=dashboardPages.length&&documentPages.length?[documentPages,dashboardPages]:[instance.pages];
 const models=[];
 for(const pages of groups){
  const child=groups.length===1?instance:{...structuredClone(instance),pages:structuredClone(pages),entry:pages.some(page=>page.key===instance.entry)?instance.entry:pages[0].key};
  // Unsigned guidance must inspect the same explicitly PARTIAL capability
  // scope as public --partial-preview production. This grants no approval and
  // cannot weaken a later FULL materialize/produce invocation.
  models.push(...(await business.prepareBusinessInstance(child,{pocPreview:input.requirementAttestation?.delivered==='PARTIAL',source,parsedInput:inputContext?.parsedInput})).models);
 }
 const prepared={models};
 const registry=[...business.controlKeys(instance,prepared.models)].sort();
 const surfaces=new Map(prepared.models.map(model=>[model.key,business.actionSurfaces(model)]));
 const actionScopeSurfaces=Object.fromEntries(registry.filter(id=>id.startsWith('action:')).map(id=>{
  const name=id.slice(7),dot=name.indexOf('.');
  return [id,surfaces.get(name.slice(0,dot))?.[name.slice(dot+1)]||[]];
 }));
 let sourceBindingSuggestions;
 if(inputContext){
  const {parsedInput}=verifiedRequirementInput(inputContext,source),documentScope=suggestDocumentScope({source,inputContext});
  const occurrences=sourceParts(source,[],{strictStructure:true,includeOccurrences:true}).requiredOccurrences,workflowObligations=[];
  for(const row of occurrences){
   const maps=parsedInput.sourceMap.filter(map=>map.evidenceId!==null&&map.source.kind==='text'&&map.start<=row.start&&map.end>=row.end);
   if(maps.length!==1)continue;
   const candidates=[];
   for(const kind of workflowObligationKinds){
    const binding={kind,documentSha256:maps[0].source.documentSha256,start:row.start,end:row.end,sourceQuote:row.sourceQuote};
    try{verifyWorkflowObligations({source,bindings:[binding],inputContext,occurrences,instance,stage:'prepare'});candidates.push(binding);}catch{}
   }
   if(candidates.length===1)workflowObligations.push(candidates[0]);
  }
  verifiedRequirementInput(inputContext,source);
  const {suggestJsonUserReplies}=await import('../lib/json-user-reply-ownership.mjs');
  const userReplies=suggestJsonUserReplies({source,inputContext,instance});
  if(documentScope||workflowObligations.length||userReplies.length)sourceBindingSuggestions={status:'UNSIGNED_SUGGESTIONS',approval:'NOT_ASSESSED',
   requirementSha256:sha(source),target:'requirementCoverage.sourceBindings',
   bindings:{...(documentScope?{documentScope}:{}),...(workflowObligations.length?{workflowObligations}:{}),...(userReplies.length?{userReplies}:{})},
   limits:'No plan mutation, pending-context removal, semantic approval or completed workflow/native claim. Reverify frozen sources when applying.'};
 }
 return {status:'AVAILABLE_UNREVIEWED',approval:'NOT_ASSESSED',projection:'shared-production-projection',instance,models:prepared.models,normalizedPlan:input,registry,actionScopeSurfaces,warnings,...(sourceBindingSuggestions?{sourceBindingSuggestions}:{}),demoSnapshots:demoSnapshots.map(({records,...audit})=>audit)};
}


/** Project only an exact, current Markdown detail-row locator onto its real
 * owned control. This adds no semantic finding, page scope or FULL decision. */
export function documentDetailFieldEvidence(source,page){
 const evidence=new Map();
 if(!['DetailPageTinperTemplate','DetailPageTinperTemplateEdit'].includes(page?.template))return evidence;
 const rows=documentMarkdownFieldTables(documentDefinitionSource(source)).tables.filter(table=>table.scope==='detail').flatMap(table=>table.rows);
 for(const tab of page.config?.tabs||[]){
  if(tab.relatedRecords)continue;
  const tableKey='detail-'+tab.key,columns=page.config?.tables?.[tableKey]?.columns||[];
  for(const field of columns){
   if(field.source?.kind!=='markdown-field-table'||columns.filter(item=>item.key===field.key).length!==1)continue;
   const matches=rows.filter(row=>field.label===row.label&&isDeepStrictEqual(field.source,row.source)
    &&source.slice(row.source.start,row.source.end)===row.sourceQuote);
   if(matches.length===1)evidence.set(tableKey+'.'+field.key,matches[0].sourceQuote);
  }
 }
 return evidence;
}
export function validateAttestedCoverage(rows){
 if(rows==null)return;
 requireValue(Array.isArray(rows),'requirementCoverage.attested must be an array');
 const seen=new Set();
 for(const item of rows){
  allowed(item,['sourceQuote','evidence'],'attested requirement item (use sourceQuote and evidence)');
  requireValue(!seen.has(item.evidence),'requirementCoverage.attested reuses one piece of evidence for several sentences; name a separate control per attested requirement');
  seen.add(item.evidence);
  requireValue(typeof item.sourceQuote==='string'&&item.sourceQuote.trim(),'an attested requirement item needs its sourceQuote');
  requireValue(typeof item.evidence==='string'&&/^(page|field|action|dialog|display|lifecycle|audit|create-source|shell|css):/.test(item.evidence),'requirementCoverage.attested.evidence must name a machine-checkable control (page:/field:/action:/display:/lifecycle:/audit:/create-source:/shell:/css:), not free text: '+item.sourceQuote);
 }
}

import {operationScopeQuestion,assertClarifiedOperationScope} from '../lib/operation-scope-question.mjs';

export async function materialize(planFile,outDir,options={}){
 const bytes=await fs.readFile(planFile,'utf8'),plan=JSON.parse(bytes),base=path.dirname(path.resolve(planFile));
 const requirementPath=await resolveRequirementPath(planFile,plan.requirement),source=await fs.readFile(requirementPath,'utf8'),cleaned=plan.cleanedRequirement?await fs.readFile(await resolveRequirementPath(planFile,plan.cleanedRequirement,'plan.cleanedRequirement'),'utf8'):source;
 const layoutSupport=assertSupportedLayout({source,plan,stage:'materialize'});
 const operationScope=plan.terminal==='pc'?operationScopeQuestion(source):null;
 if(operationScope)throw Object.assign(Error(operationScope.status+': '+operationScope.question),{code:operationScope.status});
 allowed(plan,['version','name','terminal','title','requirement','cleanedRequirement','semanticReview','entities','pages','entry','frame','shellException','theme','layout','memoryReview','revision','businessFlowDiagram','deliveryProfile','referenceFidelity','requirementCoverage','requiredRuleProbes','requiredRuleWithdrawals','shellScope','coverageWaiver','requirementAttestation','userConfirmations','sourceStructureParent','deliveryReviewParent','usageIntent','sourceVisualReview'],'plan');if(plan.shellScope!=null){allowed(plan.shellScope,['sourceQuote'],'shell scope');requireValue(typeof plan.shellScope.sourceQuote==='string'&&plan.shellScope.sourceQuote.trim(),'shellScope needs the requirement sentence that asks for this delivery shell');}
 if(plan.requirementAttestation!=null){allowed(plan.requirementAttestation,['delivered','reason'],'requirement attestation');requireValue(['FULL','PARTIAL'].includes(plan.requirementAttestation.delivered),'requirementAttestation.delivered must be FULL or PARTIAL');requireValue(plan.requirementAttestation.delivered==='FULL'||(typeof plan.requirementAttestation.reason==='string'&&plan.requirementAttestation.reason.trim()),'a PARTIAL attestation needs its reason');}
 // 用户追加确认（create-source 的 user-confirmed 依据）：必须指向真实确认文档，quote 逐字存在。
 // semanticReview.findings 是审查 agent 自撰结论，不构成独立用户确认，这里刻意不受理。
 if(plan.userConfirmations!=null){requireValue(Array.isArray(plan.userConfirmations),'userConfirmations must be an array');const cids=[];for(const c of plan.userConfirmations){allowed(c,['id','quote','file','page','action'],'userConfirmation');requireValue(typeof c.id==='string'&&/^[\w.-]+$/.test(c.id),'userConfirmation.id must be a short identifier');requireValue(!cids.includes(c.id),'duplicate userConfirmation id: '+c.id);cids.push(c.id);requireValue(typeof c.quote==='string'&&c.quote.trim(),'userConfirmation needs the verbatim user confirmation quote: '+c.id);const cPath=await resolveRequirementPath(planFile,c.file||plan.requirement,"plan.userConfirmations["+c.id+"].file");const cText=await fs.readFile(cPath,'utf8');requireValue(cText.includes(c.quote),'userConfirmation quote must appear verbatim in its confirmation document: '+c.id+' -> '+(c.file||plan.requirement));}}
 if(plan.requiredRuleWithdrawals!=null){requireValue(plan.terminal==='pc'&&Array.isArray(plan.requiredRuleWithdrawals),'requiredRuleWithdrawals is a PC-only array');const seen=new Set();for(const w of plan.requiredRuleWithdrawals){allowed(w,['page','field','sourceQuoteSha256','confirmationId'],'requiredRuleWithdrawal');requireValue(typeof w.page==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(w.page)&&typeof w.field==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(w.field)&&/^[a-f0-9]{64}$/.test(w.sourceQuoteSha256||''),'requiredRuleWithdrawal needs page, field and original sourceQuoteSha256');const c=(plan.userConfirmations||[]).find(x=>x.id===w.confirmationId);requireValue(c&&c.page===w.page&&c.action==='required-rule-withdraw','requiredRuleWithdrawal needs a matching page and required-rule-withdraw confirmation');const pg=(plan.pages||[]).find(x=>x.key===w.page),field=(plan.entities?.[pg?.entity]?.fields||[]).find(x=>x.key===w.field);requireValue(c.quote.includes(w.field)||(typeof field?.label==='string'&&field.label&&c.quote.includes(field.label)),'requiredRuleWithdrawal confirmation must name its target field');const key=w.page+'.'+w.field+':'+w.sourceQuoteSha256;requireValue(!seen.has(key),'duplicate requiredRuleWithdrawal');seen.add(key);}}
 if(plan.coverageWaiver!=null){allowed(plan.coverageWaiver,['reason','sourceQuote','priorDelivery'],'coverage waiver');requireValue(typeof plan.coverageWaiver.reason==='string'&&plan.coverageWaiver.reason.trim(),'coverageWaiver needs the reason this plan is treated as a legacy plan');requireValue(typeof plan.coverageWaiver.sourceQuote==='string'&&plan.coverageWaiver.sourceQuote.trim(),'coverageWaiver needs its own requirement sourceQuote');allowed(plan.coverageWaiver.priorDelivery||{},['file','manifestSha256'],'coverage waiver prior delivery');requireValue(typeof plan.coverageWaiver.priorDelivery?.file==='string'&&plan.coverageWaiver.priorDelivery.file.trim(),'coverageWaiver.priorDelivery.file must name an existing delivered package');requireValue(/^[a-f0-9]{64}$/.test(plan.coverageWaiver.priorDelivery?.manifestSha256||''),'coverageWaiver.priorDelivery.manifestSha256 must be the 64-hex digest of that package delivery-manifest.json');}
 if(plan.requirementCoverage){allowed(plan.requirementCoverage,['unimplemented','approximated','attested','contextDeclarations','structureBindings','sourceBindings'],'requirementCoverage');requireValue(Array.isArray(plan.requirementCoverage.unimplemented||[]),'requirementCoverage.unimplemented must be an array');if(plan.requirementCoverage.approximated!=null){requireValue(Array.isArray(plan.requirementCoverage.approximated),'requirementCoverage.approximated must be an array');for(const item of plan.requirementCoverage.approximated){allowed(item,['sourceQuote','display','reason'],'approximated requirement item');requireValue(typeof item.sourceQuote==='string'&&item.sourceQuote.trim(),'an approximated requirement item needs its sourceQuote');requireValue(typeof item.display==='string'&&item.display.trim(),'an approximated requirement item names the display surface that stands in for it: '+item.sourceQuote);requireValue(typeof item.reason==='string'&&item.reason.trim(),'an approximated requirement item needs a reason: '+item.sourceQuote);}}validateAttestedCoverage(plan.requirementCoverage.attested);
 for(const item of plan.requirementCoverage.unimplemented||[]){allowed(item,['sourceQuote','reason'],'unimplemented requirement item');requireValue(typeof item.sourceQuote==='string'&&item.sourceQuote.trim(),'an unimplemented requirement item needs its sourceQuote');requireValue(typeof item.reason==='string'&&item.reason.trim(),'an unimplemented requirement item needs a reason: '+item.sourceQuote);}}if(plan.businessFlowDiagram){allowed(plan.businessFlowDiagram,['choice','diagramId','xmlFile','metadataFile','baseRevision','sourceQuote'],'businessFlowDiagram');requireValue(['generate','skip'].includes(plan.businessFlowDiagram.choice),'businessFlowDiagram.choice must be generate or skip');if(plan.businessFlowDiagram.choice==='generate')requireValue(typeof plan.businessFlowDiagram.xmlFile==='string'&&plan.businessFlowDiagram.xmlFile.trim(),'businessFlowDiagram.xmlFile required for generate');else if(plan.businessFlowDiagram.xmlFile!=null)requireValue(typeof plan.businessFlowDiagram.xmlFile==='string','businessFlowDiagram.xmlFile must be a string');}for(const f of plan.semanticReview?.findings||[]){if(f.deliveredBy!=null){requireValue(Array.isArray(f.deliveredBy)&&f.deliveredBy.length,'semanticReview.findings[].deliveredBy must name at least one control key: '+f.id);requireValue(f.deliveredBy.every(isFindingControlKey),'deliveredBy entries must be control keys (page:/field:/action:/display:/lifecycle:/audit:/create-source:/shell/): '+f.id);}}
 requireValue(plan.version===1&&['pc','mobile'].includes(plan.terminal),'version/terminal invalid');const referenceFidelity=readReferenceFidelityRequest(plan);if(referenceFidelity)requireValue(plan.terminal==='pc','reference-fidelity 当前只支持 PC');requireValue(/^[a-z0-9][a-z0-9-]*$/.test(plan.name),'name must be a lowercase package name');if(plan.memoryReview){allowed(plan.memoryReview,['rules','issues'],'memoryReview');requireValue(Array.isArray(plan.memoryReview.rules||[]),'memory rules must be an array');const ids=(plan.memoryReview.rules||[]).map(rule=>{allowed(rule,['id','decision','reason'],'memory decision');requireValue(typeof rule.id==='string'&&['apply','not-applicable','acknowledge-stale'].includes(rule.decision)&&rule.reason?.trim(),'incomplete memory decision');return rule.id;});
 if(plan.memoryReview.issues!==undefined){requireValue(Array.isArray(plan.memoryReview.issues),'memory issues must be an array');for(const item of plan.memoryReview.issues){allowed(item,['id','decision','reason'],'issue disposition');requireValue(typeof item.id==='string'&&['resolved','not-applicable','accept-risk'].includes(item.decision)&&item.reason?.trim(),'incomplete issue disposition');}ids.push(...plan.memoryReview.issues.map(item=>item.id));}
 requireValue(new Set(ids).size===ids.length,'duplicate memory decisions');}
// A defect that is still open in project memory has to be faced before the next delivery is
// materialised; unrelated modes are not this plan's problem.
if(options.memoryRoot){
 const store=await fs.readFile(path.resolve(options.memoryRoot,'memory/store.json'),'utf8').then(JSON.parse).catch(()=>null);
 const planned=(plan.pages||[]).map(page=>page.kind).filter(Boolean);
 const open=store?store.runs.filter(run=>planned.some(mode=>(run.modes||[]).includes(mode))).flatMap(run=>(run.issues||[]).filter(issue=>issue.status==='open').map(issue=>issue.id)):[];
 const decided=new Set((plan.memoryReview?.issues||[]).map(item=>item.id));
 const pending=[...new Set(open.filter(key=>!decided.has(key)))];
 requireValue(!pending.length,'项目记忆中仍有未处置的历史缺陷（与本计划的页面形态相关）：'+pending.join('、')+'。请在 plan.memoryReview.issues 中给出处置结论（resolved / not-applicable / accept-risk + reason）后重试。');
}
const inputContext=await loadParsedRequirementInput({requirementFile:requirementPath,source,required:requiresParsedRequirementInput(plan,source)||Boolean(plan.requirementCoverage?.sourceBindings)});
// Reject bundle-level page attribution before writing any materialized instance.
if(plan.terminal==='pc'&&Array.isArray(plan.pages))for(const page of plan.pages)pageSourceQuotes({source,page,inputContext});
if(plan.requirementCoverage?.sourceBindings){requireValue(plan.terminal==='pc'&&!referenceFidelity&&!plan.deliveryReviewParent,'sourceBindings require original-input PC production without an artifact-scoped parent');allowed(plan.requirementCoverage.sourceBindings,['documentScope','workflowObligations','userReplies','referenceArtifacts','questionnaires','referenceAnswers','provenancePolicies','hostFrame'],'sourceBindings');}
validateUsageIntent(plan.usageIntent,{source,required:layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED'});
if(plan.requirementCoverage?.contextDeclarations!=null){requireValue(plan.terminal==='pc','contextDeclarations are PC-only');sourceParts(source,plan.requirementCoverage.contextDeclarations);if(plan.requirementCoverage.contextDeclarations.length)requireValue(plan.requirementAttestation?.delivered==='PARTIAL','contextDeclarations are pending human review and require PARTIAL');}

 requireValue(plan.semanticReview?.status==='complete'&&plan.semanticReview?.method==='agent'&&plan.semanticReview.reviewer?.trim()&&!plan.semanticReview.unresolved?.length,'Agent semantic review must be complete');requireValue(Array.isArray(plan.pages)&&plan.pages.length,'pages required');requireValue(plan.entities&&typeof plan.entities==='object','entities required');const quote=(text,label)=>requireValue(typeof text==='string'&&text.trim()&&(source+'\n'+cleaned).includes(text),'missing source quote: '+label);
 const publishedAdapter=(await loadAdapter(plan.terminal)).adapter;
 if(!referenceFidelity&&publishedAdapter.pageTemplates?.list==='StandardListTinperTemplate'&&publishedAdapter.pageTemplates?.detail==='DetailPageTinperTemplate')normalizeBipDetailListCarriers(plan,{source});
 if(plan.terminal==='pc')assertClarifiedOperationScope({plan,source});
 const deliveryContext=await resolveDeliveryReviewContext({source,cleaned,plan,baseDir:base,ownerFile:planFile});
 const documentDemoSnapshots=populateDocumentDemoRecords(plan,{source});
 assertBusinessDeclarations(plan,source,{pocPreview:options.previewSentenceAudit===true});
 if(plan.terminal==='pc')validatePlanEditStatePolicies(plan,{source,ensure:requireValue});
 for(const [name,entity]of Object.entries(plan.entities)){requireValue(ident(name),'invalid entity '+name);allowed(entity,['identity','fields','records','defaults','audit','details','lifecycle','editStatePolicy','businessKeyPolicy','receiptLink','detailTotal','mdf'],'entity');compileLifecycle(name,entity,{requireValue,allowed,quote});if(entity.editStatePolicy){const p=entity.editStatePolicy;requireValue(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity'&&plan.pages.filter(page=>page.entity===name).every(page=>['list','detail','edit'].includes(page.kind)),'editStatePolicy supports standard PC production only');allowed(p,['field','allowedValues','sourceQuote'],'editStatePolicy');requireValue(ident(p.field)&&Array.isArray(entity.fields)&&entity.fields.some(f=>f.key===p.field),'editStatePolicy field must be declared');requireValue(Array.isArray(p.allowedValues)&&p.allowedValues.length>0&&p.allowedValues.every(v=>typeof v==='string'&&v.trim())&&new Set(p.allowedValues).size===p.allowedValues.length,'editStatePolicy allowedValues must be nonempty unique strings');requireValue(typeof p.sourceQuote==='string'&&p.sourceQuote.trim()&&source.includes(p.sourceQuote),'editStatePolicy sourceQuote must be original requirement');}requireValue(ident(entity.identity)&&Array.isArray(entity.fields)&&Array.isArray(entity.records),'entity identity/fields/records required');if(entity.businessKeyPolicy){const r=entity.businessKeyPolicy;allowed(r,['field','unique','readonlyOnEdit','sourceQuote'],'businessKeyPolicy');requireValue(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity','businessKeyPolicy requires standard PC');requireValue(ident(r.field)&&entity.fields.some(f=>f.key===r.field&&f.type==='text'),'businessKeyPolicy needs a declared text field');requireValue(r.unique===true&&r.readonlyOnEdit===true,'businessKeyPolicy requires both unique and readonlyOnEdit');requireValue(hasBusinessKeyEvidence(source,r.sourceQuote,{fieldLabel:entity.fields.find(f=>f.key===r.field).label,entityLabel:businessEntityLabels(plan)[name],otherFieldLabels:Object.values(plan.entities).flatMap(item=>(item.fields||[]).map(field=>field.label))}),'businessKeyPolicy requires explicit original uniqueness and edit-readonly evidence');const values=entity.records.map(row=>row[r.field]);requireValue(values.every(v=>typeof v==='string'&&v.trim())&&new Set(values.map(v=>v.trim())).size===values.length,'businessKeyPolicy initial values must be unique');}for(const f of entity.fields){allowed(f,['key','label','type','required','requiredOnCreate','readonly','disabled','min','options','default','group','more','sourceQuote','sum','display','statusColors','linkTarget',...DOCUMENT_FIELD_PROPS],'field');if(plan.terminal==='pc'||f.control==='reference'||f.control==='temporal')validateDocumentFieldConfig(f,requireValue);
        const treeParents=plan.terminal==='pc'?plan.pages.filter(page=>page.entity===name&&page.config?.treeRecord?.fields?.parent===f.key):[];
        requireValue(treeParents.length<=1,'tree-record parent field has multiple owners: '+f.key);
        const valueField=treeParents.length?{...f,options:publishedAdapter.treeRecordReferenceOptions(entity.records,treeParents[0].config.treeRecord)}:f;
        for(const record of entity.records)if(Object.hasOwn(record,f.key))validateDocumentControlValue(valueField,record[f.key],requireValue);
        if(f.requiredOnCreate!=null){requireValue(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity'&&f.requiredOnCreate===true&&!f.required&&!f.readonly&&!f.disabled,'requiredOnCreate supports writable standard PC only');requireValue(validCreateOnlySource(source,f),'requiredOnCreate requires direct original field-specific source');}
        requireValue(f.display==null||['status','link'].includes(f.display),f.display==='attachment'||f.display==='image'?`field ${f.key} declares display "${f.display}", which the PC list has no renderer for this release`:f.display+' is not a supported column display; use status or link');
        if(f.linkTarget!=null){
          const target=f.linkTarget;allowed(target,['entity','page','relation','sourceKey','targetKey','sourceQuote','sourceKeySourceQuote','targetKeySourceQuote','targetLabelKey','targetLabelSourceQuote','fixedDefaultSourceQuote'],'field linkTarget');
          requireValue(plan.terminal==='pc'&&f.display==='link','linkTarget belongs to a PC link field: '+f.key);
          requireValue(ident(target.entity)&&ident(target.page)&&['same-record','foreign-key'].includes(target.relation),'linkTarget needs explicit entity, page and a supported relation: '+f.key);
          requireValue(typeof target.sourceQuote==='string'&&target.sourceQuote.trim()&&source.includes(target.sourceQuote),'linkTarget sourceQuote missing from original requirement: '+f.key);
          if(target.relation==='same-record')requireValue(target.entity===name&&target.sourceKey==null&&target.targetKey==null&&target.sourceKeySourceQuote==null&&target.targetKeySourceQuote==null&&target.targetLabelKey==null&&target.targetLabelSourceQuote==null&&target.fixedDefaultSourceQuote==null,'same-record link must target its own entity and has no targetKey: '+f.key);
          else {
            requireValue(!plan.layout,'跨实体链接暂不支持组合布局: '+f.key);
            requireValue(ident(target.sourceKey)&&entity.fields.some(item=>item.key===target.sourceKey),'foreign-key sourceKey must name a declared source field: '+f.key);
            requireValue(typeof target.sourceKeySourceQuote==='string'&&target.sourceKeySourceQuote.trim()&&source.includes(target.sourceKeySourceQuote),'foreign-key sourceKeySourceQuote missing from original requirement: '+f.key);
            const destination=plan.entities[target.entity],page=plan.pages.find(item=>item.key===target.page);if(target.targetLabelKey!=null||target.targetLabelSourceQuote!=null){requireValue(ident(target.targetLabelKey)&&destination?.fields?.some(item=>item.key===target.targetLabelKey&&['text','textarea',undefined].includes(item.type)),'foreign-key targetLabelKey must name a text field in target entity: '+f.key);requireValue(typeof target.targetLabelSourceQuote==='string'&&target.targetLabelSourceQuote.trim()&&source.includes(target.targetLabelSourceQuote),'foreign-key targetLabelSourceQuote missing from original requirement: '+f.key);}
            requireValue(target.entity!==name&&destination&&Array.isArray(destination.records)&&Array.isArray(destination.fields)&&ident(target.targetKey)&&target.targetKey===destination.identity&&destination.fields.some(item=>item.key===target.targetKey),'foreign-key requires a different declared entity and its unique identity as targetKey: '+f.key);
            requireValue(page&&page.entity===target.entity&&['detail','flow','switch'].includes(page.kind),'foreign-key target must be a detail page of the target entity: '+f.key);
            if(options.previewSentenceAudit!==true||target.targetKeySourceQuote!=null)requireValue(typeof target.targetKeySourceQuote==='string'&&target.targetKeySourceQuote.trim()&&source.includes(target.targetKeySourceQuote),'foreign-key targetKeySourceQuote missing from original requirement: '+f.key);
            if(options.previewSentenceAudit!==true)requireValue(hasExplicitUniqueEvidence(source,target.targetKeySourceQuote,destination.fields.find(item=>item.key===target.targetKey).label),'foreign-key needs a direct explicit global unique-key sentence from the original requirement; clarify if absent: '+f.key);
            for(const row of entity.records){const value=row[target.sourceKey];if(value==null||value==='')continue;requireValue(typeof value==='string'&&value.trim(),'foreign-key source must be a nonempty string: '+f.key);requireValue(destination.records.filter(item=>item[target.targetKey]===value).length===1,'foreign-key reference missing or not unique: '+name+'.'+f.key+' = '+value);}
          }
        }
        requireValue(f.sum==null||typeof f.sum==='boolean','field sum must be a boolean');requireValue(ident(f.key)&&typeof f.label==='string','field key/label required');quote(f.sourceQuote,f.key);}requireValue(new Set(entity.fields.map(f=>f.key)).size===entity.fields.length,'duplicate entity fields');validateDocumentBackfillScope(entity.fields,requireValue);requireValue(entity.records.every(row=>typeof row[entity.identity]==='string'&&row[entity.identity].trim())&&new Set(entity.records.map(row=>row[entity.identity])).size===entity.records.length,'record identities must be unique nonempty strings');if(plan.terminal==='mobile')requireValue(!entity.defaults&&!entity.audit&&!entity.details,'mobile defaults belong to fields; audit/details need explicit supported collections');}
 // 发布页型只有一个来源：所选终端的产品自己公布的表。这里以前把两类移动页型又抄了一遍，
 // 于是"移动只有两类页型"这件事由共享规划器说了算，而不是由 Pack 的代码说了算。
 const pcTemplates=publishedAdapter.pageTemplates;
 const mobileModes=publishedAdapter.pageModes;
 requireValue(plan.terminal==='pc'?Array.isArray(Object.keys(pcTemplates??{}))&&Object.keys(pcTemplates).length:Array.isArray(mobileModes)&&mobileModes.length,
  `${plan.terminal} 的产品适配器没有公布自己的页型表（pc 需要 pageTemplates，mobile 需要 pageModes）：规划器不替产品编一份`);
 for(const [name,entity] of Object.entries(plan.entities))if(entity.detailTotal){requireValue(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity','detailTotal supports standard local PC prototypes only');quote(entity.detailTotal.sourceQuote,name+'.detailTotal');}
 for(const page of plan.pages)for(const tab of page.config?.tabs||[])if(tab.relatedRecords)quote(tab.relatedRecords.sourceQuote,page.key+'.'+tab.key+'.relatedRecords');
 for(const [name,entity] of Object.entries(plan.entities))if(entity.receiptLink){requireValue(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity','receiptLink supports standard local PC prototypes only');quote(entity.receiptLink.sourceQuote,name+'.receiptLink');}
 const linkedFieldSchemas=new Set();for(const [name,entity] of Object.entries(plan.entities))for(const field of entity.fields)if(field.linkTarget?.relation==='foreign-key'){linkedFieldSchemas.add(name);linkedFieldSchemas.add(field.linkTarget.entity);}
 // 只接受精确编辑页章节，或能唯一归属编辑页的完整主语句；歧义上下文不推断目标。
 const returnScopeAudit={status:'NOT_VERIFIABLE',declaredPages:[],unresolvedPages:[],note:'仅核对精确章节或唯一编辑页主语的少量完整句式；条件、历史、歧义及其他自然语言语义需人工核对'};
 if(plan.terminal==='pc'){
  for(const page of plan.pages.filter(p=>p.kind==='edit')){
   const declared=plan.entities[page.entity]?.fields||[],visibleFields=page.fieldKeys?declared.filter(field=>page.fieldKeys.includes(field.key)):declared;
   const check=inspectEditReturnSection(source,page.title,visibleFields.map(field=>field.label),plan.pages.filter(p=>p.kind==='edit').map(p=>p.title),navigationListTitle(plan,page)),q=page.returnNavigation?.sourceQuote?.trim().replace(/[。！？!?]$/,'');
   if(page.returnNavigation&&(check.state!=='SCOPED'||!check.direct.includes(q)))throw Error('EDIT_RETURN_SCOPE_NEEDS_REVIEW: 编辑页原始章节或返回上下文无法可靠绑定：'+page.key);
   if(check.state==='SCOPED'&&check.direct.length&&!page.returnNavigation)throw Error('EDIT_RETURN_LIST_DECLARATION_MISSING: 编辑页明确返回列表但计划没有 returnNavigation，需核对原文并补充：'+page.key);
   if(!page.returnNavigation&&check.possible&&(check.state!=='SCOPED'||!check.direct.length))returnScopeAudit.unresolvedPages.push(page.key);
  }
  returnScopeAudit.declaredPages=plan.pages.filter(p=>p.returnNavigation?.target==='list').map(p=>p.key);
 }
 for(const [name,entity] of Object.entries(plan.entities))if(entity.receiptLink){linkedFieldSchemas.add(name);linkedFieldSchemas.add(entity.receiptLink.orderEntity);}
 const {pc,instance}=projectPlanInstance(plan,{source,cleaned,parsedInput:inputContext?.parsedInput,referenceFidelity,linkedFieldSchemas,pcTemplates,mobileModes});
 if (!pc && instance.pages.some(page=>page.mode==='mobile-workbench')) await publishedAdapter.validatePageRelations(instance.pages);
 const requiredReview=pc?inspectRequiredRules(source,instance,plan.requiredRuleProbes||[]):null;
 requireValue(new Set(instance.pages.map(p=>p.key)).size===instance.pages.length,'duplicate page keys');if(referenceFidelity){requireValue(!plan.layout,'reference-fidelity 不支持组合布局；请使用 production 工作台模式');requireValue(instance.pages.length===1&&plan.pages.length===1,'reference-fidelity 当前一次只实例化一个业务页面；多页请使用 production 工作台模式');requireValue(plan.pages[0].kind===referenceFidelity.kind&&instance.pages[0].template===referenceFidelity.template,`reference-fidelity 基线 ${referenceFidelity.baselineDemo} 只允许 ${referenceFidelity.kind}/${referenceFidelity.template}`);}const adapter=publishedAdapter;
 const pcBusiness=pc?await adapter.businessInstanceModule():null;
 const preparedBusiness=pcBusiness&&!referenceFidelity?await pcBusiness.prepareBusinessInstance(instance,{pocPreview:options.previewSentenceAudit===true,source,parsedInput:inputContext?.parsedInput}):null;
 const sourceVisualReview=inputContext?.manifest?.visuals?.images?.length||plan.sourceVisualReview!=null?assertSourceVisualReview({
  visuals:inputContext?.manifest?.visuals,review:plan.sourceVisualReview,source,plan,planFile,inputContext,parsedInput:inputContext?.parsedInput,
  controlKeys:pcBusiness?[...pcBusiness.controlKeys(instance,preparedBusiness?.models||[])]:instance.pages.flatMap(page=>['page:'+page.key,...(page.requiredActions||[]).map(action=>'action:'+page.key+'.'+action),...(page.fields||[]).map(field=>'field:'+page.key+'.'+field.key)])}):null;
// 需求归属审计的武装来源是"这次生成确实经过 recommend"，由工具落盘、不由 Agent 自觉；
 // 没有推荐记录的 PC 正式计划只能拿盘上可核验的既往交付换 WAIVED，否则拒绝——
 // 这样"跳过 recommend"不会被当成旧计划兼容通道。
 const auditResolution=await resolveCoverageAudit({plan,planFile,source,memoryRoot:options.memoryRoot});
 const {mode:coverageAudit}=auditResolution;
 if(deliveryContext)requireValue(coverageAudit==='STRICT'&&options.previewSentenceAudit!==true,'delivery review scopes require current STRICT production');
 if(plan.requirementCoverage?.contextDeclarations?.length)requireValue(coverageAudit==='STRICT','contextDeclarations require STRICT, remain unverified, and cannot use a waiver');
 if(plan.requirementCoverage?.sourceBindings)requireValue(coverageAudit==='STRICT','sourceBindings require current STRICT source replay and cannot use a legacy waiver');
 const detailEditReviews=[];
 const provenLegacy=coverageAudit==='WAIVED'&&auditResolution.waiver?.priorInstanceSha256===sha(JSON.stringify(instance,null,2)+'\n');
 if(pc&&!provenLegacy) {
  for(const page of plan.pages.filter(item=>['detail','flow','switch'].includes(item.kind))){
   const policy=page.detailEditPolicy;requireValue(policy,'新业务详情必须逐页声明 detailEditPolicy（默认 editable，明确只读才用 readonly）：'+page.key);
   allowed(policy,['mode','sourceQuote'],'detailEditPolicy');requireValue(['editable','readonly'].includes(policy.mode),'detailEditPolicy.mode must be editable or readonly: '+page.key);
   requireValue(typeof policy.sourceQuote==='string'&&policy.sourceQuote.trim()&&source.includes(policy.sourceQuote),'detailEditPolicy sourceQuote must be from original requirement: '+page.key);
   const actual=instance.pages.find(item=>item.key===page.key);
   if(policy.mode==='editable'){
    const editor=instance.pages.find(item=>item.key===actual.routes?.edit);
    requireValue(actual.requiredActions.includes('edit')&&editor&&editor.dataset===actual.dataset&&editor.template===pcTemplates.edit,'详情默认可编辑须声明真实 edit 动作及同实体编辑路由：'+page.key);
    requireValue(editor.requiredActions.includes('save')&&editor.requiredActions.includes('cancel'),'详情编辑页须提供保存和取消：'+editor.key);
    const writableMain=editor.config.groups.some(group=>group.fields.some(field=>!field.readonly&&!field.disabled));
    const writableDetail=editor.config.tabs.some(tab=>(editor.config.tables['detail-'+tab.key]?.columns||[]).some(column=>column.editable!==false));
    requireValue(writableMain||writableDetail,'详情编辑页须有至少一个可编辑字段：'+editor.key);
   }else{
    requireValue(!actual.requiredActions.includes('edit'),'明确只读的详情不得声明编辑动作：'+page.key);
    requireValue(directReadonlyDetail(source,policy.sourceQuote,page.title,plan.pages.filter(item=>['detail','flow','switch'].includes(item.kind)).map(item=>item.title)),'详情只读例外须是原文中明确指向该详情的直接肯定完整句；复杂或历史语境请核对：'+page.key);
   }
   detailEditReviews.push({page:page.key,mode:policy.mode,sourceQuote:policy.sourceQuote,basis:policy.mode==='editable'?'template-default':'user-readonly'});
  }
 }
 // create-source 来源治理（计划侧提前拦截，与封存门禁 validatePcReview 同判据、双保险）：
 // 每个具体新增来源必须有可追溯的需求依据或用户追加确认；"支持新增"只推出 manual 普通新增，
 // 参照模板/参照合同等来源不能擅自注入。依据文本只认原始 requirement.md——cleanedRequirement
 // 是 agent 可改写的整理稿，不构成独立来源证据（v2 绕过反例：往整理稿注入来源标签即可伪造依据）。
 // 确认只认 plan.userConfirmations 里逐字出自确认文档的用户原话——semanticReview.findings 是
 // agent 自撰结论，不构成独立用户确认（v1 绕过反例）。确认文档本身也可能由 agent 伪造：本门禁
 // 只核可追溯性（逐字出现、落名），不作真实性认证，quote/SHA-256 不等于用户真实签名。
 // 审计档（STRICT/WAIVED）逐项硬拒（含待澄清——待澄清来源即未经具名依据的来源，不得进审计合同）；
 // 未审计旧计划（UNAUDITED_LEGACY）只提示不阻断；待澄清在未审计档放行但登记披露，
 // attestation 不得声明 FULL。
 const createSourcePending=[],createSourceWarnings=[];
 if(pc&&pcBusiness){
  const enforce=['STRICT','WAIVED','NOT_REQUIRED'].includes(coverageAudit)||speaksAuditContract(plan);
  const audited=coverageAudit==='STRICT'||coverageAudit==='WAIVED';
  const confirmations=(plan.userConfirmations||[]).map(({id,quote})=>({id,quote}));
  const lines=[];
  for(const p of plan.pages){
   const items=p.config?.toolbar?.createItems;if(!items)continue;
   const grounding=pcBusiness.createSourceGrounding(items,source,confirmations);
   if(enforce)for(const problem of grounding.problems)requireValue(false,'create-source grounding: '+p.key+': '+problem);
   for(const problem of enforce?[]:grounding.problems)lines.push(p.key+': '+problem);
   for(const label of grounding.pending){
    if(audited)requireValue(false,'create-source grounding: '+p.key+': 「'+label+'」待人工审查（clarification-pending），审计档（'+coverageAudit+'）不接受未经具名依据的来源——补需求点名或用户追加确认后重出计划，或以未审计档出具');
    createSourcePending.push(p.key+'：'+label);lines.push(p.key+': 「'+label+'」待人工审查（clarification-pending），未经具名依据不得视为已兑现');
   }
   // 冲突记录（可追溯放行的警告）：非阻断，但必须留痕供人工复核
   for(const w of grounding.warnings){const message=p.key+': '+w;lines.push(message);createSourceWarnings.push(message);}
  }
  if(createSourcePending.length)requireValue(plan.requirementAttestation?.delivered!=='FULL','存在待人工审查的 create-source（'+createSourcePending.join('；')+'），requirementAttestation 不能声明 FULL——要么补需求点名/用户追加确认，要么把 attestation 降为 PARTIAL 并说明');
  if(lines.length)console.warn('[prototype-builder] create-source（'+coverageAudit+'）：'+lines.join('；'));
 }
 const reviewConfirmations=[],confirmationMaterials=[];for(const c of plan.userConfirmations||[]){const cPath=await resolveRequirementPath(planFile,c.file||plan.requirement,'plan.userConfirmations['+c.id+']');const cText=await fs.readFile(cPath,'utf8'),file='confirmation-materials/'+c.id+'.txt';reviewConfirmations.push({id:c.id,quote:c.quote,file,sha256:sha(cText),...(c.page?{page:c.page}:{}),...(c.action?{action:c.action}:{})});confirmationMaterials.push({file,text:cText});}
 const review={version:2,...(options.previewSentenceAudit===true?{previewSentenceAudit:true}:{}),terminal:plan.terminal,...(pc?{requiredRuleProbes:plan.requiredRuleProbes||[]}:{}),requirement:{file:'requirement.md'},cleanedRequirement:{file:'cleaned.md'},semanticReview:plan.semanticReview,...(instance.usageIntent?{usageIntent:structuredClone(instance.usageIntent)}:{}),...(options.previewSentenceAudit===true?{coverageAudit:'POC_PREVIEW'}:(coverageAudit==='STRICT'||coverageAudit==='WAIVED'?{coverageAudit}:{})),...(reviewConfirmations.length?{userConfirmations:reviewConfirmations}:{}),...(plan.shellScope?{shellScope:plan.shellScope}:{}),...(plan.businessFlowDiagram?.sourceQuote?{diagramScope:{choice:plan.businessFlowDiagram.choice,sourceQuote:plan.businessFlowDiagram.sourceQuote}}:{}),...(plan.requirementAttestation?{requirementAttestation:plan.requirementAttestation}:{}),...(plan.requirementCoverage?{requirementCoverage:plan.requirementCoverage}:{}),pages:instance.pages.map((p,index)=>{const input=plan.pages[index],e=plan.entities[input.entity],keys=pcBusiness?pcBusiness.fieldKeys(p,instance.datasets[p.dataset]):[...new Set([...p.fields.map(f=>f.key),...p.listFields.map(f=>f.key),...(p.collections||[]).flatMap(c=>c.fields.map(f=>c.key+'.'+f.key))])];const detailQuotes=pc?documentDetailFieldEvidence(source,p):new Map();return{key:p.key,...(!pc?{mode:p.mode,reviewPage:p.reviewPage}:{}),definition:p,sourceQuote:input.sourceQuote,...(Object.hasOwn(input,'sourceQuotes')?{sourceQuotes:[...input.sourceQuotes]}:{}),...(Object.hasOwn(input,'titleSourceQuote')?{titleSourceQuote:input.titleSourceQuote}:{}),fieldEvidence:keys.map(key=>{
   if(p.config?.dashboard){
    const [entity,fieldKey]=key.split('.');
    return {key,sourceQuote:plan.entities[entity].fields.find(field=>field.key===fieldKey).sourceQuote};
   }
   return {key,sourceQuote:e.fields.find(f=>f.key===key)?.sourceQuote||detailQuotes.get(key)||input.sourceQuote};
  }),actionEvidence:p.requiredActions.map(key=>({key,sourceQuote:(input.actionScopes||[]).find(s=>s.action===key)?.sourceQuote||input.sourceQuote})),...(input.actionScopes?.length?{actionScopes:input.actionScopes.map(s=>({action:s.action,surface:s.surface,sourceQuote:s.sourceQuote}))}:{}),...(input.saveNavigation?{saveScope:{target:input.saveNavigation.target,sourceQuote:input.saveNavigation.sourceQuote,...(input.saveNavigation.confirmationId?{confirmationId:input.saveNavigation.confirmationId}:{})}}:{}),...(input.displayScopes?.length?{displayScopes:input.displayScopes.map(s=>({display:s.display,sourceQuote:s.sourceQuote}))}:{})};})};
 if(plan.requirementCoverage?.sourceBindings){
  const {verifyInputSourceOwnership}=await import('../lib/input-source-ownership.mjs');
  verifyInputSourceOwnership({source,inputContext,occurrences:sourceParts(source,[],{includeOccurrences:true}).requiredOccurrences,contract:review,instance});
 }
 const structureContext=resolveStructureContext({source,plan,baseDir:base,ownerFile:planFile});
 try{const existing=await fs.readdir(outDir);requireValue(existing.length===0,'materialization output must be new or empty');}catch(error){if(error.code!=='ENOENT')throw error;}
 sourceVisualReview?.recheck();
 await fs.mkdir(outDir,{recursive:true});
 const write=(name,value)=>fs.writeFile(path.join(outDir,name),typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
 if(confirmationMaterials.length){await fs.mkdir(path.join(outDir,'confirmation-materials'),{recursive:true});for(const material of confirmationMaterials)await write(material.file,material.text);}
 if(deliveryContext){review.deliveryReviewParent=stageDeliveryReviewParent(deliveryContext,outDir);review.deliveryReviewScope=deliveryReviewSummary(deliveryContext);}
 if(structureContext){const parent=stageStructureParent(structureContext,outDir);if(parent)review.sourceStructureParent=parent;await write('source-structure-verification.json',structureContext.verification);}
 if(documentDemoSnapshots.length)await write('document-demo-snapshots.json',{version:1,snapshots:documentDemoSnapshots});
 for(const[name,value]of Object.entries({'instance.json':instance,'review-draft.json':review,'requirement.md':source,'cleaned.md':cleaned}))await write(name,value);
 stageParsedRequirementInput(inputContext,path.join(outDir,'requirement.md'));
 // 用户追加确认的审计轨迹：记录确认原文、出处文件与内容摘要，供人工审查核验真实性。
 if(plan.userConfirmations?.length){const resolved=[];for(const c of plan.userConfirmations){const cPath=await resolveRequirementPath(planFile,c.file||plan.requirement,"plan.userConfirmations["+c.id+"].file");const cText=await fs.readFile(cPath,'utf8');resolved.push({id:c.id,quote:c.quote,file:c.file||plan.requirement,fileSha256:sha(cText)});}await write('user-confirmations.json',{version:1,confirmations:resolved});}
 let receipt;
 if(referenceFidelity){
  const instanceBytes=await fs.readFile(path.join(outDir,'instance.json'));
  const contract={version:1,terminal:'pc',mode:'reference-fidelity',semanticReview:plan.semanticReview,planSha256:sha(bytes),requirementSha256:sha(source),cleanedRequirementSha256:sha(cleaned),instanceSha256:sha(instanceBytes),baselineDemo:referenceFidelity.baselineDemo,retainDemoApproval:referenceFidelity.retainDemoApproval,review};
  await write('reference-fidelity-contract.json',contract);
  receipt={status:'READY_FOR_BUILD',semanticReview:'agent-provided',parityStatus:'NOT_RUN',contract:path.join(outDir,'reference-fidelity-contract.json'),instanceSha256:contract.instanceSha256};
 }else receipt=await sealProductionReview({instanceFile:path.join(outDir,'instance.json'),reviewFile:path.join(outDir,'review-draft.json'),outFile:path.join(outDir,'production-contract.json')});
 if(plan.layout){requireValue(pc&&instance.frame==='none'&&instance.shellException?.kind==='composition','composition requires its explicit PC shellException');quote(plan.layout.sourceQuote,'layout');await write('layout-plan.json',{...plan.layout,version:1,namespace:plan.name,theme:plan.theme||'red',instanceSha256:receipt.instanceSha256});const layoutBytes=await fs.readFile(path.join(outDir,'layout-plan.json'));await write('layout-review.json',{version:1,layoutSha256:sha(layoutBytes),instanceSha256:receipt.instanceSha256,planSha256:sha(bytes),requirementSha256:sha(source),cleanedRequirementSha256:sha(cleaned),reviewer:plan.semanticReview.reviewer});}
 const requiredRuleAudit=requiredReview||{status:'NOT_VERIFIABLE',literalIndicator:/(?:必填|不能为空|不可为空|不为空|非空|必输|必须填写|强制填写)/.test(source),declaredMappings:[],note:'移动端必填语义尚未自动核验'};
 if(requiredRuleAudit.literalIndicator)console.warn('[prototype-builder] 检测到可能涉及必填或非空的文字：字段、作用域与实际保存行为未自动核验，须人工核对；构建 PASS 不代表规则已实现。');
 const previewLinks=options.previewSentenceAudit===true?Object.entries(plan.entities).flatMap(([entity,value])=>value.fields.filter(field=>field.linkTarget?.relation==='foreign-key').map(field=>({entity,field:field.key,targetEntity:field.linkTarget.entity,targetKey:field.linkTarget.targetKey}))):[];
 const previewFormulaCount=options.previewSentenceAudit===true?instance.pages.flatMap(page=>Object.values(page.config?.tables||{}).flatMap(table=>(table.columns||[]).filter(column=>column.formula))).length:0;
 const materialization={status:'READY_FOR_BUILD',...(receipt.deliveryReviewScope?{deliveryReviewScope:receipt.deliveryReviewScope}:{}),...(structureContext?{sourceStructure:{status:'VERIFIED',headingCount:structureContext.verification.headings.length,validatedKinds:structureContext.verification.scope.validatedKinds,batchCompletion:'NOT_ASSESSED',bodyCoverage:'UNCHANGED'}}:{}),...(documentDemoSnapshots.length?{documentDemoSnapshots:documentDemoSnapshots.map(({records,...audit})=>audit)}:{}),...((previewLinks.length||previewFormulaCount)?{pocSimulation:{foreignLinks:previewLinks,formulaCount:previewFormulaCount,scope:'LOCAL_RECORDS_ONLY',note:'只校验本地模拟记录的唯一性、关联和受限乘法，不证明全局唯一性，也不代表完整业务或逐句审核。'}}:{}),...(plan.requirementCoverage?.contextDeclarations?.length?{contextReview:{status:'NEEDS_HUMAN_REVIEW',count:plan.requirementCoverage.contextDeclarations.length}}:{}),requiredRuleAudit,returnScopeAudit,planSha256:sha(bytes),requirementSha256:sha(source),instanceSha256:receipt.instanceSha256,terminal:plan.terminal,deliveryProfile:referenceFidelity?.profile||'production',...(detailEditReviews.length?{detailEditReviews}:{}),...(referenceFidelity?{referenceFidelity:{baselineDemo:referenceFidelity.baselineDemo,retainDemoApproval:referenceFidelity.retainDemoApproval}}:{}),pages:instance.pages.map(p=>({key:p.key,template:p.template||p.mode})),layout:!!plan.layout,...(coverageAudit==='STRICT'||coverageAudit==='WAIVED'?{coverageAudit}:{}),...(createSourcePending.length?{pendingClarifications:createSourcePending,label:'存在待人工审查的 create-source，未经具名依据不得视为已兑现'}:{}),...(createSourceWarnings.length?{createSourceWarnings}:{}),...(plan.requirementCoverage?.approximated?.length?{displayDisclosures:plan.requirementCoverage.approximated.map(item=>({sourceQuote:item.sourceQuote,substitute:item.display,reason:item.reason,label:'以已声明的 '+item.display+' 近似兑现，不是该项字面能力'}))}:{})};await write('materialization.json',materialization);return materialization;
}
// Realpath on both sides: under a symlinked temp mount the literal comparison says "not the main file",
// and this tool then exits 0 having printed nothing - a green result with no check behind it.
const realPath = value => { try { return realpathSync(value); } catch { return path.resolve(value); } };
const runAsSelf = entry => realPath(entry) === realPath(fileURLToPath(import.meta.url));
async function displayBoundariesFor(adapter){try{const mod=adapter?.businessInstanceModule?await adapter.businessInstanceModule():null;return mod?.productionCapabilityBoundaries?mod.productionCapabilityBoundaries():null;}catch{return null;}}
if (process.argv[1] && runAsSelf(process.argv[1])) {const[command,...args]=process.argv.slice(2),opts={};for(let i=0;i<args.length;i+=2){requireValue(args[i].startsWith('--')&&args[i+1],'use --key value');opts[args[i].slice(2)]=args[i+1];}const flags={catalog:['terminal'],recommend:['requirement','terminal','memory','output'],materialize:['plan','out','output']};requireValue(flags[command]&&Object.keys(opts).every(key=>flags[command].includes(key)),'unknown command/option');requireValue(command==='catalog'||(command==='recommend'?opts.requirement:opts.plan&&opts.out),'required input/output path missing');if(opts.output)requireValue(path.resolve(opts.output)!==path.resolve(opts.requirement||opts.plan),'report cannot overwrite input');let value;if(command==='catalog'){
  if(opts.terminal){
    const closure=await loadAdapter(opts.terminal);
    value={version:1,terminal:closure.adapter.terminal,...await closure.adapter.catalogSection(),fieldTypes:closure.adapter.fieldTypes};
    const singleBoundary=await displayBoundariesFor(closure.adapter);if(singleBoundary)value.productionCapabilityBoundaries=singleBoundary;
  } else {
    // Without a terminal, list whichever products are actually installed: a Web-only install reports PC
    // templates and a Mobile-only one reports mobile modes, instead of claiming a table for a product it
    // does not contain. Keys are namespaced per terminal, so one product's field types cannot overwrite
    // another's in the merged view.
    const sections=[];
    for(const {adapter} of await installedAdapters())sections.push(await adapter.catalogSection());
    value=Object.assign({version:1},...sections);
    const mergedBoundaries={};
    for(const {adapter} of await installedAdapters()){const boundary=await displayBoundariesFor(adapter);if(boundary)mergedBoundaries[adapter.terminal]=boundary;}
    if(Object.keys(mergedBoundaries).length)value.productionCapabilityBoundaries=mergedBoundaries;
  }
} else if(command==='recommend'){
  const source=await fs.readFile(opts.requirement,'utf8');
  try{value=await recommend(source,{terminal:opts.terminal,memoryRoot:opts.memory});}
  catch(error){
   if(error.code!=='TERMINAL_SCOPE_CONFLICT')throw error;
   console.log(JSON.stringify({...error.layoutSupport,command},null,2));
   process.exit(2);
  }
  // 推荐即登记：武装凭据由工具写盘，跳过 recommend 不会被当成旧计划兼容通道。
  const armRoot=opts.memory||path.dirname(path.resolve(opts.requirement));
  const armFile=path.join(armRoot,PRODUCT_STATE_DIR,'recommendations-v2',sha(source)+'.json');
  await fs.mkdir(path.dirname(armFile),{recursive:true});
  await fs.writeFile(armFile,JSON.stringify({version:2,kind:'coverage-arming',structureAuditPolicy:'STRUCTURE_V2',requirementSha256:sha(source),terminal:opts.terminal,issuedAt:new Date().toISOString(),recordFile:armFile},null,2)+'\n');
  value.recommendationRecord=armFile;
}else if(command==='materialize')value=await materialize(path.resolve(opts.plan),path.resolve(opts.out));else throw Error('recommend --requirement file --terminal pc|mobile [--memory project] or materialize --plan file --out input-dir');if(opts.output){await fs.mkdir(path.dirname(path.resolve(opts.output)),{recursive:true});await fs.writeFile(opts.output,JSON.stringify(value,null,2));}console.log(JSON.stringify(value,null,2));}
