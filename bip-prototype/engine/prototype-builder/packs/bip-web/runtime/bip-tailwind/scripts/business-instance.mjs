import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {at} from './paths.mjs';
import {validateTreeRecord,treeRecordReferenceOptions} from './tree-record.mjs';
import {TREE_ACTION_LABELS,treeMaintenanceFields,validateTreeList,projectTreeList} from './tree-list.mjs';
import {dashboardActions, dashboardFields, prepareDashboard, validateDashboardEvidence} from './dashboard-instance.mjs';
import {prepareWorkbenchHome,homeFieldKeys} from './workbench-instance.mjs';
import {workbenchServiceEntries} from './delivery-host.mjs';
import {validPackageName} from './build-inputs.mjs';
import {familyFile as supportFile} from '../../resolve-support.mjs';
const {validateDocumentSupport,planDocumentSupport}=await import(pathToFileURL(supportFile('lib','document-support.mjs')).href);
const {standardListSummaryColumns,validateStandardListSummaryColumn}=await import(pathToFileURL(supportFile('lib','list-summary-policy.mjs')).href);
const {sourceParts}=await import(pathToFileURL(supportFile('lib','source-disposition.mjs')).href);
const {validateBusinessDialogSpecs,hasBusinessDialog,businessDialogControlKeys,businessDialogQuotes}=await import(pathToFileURL(supportFile('lib','business-dialogs.mjs')).href);
const {validateInlineAlerts,inlineAlertControlKeys}=await import(pathToFileURL(supportFile('lib','inline-alerts.mjs')).href);
const {pageSourceQuotes}=await import(pathToFileURL(supportFile('lib','page-source-evidence.mjs')).href);
const {validatedUsageOwnership}=await import(pathToFileURL(supportFile('lib','usage-intent.mjs')).href);
const {validateTitleSourceQuote}=await import(pathToFileURL(supportFile('lib','source-title-ownership.mjs')).href);
const {resolveStructureContext}=await import(pathToFileURL(supportFile('lib','source-structure-context.mjs')).href);
const {resolveDeliveryReviewContext,assertDeliveryEvidence,deliveryReviewSummary}=await import(pathToFileURL(supportFile('lib','delivery-review-context.mjs')).href);
const {ownsProvenFactValue}=await import(pathToFileURL(supportFile('lib','source-structure-bindings.mjs')).href);
const {verifyDocumentFieldTableStructure,ownsDocumentFieldTableStructure}=await import(pathToFileURL(supportFile('lib','document-markdown-structure.mjs')).href);
const {inspectReviewMechanics,isFindingControlKey}=await import(pathToFileURL(supportFile('lib','review-mechanics.mjs')).href);
const {DOCUMENT_FIELD_PROPS,flattenDocumentOptions,validateDocumentFieldConfig,validateDocumentBackfillScope,documentFieldAllowsArray,validateDocumentControlValue}=await import(pathToFileURL(supportFile('lib','document-field-semantics.mjs')).href);
const {validateDocumentEditAppearanceShape}=await import(pathToFileURL(supportFile('lib','document-edit-appearance.mjs')).href);
const {treeRecordIdentityField,validateTreeRecordIdentityDataset}=await import(pathToFileURL(supportFile('lib','tree-record-identity.mjs')).href);
const {hasReadonlyNonnegativeDetailQuote,assertReadonlyDetailMinimumSources}=await import(pathToFileURL(supportFile('lib','document-reference-scenarios.mjs')).href);
const {validateInstanceReferenceScenarios}=await import(pathToFileURL(supportFile('lib','reference-scenario-projection.mjs')).href);
const {validateInstanceEditStatePolicies}=await import(pathToFileURL(supportFile('lib','edit-state-policy-evidence.mjs')).href);
const {loadParsedRequirementInput,requiresParsedRequirementInput,inputSourceMetadata}=await import(pathToFileURL(supportFile('lib','requirement-input.mjs')).href);
const {verifyInputSourceOwnership}=await import(pathToFileURL(supportFile('lib','input-source-ownership.mjs')).href);
const {verifyWorkflowObligations}=await import(pathToFileURL(supportFile('lib','workflow-obligations.mjs')).href);
const {worksheetOwnership}=await import(pathToFileURL(supportFile('lib','requirement-input-planning.mjs')).href);
const {assertDashboardShell}=await import(pathToFileURL(supportFile('lib','dashboard-shell-scope.mjs')).href);
const {inspectEditReturnSection,isDirectEditReturnQuote,inspectEditCancelSection,isDirectEditCancelQuote,isLegacyEditCancelQuote}=await import(pathToFileURL(supportFile('lib','edit-return-source.mjs')).href);
const {classifyBusinessKeyQuote,hasBusinessKeyEvidence}=await import(pathToFileURL(supportFile('lib','business-intent.mjs')).href);
function navigationListTitle(instance,page){
 return instance.pages.find(item=>item.key===page.routes?.list&&item.dataset===page.dataset)?.reviewPage;
}
function businessKeyEvidenceContext(instance,name,data){
 const pages=instance.pages.filter(page=>page.dataset===name),key=data.businessKeyPolicy.field;
 const fields=pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...Object.values(page.config?.tables||{}).flatMap(table=>table.columns||[])]);
 return {fieldLabel:data.declaredFieldLabels?.[key]||fields.find(field=>field.key===key)?.label,
  otherFieldLabels:instance.pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...(page.config?.tables?.['main-table']?.columns||[])]).map(field=>field.label).filter(Boolean),
  entityLabel:pages.map(page=>page.config?.title||page.title||'').filter(Boolean).map(title=>title.replace(/(?:列表|详情|编辑|新增)(?:页|页面|界面)?$/,''))};
}
const {exactDecimalProduct,validNonnegativeDecimalString}=await import(pathToFileURL(supportFile('lib','decimal-product.mjs')).href);
const {validateDetailColumnRules,detailFormulaOperands,computeDetailFormula,detailRuleQuotes,detailRuleSource}=await import(pathToFileURL(supportFile('lib','detail-column-rules.mjs')).href);
// Local digest helpers (the same two-liners every other module in this builder defines for itself).
// Importing them from ../../scripts/production-contract.mjs used to pull the *mobile* production
// contract - which requires terminal==='mobile' and encodes mobile-list-card page rules - into every
// PC build, which is exactly the cross-product dependency physical packaging has to remove.
import crypto from 'node:crypto';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const sortKeys = value => Array.isArray(value) ? value.map(sortKeys)
  : value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])])) : value;
const canonical = value => JSON.stringify(sortKeys(value));

import {documentActionControls,templateCapabilities,verifyActionRegistry,toolbarActions,toolbarLabel,ACTIONS,DISPLAY_UNAVAILABLE,displayRealized,displaySurfaces,realizedDisplays,unavailableDisplaySurfaces} from './action-registry.mjs';
// Derived from the action registry so the whitelist cannot drift from the runtime.
export const capabilities=templateCapabilities();
capabilities.templates.StandardDashboardTinperTemplate = [...dashboardActions];
// Column renderers the PC list can produce. Only `status` and `link` are open to
// plans via field display; attachment/image come from template internals.
export const COLUMN_TYPES=['text','number','money','date','link','status','attachment','image','checkbox'];
// Detail notes keep their multiline semantic type; list display types stay unchanged.
const DETAIL_COLUMN_TYPES=[...COLUMN_TYPES,'textarea'];
const listTemplates=new Set(['StandardListTinperTemplate','ApiSupportPublish']);
const browseTemplates=new Set(['DetailPageTinperTemplate','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate']);
const linkFields=p=>[...(p.config?.tables?.['main-table']?.columns||[]).filter(c=>c.type==='link'),...(p.config?.groups||[]).flatMap(g=>g.fields||[]).filter(f=>f.linkTarget)];
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ensure=(ok,message)=>{if(!ok)throw new Error('PC production: '+message);};
// A deliberately narrow fixed-default sentence; ambiguous wording needs review.
function fixedDefaultEvidence(source,quote,sourceLabel,sourceValue,displayLabel,displayValue){
 if(![source,quote,sourceLabel,sourceValue,displayLabel,displayValue].every(value=>typeof value==='string'&&value.trim()))return false;
 const clean=value=>value.trim().replace(/[。；;！？!?]+$/u,'').trim();
 const sentence=clean(quote),parts=source.split(/[。；;！？!?\n]/u).map(clean).filter(Boolean);
 const escaped=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const direct=new RegExp('^新增([^，,。；;]{0,24})默认'+escaped(sourceLabel)+'(?:为|是)\\s*'+escaped(sourceValue)+'\\s*[，,]\\s*'+escaped(displayLabel)+'(?:为|是)\\s*'+escaped(displayValue)+'$','u').exec(sentence);
 if(!direct||/(?:不|无|禁止|不要|历史|曾经|如果|仅当|除非)/u.test(direct[1]))return false;
 return parts.some((part,index)=>part===sentence&&!/^(?:历史方案|旧方案|旧规则|旧版|原方案|上一个版本|以前|此前|曾经|如果|假如|仅当|仅在|只有|除非)/u.test(parts[index-1]||'')&&!/^(?:新方案|现行|当前|现在).{0,30}(?:不再|不使用|取消|无默认)/u.test(parts[index+1]||''));
}
const identifier=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
function only(value,names,where){ensure(object(value),where+' must be an object');for(const name of Object.keys(value))ensure(names.includes(name),`Unsupported ${where} option: ${name}`);}
function unique(items,key,where){ensure(Array.isArray(items),where+' must be an array');const keys=items.map(v=>v?.[key]);ensure(keys.every(key==='id'?v=>typeof v==='string'&&v.trim():identifier)&&new Set(keys).size===keys.length,where+' keys must be unique identifiers');}
function scalar(value){return value==null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value);}
const optionValue=option=>typeof option==='string'?option:option.value;
function validDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(value+'T00:00:00Z');return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;}
function fieldValue(f,value,where,form=false){
 if(f.type==='checkbox'){validateDocumentControlValue(f,value,(ok,message)=>ensure(ok,message+': '+where));return;}
 if(value==null)return;
 if(f.control==='temporal'||f.control==='reference'&&f.reference){validateDocumentControlValue(f,value,(ok,message)=>ensure(ok,message+': '+where));return;}
 if(value==='')return;
 if(['number','money'].includes(f.type))ensure(typeof value==='number'&&Number.isFinite(value),'Number field requires numeric data: '+where);
 else if(form)ensure(typeof value==='string','Text/date field requires string data: '+where);
 if(f.type==='date')ensure(validDate(value),'Date field requires YYYY-MM-DD: '+where);
 if(f.options&&f.control!=='period')ensure(f.options.some(option=>optionValue(option)===String(value)),'Unknown field option: '+where);
}
function record(value,where,details=true,fields=[],detailFields={}){
 ensure(object(value),where+' must be an object');
 for(const[k,v]of Object.entries(value)){
  ensure(identifier(k),'Invalid data key: '+k);
  if(k==='details'&&details){ensure(object(v),'details must be an object');for(const[tab,rows]of Object.entries(v)){ensure(identifier(tab),'Invalid detail key');unique(rows,'id',where+'.'+tab);rows.forEach(row=>record(row,where+'.'+tab,false,detailFields[tab]||[]));}}
  else if(Array.isArray(v)){
   const declared=fields.filter(field=>field.key===k&&documentFieldAllowsArray(field));
   ensure(declared.length>0,'Unsupported nested data: '+where+'.'+k);
   for(const field of declared){validateDocumentFieldConfig(field,ensure);validateDocumentControlValue(field,v,(ok,message)=>ensure(ok,message+': '+where+'.'+k));}
  }else {
   ensure(scalar(v),'Unsupported nested data: '+where+'.'+k);
   for(const field of fields.filter(field=>field.key===k&&field.type==='checkbox'))validateDocumentControlValue(field,v,(ok,message)=>ensure(ok,message+': '+where+'.'+k));
  }
 }
}
function datasetRecordShape(instance,name){
 const fields=instance.datasets[name].identityField?[instance.datasets[name].identityField]:[],details={};
 for(const page of instance.pages.filter(page=>page.dataset===name)){
  const config=page.config||{};
  fields.push(...(config.groups||[]).flatMap(group=>group.fields||[]),...(config.tables?.['main-table']?.columns||[]),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields));
  for(const tab of config.tabs||[]){if(tab.relatedRecords)continue;const source=tab.source||tab.key,columns=config.tables?.['detail-'+tab.key]?.columns||[];details[source]??=[];details[source].push(...columns);}
 }
 return {fields,details};
}
function field(f,where){
 only(f,['key','label','type','options','required','requiredOnCreate','requiredOnCreateQuote','readonly','disabled','min','linkTarget',...DOCUMENT_FIELD_PROPS],where);
 validateDocumentFieldConfig(f,ensure);
 ensure(identifier(f.key)&&typeof f.label==='string'&&f.label.trim(),'Invalid field at '+where);
 ensure(capabilities.fieldTypes.includes(f.type||'text'),'Unsupported field type: '+f.type);
 for(const flag of ['required','requiredOnCreate','readonly','disabled'])if(flag in f)ensure(typeof f[flag]==='boolean','Invalid '+flag+': '+f.key);
 if(f.requiredOnCreate)ensure(!f.required&&!f.readonly&&!f.disabled&&typeof f.requiredOnCreateQuote==='string'&&f.requiredOnCreateQuote.includes(f.label)&&/(?:新增|新建|创建)时必填/.test(f.requiredOnCreateQuote)&&!/(?:历史|旧版|此前|如果|假如|仅当|除非|无需|不需要|不要求|不必|取消|不再)/.test(f.requiredOnCreateQuote),'requiredOnCreate must be writable and have explicit source');else ensure(f.requiredOnCreateQuote==null,'orphan requiredOnCreateQuote');
 if(f.min!=null)ensure(['number','money'].includes(f.type)&&Number.isFinite(f.min),'Invalid field minimum');
 if('options'in f){ensure(Array.isArray(f.options)&&(f.control||f.options.length>0),'options must be a non-empty array unless an explicit control has no candidates');const values=f.options.map(v=>typeof v==='string'?v:v?.value);ensure(values.every(v=>typeof v==='string'&&v.trim())&&new Set(values).size===values.length&&f.options.every(v=>typeof v==='string'||object(v)&&typeof v.label==='string'),'Options require unique non-empty string values and labels');if(f.type==='number')ensure(values.every(v=>Number.isFinite(Number(v))&&String(Number(v))===v),'Numeric options require canonical finite numeric strings');if(f.type==='date')ensure(values.every(validDate),'Date options require YYYY-MM-DD');}
}
// A declared action must produce a control. When the plan does not order the
// toolbar explicitly, every declared action the runtime can actually perform
// becomes a button, so "declared but not rendered" cannot happen by omission.
function toolbarFor(page,config){
  const treeActions=config.tree?.maintenance?config.tree.actions||[]:[];
  const treeKeys=treeActions.map(action=>action.key);
  const declared=[...new Set(config.toolbar?.actions?[...config.toolbar.actions,...treeKeys]:[...treeKeys,...page.requiredActions.filter(x=>toolbarActions().includes(x))])];
  const handlers=Object.fromEntries(declared.map(a=>[a,treeActions.some(action=>action.key===a)?'tree-toolbar-action':ACTIONS[a].handler||a]));
  // Emit the extra keys only when a page actually declares toolbar actions, so a
  // plan that uses none keeps producing a byte-identical delivery.
  return declared.length
    ? {createLabel:'新增',actionGroups:[],danger:'',...config.toolbar,actions:declared,
        // The button must carry the name the runtime listens for, not the plan's
        // action id: `delete` is handled by UI.on('record-delete').
        actionLabels:Object.fromEntries(declared.map(a=>[a,treeActions.find(action=>action.key===a)?.label||TREE_ACTION_LABELS[treeActions.find(action=>action.key===a)?.key]||toolbarLabel(a)])),actionHandlers:handlers}
    : {createLabel:'新增',actionGroups:[],danger:'',...config.toolbar};
}

export function fieldKeys(page,dataset){const m=page.config;if(m.dashboard)return dashboardFields(m.dashboard);const identity=treeRecordIdentityField(page,dataset);return [...new Set([...(identity?[identity.key]:[]),...m.groups.flatMap(g=>g.fields.map(f=>f.key)),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields.map(field=>field.key)),...m.queryFields.map(f=>f.key),...(m.tree?[m.tree.field,...treeMaintenanceFields(m.tree)]:[]),...(m.workbenchHome?homeFieldKeys(m.workbenchHome):[]),...Object.entries(m.tables).flatMap(([key,t])=>t.columns.map(c=>key==='main-table'?c.key:`${key}.${c.key}`))])].sort();}
// 同一个声明动作可以只在行内、只在工具栏（批量入口）或两者都有。计划必须写明承诺哪一种，
// 构建时按真实物化模型核对；显式清空 toolbar.actions 不能把声明动作静默抑制。
export const SCOPE_SURFACES=['row','toolbar','footer'];
// 生产能力的展示边界：计划前由 catalog 打印，文案指回随包的 EXCEPTIONS.md，
// 这样 Agent 不会把「审批面板」当成模板自带的东西来签核。
export const productionCapabilityBoundaries=()=>({planningLimits:[{id:'detail-column-formula',scope:'PC 生产计划明细列',status:'SUPPORTED',note:'本地模拟支持原有明细两列非负乘法（两位小数），以及明确声明的同一明细行 2–16 个独立数值列精确求和（0–12 位、half-up、空项传播）。visibleWhen 的 header 作用域控制整列，row 只控制当前行单元格，不删除数据或隐式排除合计。条件计算可声明 formula.when/inactive:blank；原文明示的同一行选项分支可用 case-sum，分别保留求和和手填范围、逐句来源及金额精度，显隐和必填只作用于本行。规则必须带原文、逐项审查；不执行任意 JS 或依赖公式。sum:true 仍是纵向列汇总；entity.detailTotal 仍限两位行金额。',evidence:'workflows/document-line-items.md'},{id:'detail-column-minimum',scope:'PC 生产计划数字明细列',status:'SUPPORTED',note:'可编辑列继续按 min / exclusiveMin 做保存校验。标准详情的本实体只读数值列可用 min:0 及本字段的原文声明，在初始数据与通用导入时核对非负值。',evidence:'workflows/document-line-items.md'},{id:'local-receipt-link',scope:'标准 PC 生产计划的浏览器本地订单与收货模拟；不含组合布局或 reference-fidelity',status:'SUPPORTED',note:'在收货实体声明 receiptLink，显式映射订单实体/编码、来源订单字段、两侧明细来源、来源行 id 和数量字段，并附原文 sourceQuote。按已保存的合格收货量重算已收与剩余，拒收单独保留；验证非负与来源行归属，重复保存不重复累计。仅支持每个订单数据集对应一个收货数据集；未声明映射时不能以静态值冒充联动。订单实体可声明 detailTotal 汇总行金额；订单详情可在原生 tab 声明 relatedRecords 显示全部关联收货并返回原订单；receiptSummary 可映射合格/拒收合计。均须显式字段映射与原文依据，不含库存、审批等后台规则。',evidence:'workflows/local-receipt-link.md'}],displays:{supported:displaySurfaces(),unavailable:unavailableDisplaySurfaces().map(surface=>({surface,reason:DISPLAY_UNAVAILABLE[surface],evidence:'packs/bip-web/runtime/bip-tailwind/EXCEPTIONS.md'}))},approvalService:'不接入流程引擎、权限、待办分派与审批回写；已声明的状态流转只改本交付的本地数据',sourceOfTruth:'packs/bip-web/runtime/bip-tailwind/EXCEPTIONS.md'});
export function actionSurfaces(model){
  const list=listTemplates.has(model.templateKey);
  const editor=model.templateKey==='DetailPageTinperTemplateEdit' && model.kind==='edit';
  const document=model.businessProduction && (editor || browseTemplates.has(model.templateKey)) ? documentActionControls(model) : null;
  const toolbar=model.toolbar?.actions||[];
  const rows=(model.tables?.['main-table']?.rowActions||[]).map(item=>item.key);
  const out={};
  for(const action of model.requiredActions||[]){
    const surfaces=[];
    if(rows.includes(action==='browse'?'detail':action)||(action==='browse'&&(model.tables?.['main-table']?.columns||[]).some(column=>column.type==='link'&&column.linkTarget)))surfaces.push('row');
    if(document?.header[action]===true || (list && (action==='create' || ((toolbarActions().includes(action)||model.businessTree?.maintenance&&model.businessTree.actions?.some(item=>item.key===action)) && toolbar.includes(action)))))surfaces.push('toolbar');
    if(editor && document){
      if(document.footer[action]===true)surfaces.push('footer');
      if(model.tabs?.length&&['add-row','insert-row','delete-row'].includes(action))surfaces.push('toolbar');
    }
    if(surfaces.length)out[action]=surfaces;
  }
  return out;
}
export const toolbarCapableActions=model=>(model.requiredActions||[]).filter(action=>toolbarActions().includes(action)||model.businessTree?.maintenance&&model.businessTree.actions?.some(item=>item.key===action));
// 需求归属只能点名"机器能核的东西"：控制键由物化模型推导，css: 证据去读随包样式源文件，
// 自由文本、浏览器口述或"模板大概自带"都不算归属证明。
// 需求拆句与去标点包含是「逐句归属」的唯一口径。认证侧（packages/bip-support/lib/coverage-audit.mjs）
// 带着一份同构实现，两者由 tests/strict-requirement-attribution.test.mjs 的 splitter 对照用例钉死，
// 不许各写一套——否则「无主句」「页面级兜底」在两处会数出不同的东西。
export const sentences = text => sourceParts(text).required;
// 引文可以是整句，也可以是句中的一个片段（字段引文常如此），所以两边都去标点再比包含。
export const flatten = text => String(text || '').replace(/[。；;，,、：:\s]/g, '');
// ---- 新增来源（create-source）可追溯性门禁 v2 ----
// 每个具体新增来源（参照模板新增/参照合同新增/…）都必须可追溯：要么被真实用户需求原文点名，
// 要么有 plan.userConfirmations 里的真实追加确认原文点名。semanticReview.findings 是审查 agent
// 自撰的结论，不构成独立用户确认——本门禁刻意不读 findings（v1 曾允许「finding.decision 点名
// 来源 + 真实但不相关的 sourceQuote」冒充用户确认，已被绕过反例 B1/B2/N4 否决）。
// 机械判据只有「具名出现」，不假装理解任意语义：
//   1. 需求点名：来源 label 去标点后逐字出现在需求文本；同义改写（如需求写「按模板复制生成」而
//      计划写「参照模板新增」）不算点名，必须经用户追加确认落名。
//      否定筛查：来源只以否定表述出现时不构成依据；肯定与否定并存时须澄清。机器只能做句级
//      保守筛查，不能理解任意语义（双重否定、转折、条件句可能漏判）；
//      筛查拒绝后出路是明确的肯定确认或修订需求原文，语义判断仍归人工。
//   2. 追加确认：origin:"user-confirmed" + confirmedBy 指向 plan.userConfirmations 一条记录；
//      其 quote（用户原话）由 materialize 核验确实逐字存在于确认文档中，且 quote 点名该来源。
//   3. 待澄清：origin:"clarification-pending" —— 不判定为已具名，保持待人工审查；严格档拒绝，
//      非严格档放行但登记 pendingClarifications，且 attestation 不得声明 FULL。
// 伪装防护（换 key/label 不能放行）：
//   - key="manual" 白名单只覆盖普通新增措辞（新增/手工新增/…）；key=manual 而 label 是具体来源名
//     → 拒（白名单伪装，B3）。
//   - key=contract/template 等具体来源键而 label 只是普通新增措辞 → 拒（泛化伪装，B4——否则
//     需求里的「新增」二字会把任意来源键放行）。
// 边界（自动门禁 vs 人工确认）：本检查只核对「名字是否被用户需求/确认原文点名」与「确认记录是否
// 存在且经物化层逐字核验」，不判定语义；不能证明语义的情况必须保持待人工审查，不得自动放行。
// 信任边界（v3 声明，按调用方契约执行）：requirementText 参数必须传原始 requirement.md 全文——
// cleanedRequirement 等 agent 整理稿不构成独立来源证据（v2 绕过反例：往整理稿注入来源标签即可
// 伪造依据）；确认文档同样可能由 agent 伪造，本门禁只核可追溯性（逐字出现、落名），不作真实性
// 认证——quote 逐字核验与 SHA-256 审计轨迹只证明「计划内部可追溯」，不等于用户真实签名；
// 真实性认证属于人工审查（核对确认原文出处与用户会话记录）。
const PLAIN_CREATE_LABELS=new Set(['新增','手工新增','手动新增','普通新增','直接新增','新建','新增记录']);
// 句级否定/冲突筛查：label 出现的句子全部含否定标记 → 否定表述，不构成依据；
// 肯定与否定并存 → 语义冲突，自动门禁不裁决，标记待人工审查。
// 这是保守的字面筛查（只挡「明显否定/明显冲突」），不能理解任意语义（双重否定、转折、
// 条件句等仍需人工）；非明显否定的语义问题归人工审查，误拒方向安全（走确认/人工）。
const NEGATION_MARKERS=['不要','不得','不需','无需','不必','不支持','禁止','拒绝','避免','不可','取消','别再'];
const mentionStats=(text,label)=>{
  const flatLabel=flatten(label);
  const sentences=String(text).split(/[。；;，,！？!?\n]+/).filter(s=>flatten(s).includes(flatLabel));
  const negative=sentences.filter(s=>NEGATION_MARKERS.some(m=>s.includes(m))).length;
  return {total:sentences.length,negative,positive:sentences.length-negative};
};
const negationMessage=label=>'create-source「'+label+'」在需求原文中只以否定表述出现（如「不要／不支持／无需」）——字面出现不构成该来源的依据：用户说的是不做，不是要做。若用户后来明确改变主意，请登记 plan.userConfirmations（quote 以肯定语气点名该来源、逐字出自确认文档）并声明 origin:"user-confirmed"+confirmedBy，冲突会以警告形式可追溯放行；否则删除该项保留普通新增。句级否定筛查是保守的字面检查，不判定语义，边界情况归人工审查。';
const conflictPending=label=>label+'（需求原文对它同时存在肯定与否定表述，语义冲突——自动门禁无法裁决，待人工审查）';
export function createSourceGrounding(items, requirementText, confirmations=[]){
  const problems=[],pending=[],warnings=[];
  for(const raw of items||[]){
    const item=typeof raw==='string'?{key:raw}:raw,label=item.label||item.key;
    const stat=mentionStats(requirementText,label);
    const named=stat.total>0,negated=named&&stat.positive===0,conflicted=stat.positive>0&&stat.negative>0;
    if(item.key==='manual'){
      // manual 白名单只覆盖普通新增措辞——即使 label 恰好被需求点名（肯定或否定），具体来源名
      // 都不得借 manual 键位承载（W1 反例：需求「不要参照合同新增」+label=参照合同新增 曾放行）。
      if(item.label==null||PLAIN_CREATE_LABELS.has(label))continue;
      problems.push('create-item key="manual" 但 label「'+label+'」是具体来源名，不是普通新增措辞——manual 白名单只覆盖普通新增，不能借键位承载具体来源'+(negated?'；且需求原文对「'+label+'」只有否定表述（用户说的是不做，不是要做），字面出现不构成依据':'')+'；请改回普通新增 label，具体来源用对应 key 并按需求点名（origin:"requirement"）/用户追加确认（origin:"user-confirmed"）/待澄清（origin:"clarification-pending"）声明');
      continue;
    }
    if(item.origin==='clarification-pending'){pending.push(label);continue;}
    if(PLAIN_CREATE_LABELS.has(label)){
      problems.push('create-source key="'+item.key+'" 声明为具体来源键，但 label「'+label+'」只是普通新增措辞——普通新增请用 key="manual"；具体来源必须具名（需求点名或用户追加确认），不能靠泛化措辞借需求里的「新增」二字放行');
      continue;
    }
    if(item.origin==='requirement'){
      if(!named)problems.push('create-source「'+label+'」（'+item.key+'）声明 origin:"requirement" 但需求原文未逐字点名该来源——要么在需求中明确写出该来源，要么改为用户追加确认（origin:"user-confirmed"+confirmedBy），不能挂着 requirement 名义无依据');
      else if(negated)problems.push(negationMessage(label));
      else if(conflicted)pending.push(conflictPending(label));
      continue;
    }
    if(item.origin==='user-confirmed'){
      const c=(confirmations||[]).find(c=>c&&c.id===item.confirmedBy);
      if(!c)problems.push('create-source「'+label+'」声明 origin:"user-confirmed" 但 confirmedBy='+JSON.stringify(item.confirmedBy??null)+' 没有指向 plan.userConfirmations 中的确认记录；semanticReview.findings 是审查 agent 自撰结论，不构成独立用户确认');
      else if(!flatten(c.quote||'').includes(flatten(label)))problems.push('create-source「'+label+'」的确认记录 '+item.confirmedBy+' 的确认原文未点名该来源：确认原文必须真实出自用户且逐字点名「'+label+'」');
      else{
        const qs=mentionStats(c.quote||'',label);
        if(qs.total>0&&qs.positive===0)problems.push('create-source「'+label+'」的确认记录 '+item.confirmedBy+' 以否定语气提及该来源——否定表述不构成肯定确认：'+negationMessage(label));
        else if(qs.positive>0&&qs.negative>0)pending.push(label+'（确认记录 '+item.confirmedBy+' 同时含肯定与否定表述，语义冲突待人工审查）');
        // 冲突的可追溯处理（W3）：需求原文否定/冲突，但后出的用户追加确认以肯定语气明确点名——
        // 按明确确认放行，冲突本身以 warning 记录（含确认记录 id），供人工复核确认原文真实性。
        // 门禁只证明记录可追溯，确认文档真实性仍属人工审查。
        else if(negated)warnings.push('create-source「'+label+'」存在可追溯冲突：需求原文只以否定表述提及该来源，但用户追加确认 '+item.confirmedBy+' 以肯定语气点名——按后出的明确肯定确认放行（确认优先于原需求）；冲突已记录，请人工复核确认原文出处与真实性');
        else if(conflicted)warnings.push('create-source「'+label+'」存在可追溯冲突：需求原文同时含肯定与否定表述，用户追加确认 '+item.confirmedBy+' 以肯定语气明确点名——按明确确认放行；冲突已记录，请人工复核');
      }
      continue;
    }
    if(named){
      if(negated)problems.push(negationMessage(label));
      else if(conflicted)pending.push(conflictPending(label));
      continue;
    }
    problems.push('create-source「'+label+'」（'+item.key+'）没有可追溯的需求依据：需求原文未点名该来源，也没有用户追加确认。修正：① 从计划删除该项，保留普通新增；② 在需求中明确写出该来源并声明 origin:"requirement"；③ 用户已确认的，把确认原文登记到 plan.userConfirmations（quote 逐字出自确认文档且点名该来源）并声明 origin:"user-confirmed"+confirmedBy；尚未确认的声明 origin:"clarification-pending" 保持待人工审查。自动门禁只核对具名出现与记录可追溯，不判定语义；semanticReview.findings 不构成独立用户确认。');
  }
  return {problems,pending,warnings};
}
const CSS_EVIDENCE_FILES=['app.css','list-components.css','theme-compat.css','workbench.css','inline-alerts.css'];
export function controlKeys(instance,models){
 const keys=new Set();
 for(const p of instance.pages){
  keys.add('page:'+p.key);
  for(const key of businessDialogControlKeys(p))keys.add(key);
  for(const key of inlineAlertControlKeys(p))keys.add(key);
  for(const action of p.requiredActions||[])keys.add('action:'+p.key+'.'+action);
  for(const f of [...(p.fields||[]),...(p.listFields||[])])keys.add('field:'+p.key+'.'+f.key);
  // 字段清单在实例页的 config 上（模型侧已展开成 groups/tables），两种取法都支持
  try{for(const key of fieldKeys(p,instance.datasets[p.dataset]))keys.add('field:'+p.key+'.'+key);keys.add('entity:'+p.dataset);}catch{for(const f of [...(p.fields||[]),...(p.listFields||[])])keys.add('field:'+p.key+'.'+f.key);}
  const model=models.find(m=>m.key===p.key);
  for(const surface of displaySurfaces())if(model&&displayRealized(model,surface))keys.add('display:'+p.key+'.'+surface);
  for(const item of model?.toolbar?.createItems||[])keys.add('create-source:'+p.key+'.'+item.key);
  if(model?.saveNavigation)keys.add('save:'+p.key+'.'+model.saveNavigation);
  if(model?.lifecycle)keys.add('lifecycle:'+p.dataset);
 }
 for(const[name,dataset]of Object.entries(instance.datasets||{})){
  keys.add('identity:'+name);
  if(dataset.lifecycle)keys.add('lifecycle:'+name);
  if(Array.isArray(dataset.audit)&&dataset.audit.length)keys.add('audit:'+name);
 }
 if(instance.frame)keys.add('shell:frame='+instance.frame);
 if(instance.layout)keys.add('layout:composition');
 return keys;
}
export async function cssEvidenceSatisfied(evidence){
 const match=/^css:([a-z0-9-]+\.css)#(.+)$/i.exec(evidence||'');
 if(!match)return {ok:false,reason:'css 证据格式必须是 css:<随包样式名>#<选择器>'};
 if(!CSS_EVIDENCE_FILES.includes(match[1]))return {ok:false,reason:'css 证据只能指向随包样式：'+CSS_EVIDENCE_FILES.join('/')};
 const text=await fs.readFile(new URL('../src/css/'+match[1],import.meta.url),'utf8').catch(()=>'');
 return text.replace(/\s+/g,'').includes(match[2].replace(/\s+/g,''))?{ok:true}:{ok:false,reason:'在 '+match[1]+' 里找不到该选择器'};
}
function checkDetailMinimum(page, tableKey, col, source, parsedInput) {
  const bound = col.min ?? col.exclusiveMin;
  ensure(tableKey.startsWith('detail-') && !listTemplates.has(page.template) &&
    ['number','money'].includes(col.type), 'Minimum belongs to a numeric detail column');
  ensure((col.min != null) !== (col.exclusiveMin != null), 'Specify exactly one inclusive or exclusive minimum');
  ensure(Number.isFinite(bound), 'Minimum must be finite');
  ensure(typeof col.minimumSourceQuote === 'string' && col.minimumSourceQuote.trim(), 'Minimum requires original source quote');
  if (col.editable !== false) return;
  const tab = page.config.tabs.find(item => 'detail-' + item.key === tableKey);
  ensure(page.template === 'DetailPageTinperTemplate' && tab && !tab.relatedRecords &&
    col.type === 'number' && col.min === 0 && !col.formula && !col.visibleWhen &&
    !col.control && !col.protectedDisplay,
    'Read-only minimum requires an unconditional local numeric detail column with min:0');
  ensure(hasReadonlyNonnegativeDetailQuote(col, source, parsedInput),
    'Read-only detail minimum needs the original nonnegative clause for ' + col.label);
}

export async function prepareBusinessInstance(instance,{pocPreview=false,source,parsedInput}={}){
  await verifyActionRegistry(async file=>fs.readFile(at(file),'utf8'));
 only(instance,['version','terminal','name','entry','frame','shellException','theme','productionContract','datasets','businessObjects','pages','usageIntent'],'instance');
 ensure(instance.version===2&&instance.terminal==='pc','Expected version=2 and terminal=pc');ensure(validPackageName(instance.name),'Invalid package name');ensure(['none','workbench'].includes(instance.frame||'workbench'),'Invalid frame');const frame=instance.frame||'workbench';if(frame==='none'){ensure(object(instance.shellException),'frame=none requires shellException');only(instance.shellException,['kind','sourceQuote'],'shellException');ensure(['standalone','composition'].includes(instance.shellException.kind),'shellException.kind must be standalone or composition');ensure(typeof instance.shellException.sourceQuote==='string'&&instance.shellException.sourceQuote.trim(),'shellException requires a requirement sourceQuote');}else ensure(instance.shellException==null,'shellException is only allowed with frame=none');ensure(['red','blue'].includes(instance.theme||'red'),'Invalid theme');ensure(typeof instance.productionContract==='string'&&instance.productionContract,'Missing productionContract');
 assertReadonlyDetailMinimumSources(instance.pages,{source,parsedInput});
 unique(instance.pages,'key','pages');ensure(new Set(instance.pages.map(p=>p.key.toLowerCase())).size===instance.pages.length,'Page file names must be unique ignoring case');ensure(instance.pages.length>0,'No pages');ensure(instance.pages.some(p=>p.key===instance.entry),'Entry outside page scope');ensure(object(instance.datasets),'Missing datasets');
 for(const[name,d]of Object.entries(instance.datasets)){ensure(identifier(name),'Invalid dataset name');only(d,['records','recordDefaults','emptyDetails','defaultDetails','audit','lifecycle','declaredFields','declaredFieldLabels','identityField','editStatePolicy','businessKeyPolicy','receiptLink','detailTotal'],'dataset');if(d.declaredFieldLabels!=null)ensure(object(d.declaredFieldLabels)&&Object.entries(d.declaredFieldLabels).every(([key,label])=>identifier(key)&&typeof label==='string'&&label.trim()&&d.declaredFields?.includes(key)),'dataset declaredFieldLabels must match declaredFields');if(d.declaredFields!=null)ensure(Array.isArray(d.declaredFields)&&d.declaredFields.every(identifier)&&new Set(d.declaredFields).size===d.declaredFields.length,'dataset declaredFields must contain unique field identifiers');
    validateTreeRecordIdentityDataset(instance,name);
    if(d.businessKeyPolicy){const r=d.businessKeyPolicy;only(r,['field','unique','readonlyOnEdit','sourceQuote'],'businessKeyPolicy');const evidence=classifyBusinessKeyQuote(r.sourceQuote,businessKeyEvidenceContext(instance,name,d));ensure(identifier(r.field)&&r.unique===true&&r.readonlyOnEdit===true&&typeof r.sourceQuote==='string'&&evidence.unique&&evidence.readonlyOnEdit&&!evidence.contradictions.length&&!evidence.unsupported.length,'Invalid businessKeyPolicy');const values=d.records.map(row=>row[r.field]);ensure(values.every(v=>typeof v==='string'&&v.trim())&&new Set(values.map(v=>v.trim())).size===values.length,'businessKeyPolicy initial values must be unique');}if(d.lifecycle){const lc=d.lifecycle;only(lc,['statusField','states','transitions'],'dataset lifecycle');ensure(identifier(lc.statusField),'lifecycle.statusField must be an identifier');ensure(Array.isArray(lc.states)&&lc.states.length>0,'lifecycle.states required');const values=lc.states.map(state=>state&&state.value);ensure(values.every(value=>typeof value==='string'&&value.trim())&&new Set(values).size===values.length,'lifecycle states need unique non-empty values');ensure(Array.isArray(lc.transitions)&&lc.transitions.length>0,'lifecycle.transitions required');for(const move of lc.transitions){only(move,['from','to','label','danger'],'lifecycle transition');ensure(Array.isArray(move.from)&&move.from.length&&move.from.every(value=>values.includes(String(value))),'transition from must name declared states');ensure(values.includes(String(move.to)),'transition target must name a declared state');ensure(typeof move.label==='string'&&move.label.trim(),'transition needs a label');ensure(move.danger==null||typeof move.danger==='boolean','transition danger must be a boolean');}}unique(d.records,'id',name);const shape=datasetRecordShape(instance,name);d.records.forEach(row=>record(row,name,true,shape.fields,shape.details));if(d.recordDefaults)record(d.recordDefaults,name+'.defaults',false,shape.fields);for(const key of ['emptyDetails','defaultDetails'])if(d[key])record({details:d[key]},name+'.'+key,true,shape.fields,shape.details);if(d.audit)ensure(Array.isArray(d.audit)&&d.audit.every(v=>object(v)&&typeof v.label==='string'&&scalar(v.value)),'Invalid audit data');}
 for(const [name,d] of Object.entries(instance.datasets)){if(!d.editStatePolicy)continue;ensure(instance.shellException?.kind!=='composition'&&instance.pages.filter(page=>page.dataset===name).every(page=>['StandardListTinperTemplate','DetailPageTinperTemplate','DetailPageTinperTemplateEdit'].includes(page.template)),'editStatePolicy supports standard PC production only');const p=d.editStatePolicy;only(p,['field','allowedValues','sourceQuote'],'editStatePolicy');ensure(identifier(p.field)&&d.declaredFields?.includes(p.field)&&Array.isArray(p.allowedValues)&&p.allowedValues.length&&p.allowedValues.every(x=>typeof x==='string'&&x.trim())&&new Set(p.allowedValues).size===p.allowedValues.length&&typeof p.sourceQuote==='string'&&p.sourceQuote.trim(),'Invalid editStatePolicy: '+name);}
 const receiptLinks=[];
 for(const [receiptEntity,data] of Object.entries(instance.datasets))if(data.receiptLink){
  const rule=data.receiptLink,keys=['orderEntity','orderKey','receiptOrderKey','orderDetails','receiptDetails','receiptLineKey','orderQuantity','receiptOrderQuantity','acceptedQuantity','rejectedQuantity','receivedQuantity','remainingQuantity'];
  only(rule,[...keys,'orderSummary','receiptSummary','sourceQuote'],'receiptLink');ensure(keys.every(key=>identifier(rule[key])),'receiptLink requires explicit dataset and field keys');
  const orders=instance.datasets[rule.orderEntity];ensure(orders&&rule.orderEntity!==receiptEntity,'receiptLink needs a different order dataset');
  ensure(typeof rule.sourceQuote==='string'&&rule.sourceQuote.trim(),'receiptLink requires original requirement sourceQuote');
  ensure(orders.declaredFields?.includes(rule.orderKey)&&data.declaredFields?.includes(rule.receiptOrderKey),'receiptLink header keys must be declared');
  ensure(new Set([rule.receiptLineKey,rule.receiptOrderQuantity,rule.acceptedQuantity,rule.rejectedQuantity,rule.receivedQuantity,rule.remainingQuantity]).size===6,'receiptLink input and derived fields must be distinct');
  ensure(new Set([rule.orderQuantity,rule.receivedQuantity,rule.remainingQuantity]).size===3,'receiptLink order quantity and derived fields must be distinct');
  if(rule.orderSummary){only(rule.orderSummary,['received','remaining','progress'],'receiptLink orderSummary');const fields=Object.values(rule.orderSummary);ensure(fields.every(key=>identifier(key)&&orders.declaredFields?.includes(key)&&key!==rule.orderKey)&&new Set(fields).size===fields.length,'receiptLink summary fields must be distinct declared order fields');}
  if(rule.receiptSummary){only(rule.receiptSummary,['accepted','rejected'],'receiptLink receiptSummary');const fields=Object.values(rule.receiptSummary);ensure(fields.length&&fields.every(key=>identifier(key)&&data.declaredFields?.includes(key)&&key!==rule.receiptOrderKey&&instance.pages.filter(page=>page.dataset===receiptEntity).every(page=>page.config.identity!==key))&&new Set(fields).size===fields.length,'receiptLink receipt summary fields must be distinct declared receipt fields');for(const key of fields){const shown=instance.pages.filter(page=>page.dataset===receiptEntity).flatMap(page=>[...(page.config.groups||[]).flatMap(group=>group.fields),...(page.config.tables['main-table']?.columns||[])]).filter(field=>field.key===key);ensure(shown.length&&shown.every(field=>['number','money'].includes(field.type)),'receiptLink receipt summary must use numeric fields');}}
  for(const [dataset,source,fields] of [[rule.orderEntity,rule.orderDetails,[rule.orderQuantity,rule.receivedQuantity,rule.remainingQuantity]],[receiptEntity,rule.receiptDetails,[rule.receiptLineKey,rule.receiptOrderQuantity,rule.acceptedQuantity,rule.rejectedQuantity,rule.receivedQuantity,rule.remainingQuantity]]]){
   const pages=instance.pages.filter(page=>page.dataset===dataset&&page.config?.tabs?.some(tab=>(tab.source||tab.key)===source));ensure(pages.length,'receiptLink detail source must be displayed: '+dataset+'.'+source);
   for(const page of pages){const tab=page.config.tabs.find(tab=>(tab.source||tab.key)===source),columns=page.config.tables?.['detail-'+tab.key]?.columns||[];ensure(fields.every(key=>columns.some(column=>column.key===key)),'receiptLink fields must exist on every linked detail page: '+page.key);}
  }
  const initial=(dataset)=>dataset.records.map(row=>({...dataset.recordDefaults,...row,details:row.details||dataset.defaultDetails||{}})),orderRows=initial(orders),orderMap=new Map();
  const validQuantity=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0;
  for(const order of orderRows){const key=order[rule.orderKey];ensure(typeof key==='string'&&key.trim()&&!orderMap.has(key),'receiptLink initial order keys must be unique nonempty strings');orderMap.set(key,order);for(const line of order.details[rule.orderDetails]||[])ensure(validQuantity(line[rule.orderQuantity]),'receiptLink initial order quantity must be nonnegative');}
  for(const receipt of initial(data)){const order=orderMap.get(receipt[rule.receiptOrderKey]);ensure(order,'receiptLink initial source order does not exist: '+receipt.id);for(const line of receipt.details[rule.receiptDetails]||[]){ensure((order.details[rule.orderDetails]||[]).some(item=>item.id===line[rule.receiptLineKey]),'receiptLink initial line does not belong to its source order: '+line.id);ensure(validQuantity(line[rule.acceptedQuantity])&&validQuantity(line[rule.rejectedQuantity]),'receiptLink initial accepted/rejected quantity must be nonnegative: '+line.id);}}
  ensure(!receiptLinks.some(existing=>existing.orderEntity===rule.orderEntity),'Only one receiptLink per order dataset is supported');
  receiptLinks.push({receiptEntity,...structuredClone(rule)});
 }
 const metadata=JSON.parse(await fs.readFile(at('templates/source-metadata.json'),'utf8')),models=[];
 for(const p of instance.pages){
  only(p,['key','reviewPage','template','title','dataset','config','routes','requiredActions','saveNavigation','returnNavigation','cancelNavigation','businessDialogs','inlineAlerts'],'page');ensure(!['index','catalog','deliveryworkbenchhost'].includes(p.key.toLowerCase()),'Reserved page key');ensure(typeof p.title==='string'&&p.title.trim()&&typeof p.reviewPage==='string'&&p.reviewPage.trim(),'Page title and reviewPage required');ensure(capabilities.templates[p.template],'Unsupported template: '+p.template);ensure(Object.hasOwn(instance.datasets,p.dataset),'Missing dataset: '+p.dataset);
  ensure(Array.isArray(p.requiredActions)&&new Set(p.requiredActions).size===p.requiredActions.length,'requiredActions must be unique');for(const action of p.requiredActions)ensure(capabilities.templates[p.template].includes(action),'Unsupported action: '+action);
  validateBusinessDialogSpecs(p.businessDialogs,{page:p,validateField:field});
  validateInlineAlerts(p.inlineAlerts,{scope:'page'});
  // saveNavigation 是"保存成功后去哪"的行为声明（list/detail/stay）。它是模型字段，与 routes 的
  // 可达性正交：声明 list/detail 时目标路由必须存在（类型由下方统一路由核对兜住），否则模型期即拒。
  if(p.saveNavigation!=null){ensure(p.template==='DetailPageTinperTemplateEdit','saveNavigation belongs to the standard edit template: '+p.key);ensure(['list','detail','stay'].includes(p.saveNavigation),'saveNavigation must be list, detail or stay: '+p.key);if(p.saveNavigation==='list')ensure(p.routes.list,'saveNavigation=list requires routes.list: '+p.key);if(p.saveNavigation==='detail')ensure(p.routes.detail,'saveNavigation=detail requires routes.detail: '+p.key);}
  if(p.returnNavigation!=null){only(p.returnNavigation,['target','sourceQuote'],'returnNavigation');ensure(p.template==='DetailPageTinperTemplateEdit'&&p.returnNavigation.target==='list'&&p.routes?.list&&p.requiredActions.includes('return'),'returnNavigation=list requires an edit page, list route and return action: '+p.key);ensure(typeof p.returnNavigation.sourceQuote==='string'&&isDirectEditReturnQuote(p.returnNavigation.sourceQuote,p.reviewPage,instance.pages.filter(page=>page.template==='DetailPageTinperTemplateEdit').map(page=>page.reviewPage),navigationListTitle(instance,p)),'returnNavigation requires a direct return-to-list sentence: '+p.key);}
  if(p.cancelNavigation!=null){only(p.cancelNavigation,['target','sourceQuote'],'cancelNavigation');ensure(p.template==='DetailPageTinperTemplateEdit'&&p.cancelNavigation.target==='list'&&p.routes?.list&&p.requiredActions.includes('cancel'),'cancelNavigation=list requires edit, list route and cancel');ensure(typeof p.cancelNavigation.sourceQuote==='string'&&isDirectEditCancelQuote(p.cancelNavigation.sourceQuote,p.reviewPage,instance.pages.filter(page=>page.template==='DetailPageTinperTemplateEdit').map(page=>page.reviewPage),navigationListTitle(instance,p)),'cancelNavigation requires direct cancel-to-list quote');}
  if(p.template==='StandardDashboardTinperTemplate'){
    assertDashboardShell(instance);
    ensure(instance.pages.every(page=>page.template===p.template),'Dashboard requires a dashboard-only delivery');
    only(p.config,['dashboard'],'dashboard config');ensure(!Object.keys(p.routes).length,'Dashboard does not support document routes');
    const dashboard=prepareDashboard(p.config.dashboard,instance.datasets,p.requiredActions);
    const meta=metadata[p.template]?.meta;ensure(meta?.pageRole==='reference-template','Dashboard metadata missing');
    models.push({key:p.key,templateKey:p.template,title:p.title,dataset:p.dataset,kind:'dashboard',layout:'content',category:'1.5、数据看板模板',serviceKey:p.key,serviceTitle:p.title,entryRole:'service',dashboard,businessProduction:true,groups:[],queryFields:[],tables:{},tabs:[],routes:{},requiredActions:p.requiredActions,meta:{...meta,pageRole:'business-instance',previewAudience:'user-preview',sourceTemplate:p.template}});
    continue;
  }
  only(p.config,['groups','groupColumns','queryFields','tables','tabs','defaults','recordDefaults','identity','statusField','toolbar','tree','workbenchHome','linkNavigationRequired','editAppearance','documentSupport','treeRecord'],'config');const c=p.config;unique(c.groups,'key','groups');unique(c.queryFields,'key','queryFields');unique(c.tabs,'key','tabs');ensure(object(c.tables),'Explicit tables required');if(c.linkNavigationRequired!=null)ensure(listTemplates.has(p.template)&&typeof c.linkNavigationRequired==='boolean','linkNavigationRequired must be a boolean on a list page');
  const home=p.template==='StandardWorkbenchTinperTemplate',list=listTemplates.has(p.template),expectedTables=new Set(list?['main-table']:c.tabs.map(tab=>'detail-'+tab.key));
  for(const dialog of p.businessDialogs||[]){
   ensure(instance.shellException?.kind!=='composition','Business dialogs currently require an independent standard list');
   ensure(dialog.fields.every(field=>instance.datasets[p.dataset].declaredFields?.includes(field.key)),'Business dialog fields must belong to their declared dataset');
   validateDocumentBackfillScope(dialog.fields,ensure);
   if(dialog.submit.action==='create')ensure(dialog.fields.some(field=>field.key===c.identity&&field.type==='text'&&!field.control&&!field.options&&!field.readonly&&!field.disabled),'Create dialog needs its writable text record identity');
  }
  const documentPage=browseTemplates.has(p.template)||p.template==='DetailPageTinperTemplateEdit';
  if(Object.hasOwn(c,'documentSupport')){ensure(documentPage,'documentSupport requires a document page');validateDocumentSupport(c.documentSupport);}
  if(Object.hasOwn(c,'editAppearance'))ensure(documentPage,'editAppearance belongs to a document detail/edit/flow/switch page');
  const editAppearance=documentPage?validateDocumentEditAppearanceShape(c.editAppearance,{where:p.key+'.config.editAppearance'}):undefined;
  ensure(list?!c.groups.length&&!c.tabs.length:!c.queryFields.length,list?'Standard list does not render form groups or detail tabs':'Standard detail does not render query fields');
  ensure(Object.keys(c.tables).every(key=>expectedTables.has(key)),'Table is not attached to this page template');
  if(p.template==='DetailPageFlowTinperTemplate')ensure(new Set([...c.groups,...c.tabs].map(x=>x.key)).size===c.groups.length+c.tabs.length,'Flow anchor keys must be unique across groups and tables');
  if(p.template==='ApiSupportPublish')validateTreeList(c.tree,{page:p,dataset:instance.datasets[p.dataset]});
  else ensure(!c.tree,'Tree configuration requires ApiSupportPublish');
  if(home){only(c,['groups','queryFields','tables','tabs','identity','workbenchHome'],'workbench config');ensure(c.identity==='id','Workbench identity must use the id placeholder');const homeData=instance.datasets[p.dataset];ensure(!homeData.records.length&&!Object.keys(homeData.recordDefaults||{}).length&&!Object.keys(homeData.emptyDetails||{}).length&&!Object.keys(homeData.defaultDetails||{}).length&&!homeData.audit?.length,'Workbench display data must use workbenchHome, not dataset records/defaults/audit');ensure(instance.entry===p.key&&(instance.frame||'workbench')==='workbench','Workbench must own the entry frame');ensure(!c.groups.length&&!c.queryFields.length&&!c.tabs.length&&!Object.keys(c.tables).length,'Workbench uses workbenchHome, not record form/table configuration');ensure(c.workbenchHome,'Explicit workbenchHome required');}else ensure(!c.workbenchHome,'workbenchHome requires StandardWorkbenchTinperTemplate');
  const fields=[];for(const g of c.groups){only(g,['key','title','expanded','fields','columns'],'group');ensure(typeof g.title==='string','Group title required');if(g.columns!=null)ensure(documentPage&&Number.isInteger(g.columns)&&g.columns>=1&&g.columns<=4,'Group columns must be 1..4 on a document page');if('expanded'in g)ensure(typeof g.expanded==='boolean','expanded must be boolean');unique(g.fields,'key','group fields');g.fields.forEach(f=>{field(f,'form field');fields.push(f);});}ensure(new Set(fields.map(f=>f.key)).size===fields.length,'Duplicate form field');validateDocumentBackfillScope(fields,ensure);ensure(fields.every(f=>f.key!=='id'||f.readonly),'Record id must be readonly');
  if(c.groupColumns!=null){ensure(documentPage&&object(c.groupColumns),'groupColumns requires a document page and object');for(const [title,columns]of Object.entries(c.groupColumns)){const groups=c.groups.filter(group=>group.title===title);ensure(groups.length===1,'groupColumns must name one existing group: '+title);ensure(Number.isInteger(columns)&&columns>=1&&columns<=4,'groupColumns values must be 1..4');ensure(groups[0].columns==null||groups[0].columns===columns,'Conflicting group columns: '+title);}}
  if(c.treeRecord)validateTreeRecord(c.treeRecord,p,instance.datasets[p.dataset]);else if(!c.tree?.maintenance)ensure(!p.requiredActions.some(action=>['create-sibling','create-child','toggle-status','view-log'].includes(action))&&!(p.template==='DetailPageTinperTemplateEdit'&&p.requiredActions.includes('delete')),'Tree record actions require treeRecord configuration');
  const formLinks=fields.filter(f=>f.linkTarget!=null);for(const f of formLinks)ensure(p.template==='DetailPageTinperTemplate'&&f.readonly===true&&f.linkTarget?.relation==='foreign-key','Form links require a readonly standard detail foreign key: '+p.key+'.'+f.key);
  for(const q of c.queryFields){
    only(q,['key','label','type','filterKeys','options','separator','allLabel','placeholder','trimQuery','statusMatchers','control','reference','referenceObject','referenceScenario','optionSource','source','sourceRef'],'query field');
    if(q.referenceScenario!==undefined)validateDocumentFieldConfig(q,ensure);
    const reference=q.control==='reference';
    ensure(typeof q.label==='string'&&q.label.trim()&&(reference?['text','select',undefined]:['text','dateRange',undefined]).includes(q.type),'Unsupported query field');
    if(reference){
      ensure(object(q.reference),'Reference query requires an explicit reference configuration');
      validateDocumentFieldConfig(q,ensure);
      ensure(flattenDocumentOptions(q.options).every(option=>typeof option==='string'||object(option)&&typeof option.label==='string'&&option.label.trim()),'Reference query options require explicit labels');
      ensure(!['filterKeys','statusMatchers','trimQuery','allLabel','separator'].some(key=>Object.hasOwn(q,key)),'Reference query uses stable IDs, not text/status matching options');
      ensure(instance.datasets[p.dataset].declaredFields?.includes(q.key)||datasetRecordShape(instance,p.dataset).fields.some(field=>field.key===q.key),'Reference query must name a declared record field: '+q.key);
    }else{
      ensure(!['control','reference','referenceObject','optionSource','source','sourceRef'].some(key=>Object.hasOwn(q,key)),'Query reference semantics require control=reference');
      if('trimQuery'in q)ensure(typeof q.trimQuery==='boolean','trimQuery must be boolean');
      if(q.filterKeys)ensure(Array.isArray(q.filterKeys)&&q.filterKeys.every(identifier),'Invalid filterKeys');
      if(q.statusMatchers){ensure(object(q.statusMatchers),'statusMatchers must be an object');for(const list of Object.values(q.statusMatchers))ensure(Array.isArray(list)&&list.every(rule=>object(rule)&&identifier(rule.field)&&scalar(rule.equals)),'Invalid status matcher');}
      if('options'in q)field({key:q.key,label:q.label,options:q.options},'query options');
    }
  }
  const queryKindCounts=new Map();for(const q of c.queryFields){
    if(q.control==='reference')continue;
    const kind=q.type==='dateRange'?'date':q.options?'options':'text',count=(queryKindCounts.get(kind)||0)+1;
    ensure(count<=3,'Standard query supports up to three independent fields of each kind: '+kind+' (received '+count+')');queryKindCounts.set(kind,count);
    if('filterKeys'in q)ensure(kind==='text'&&Array.isArray(q.filterKeys)&&q.filterKeys.length>0,'filterKeys requires a non-empty text-query field list');
    if(q.type==='dateRange')ensure(!q.options&&!q.statusMatchers,'Date query cannot also declare options or statusMatchers');
    if('statusMatchers'in q){ensure(q.options&&object(q.statusMatchers),'statusMatchers requires query options');const values=q.options.map(optionValue);ensure(Object.keys(q.statusMatchers).every(key=>values.includes(key))&&values.every(key=>Object.hasOwn(q.statusMatchers,key)&&Array.isArray(q.statusMatchers[key])&&q.statusMatchers[key].length>0),'statusMatchers must cover exactly the declared options');for(const rules of Object.values(q.statusMatchers))for(const rule of rules){only(rule,['field','equals'],'status matcher');ensure(Object.hasOwn(rule,'equals'),'status matcher requires equals');}}
  }
  for(const[key,t]of Object.entries(c.tables)){ensure(identifier(key),'Invalid table key');only(t,['columns','pageSize','scrollWidth','rowActions','defaultRow'],'table');unique(t.columns,'key','columns');for(const col of t.columns){only(col,['key','label','type','width','sum','align','required','editable','editorType','options','cardIndex','cardTitle','statusColors','linkTarget','min','exclusiveMin','minimumSourceQuote','formula','visibleWhen',...DOCUMENT_FIELD_PROPS],'column');validateDocumentFieldConfig(col,ensure);ensure(list||(col.type!=='checkbox'&&col.editorType!=='checkbox')||col.editable===false||col.readonly===true,'Editable detail checkbox columns are not supported');if(col.formula||col.visibleWhen)ensure(!list&&key.startsWith('detail-'),'Formula and conditional visibility limited to detail columns');if(col.formula?.op==='case-sum'&&p.template==='DetailPageTinperTemplateEdit')ensure(col.editable===true&&!col.readonly,'Conditional sum target needs its declared manual editing branch');if(col.min!=null||col.exclusiveMin!=null||col.minimumSourceQuote!=null)checkDetailMinimum(p,key,col,source,parsedInput);if(col.statusColors!=null){ensure(object(col.statusColors)&&Object.keys(col.statusColors).length,'statusColors must be a non-empty object');for(const[value,tone]of Object.entries(col.statusColors)){ensure(String(value).trim()&&String(value)!=='__proto__','statusColors needs a non-empty status value');ensure(['blue','success','warning','invalid'].includes(tone),`statusColors.${value} must be one of blue/success/warning/invalid, the tones the status tag styles`);}}ensure(typeof col.label==='string'&&Number.isFinite(col.width)&&col.width>0,'Column label/width required');ensure((list?COLUMN_TYPES:DETAIL_COLUMN_TYPES).includes(col.type||'text'),'Unsupported column type');if(col.linkTarget!=null)ensure(list&&key==='main-table'&&col.type==='link','linkTarget belongs to a list link column');ensure(['input','select',undefined].includes(col.editorType),'Unsupported column editor');for(const flag of ['sum','required','editable'])if(flag in col)ensure(typeof col[flag]==='boolean','Invalid column flag: '+col.key);if(col.cardIndex!=null)ensure(Number.isInteger(col.cardIndex)&&col.cardIndex>=0,'Invalid cardIndex');if('options'in col)field({key:col.key,label:col.label,type:['number','money'].includes(col.type)?'number':col.type==='date'?'date':'text',options:col.options,...Object.fromEntries(DOCUMENT_FIELD_PROPS.filter(key=>col[key]!=null).map(key=>[key,col[key]]))},'column options');}if(t.columns.some(col=>col.formula||col.visibleWhen)){if(t.columns.some(col=>col.visibleWhen||['sum','case-sum'].includes(col.formula?.op)))ensure(instance.shellException?.kind!=='composition'&&['DetailPageTinperTemplate','DetailPageTinperTemplateEdit'].includes(p.template),'Detail rules require standard PC document pages');const source=detailRuleSource(t.columns);validateDetailColumnRules({columns:t.columns,headerFields:fields,source,where:p.key+'.'+key,pocPreview});}validateDocumentBackfillScope(t.columns,ensure);if(t.defaultRow)record(t.defaultRow,'default row',false,t.columns);if(t.pageSize!=null){ensure(Number.isInteger(t.pageSize)&&t.pageSize>0,'Invalid pageSize');ensure(list,'pageSize is only supported for list tables; native detail tables do not paginate');}if(t.scrollWidth!=null)ensure(Number.isFinite(t.scrollWidth)&&t.scrollWidth>0,'Invalid scrollWidth');if(t.rowActions){unique(t.rowActions,'key','row actions');for(const a of t.rowActions){only(a,['key','text'],'row action');ensure(['detail','edit','copy','delete'].includes(a.key)&&typeof a.text==='string','Unsupported row action');}}}
  for(const tab of c.tabs){
   only(tab,['key','label','source','scrollX','relatedRecords'],'tab');ensure(typeof tab.label==='string'&&c.tables['detail-'+tab.key],'Missing detail table');ensure(!tab.source||identifier(tab.source),'Invalid detail source');if(tab.scrollX!=null)ensure(Number.isFinite(tab.scrollX)&&tab.scrollX>0,'Invalid detail width');
   if(tab.relatedRecords){
    const relation=tab.relatedRecords,data=instance.datasets[relation.entity],destination=instance.pages.find(page=>page.key===relation.page),columns=c.tables['detail-'+tab.key].columns;
    only(relation,['entity','sourceKey','targetKey','page','identity','sourceQuote'],'relatedRecords');
    ensure(p.template==='DetailPageTinperTemplate'&&instance.shellException?.kind!=='composition','relatedRecords requires a standard detail page');
    ensure(['entity','sourceKey','targetKey','page','identity'].every(key=>identifier(relation[key]))&&typeof relation.sourceQuote==='string'&&relation.sourceQuote.trim(),'relatedRecords requires explicit keys and sourceQuote');
    ensure(receiptLinks.some(rule=>rule.orderEntity===p.dataset&&rule.receiptEntity===relation.entity&&rule.orderKey===relation.sourceKey&&rule.receiptOrderKey===relation.targetKey),'relatedRecords must match the declared receiptLink');
    ensure(destination?.dataset===relation.entity&&destination.template==='DetailPageTinperTemplate'&&destination.config.identity===relation.identity,'relatedRecords requires the receipt detail page and identity');
    ensure(data?.declaredFields?.includes(relation.identity)&&columns.some(column=>column.key===relation.identity&&column.type==='link')&&columns.every(column=>data.declaredFields.includes(column.key)&&!column.formula&&column.editable!==true&&(column.type!=='link'||column.key===relation.identity)),'relatedRecords columns must be readonly receipt fields, with its identity link');
    ensure(c.tabs.every(other=>other===tab||(other.source||other.key)!==(tab.source||tab.key))&&![instance.datasets[p.dataset].defaultDetails,instance.datasets[p.dataset].emptyDetails,...instance.datasets[p.dataset].records.map(row=>row.details)].some(details=>Object.hasOwn(details||{},tab.source||tab.key)),'relatedRecords source must not shadow stored detail rows or another tab');
    const identities=data.records.map(row=>row[relation.identity]);ensure(identities.every(value=>typeof value==='string'&&value.trim())&&new Set(identities).size===identities.length,'relatedRecords identities must be unique');
   }
  }
  if(c.recordDefaults)record(c.recordDefaults,'recordDefaults',false,datasetRecordShape(instance,p.dataset).fields);if(c.defaults){ensure(object(c.defaults),'defaults must be an object');for(const[k,v]of Object.entries(c.defaults)){const q=c.queryFields.find(f=>f.key===k);ensure(q,'Unknown query default: '+k);ensure(scalar(v)||Array.isArray(v)&&v.every(scalar),'Invalid query default');if(q.control==='reference'){validateDocumentControlValue(q,v,(ok,message)=>ensure(ok,message+': query default '+k));continue;}if(q.type==='dateRange'){ensure(Array.isArray(v)&&v.length===2&&v.every(x=>typeof x==='string'&&(x===''||validDate(x)&&Number(x.slice(0,4))>0)),'Date range default requires valid YYYY-MM-DD bounds');ensure(!v[0]||!v[1]||v[0]<=v[1],'Date range default must be ordered');}if(q.options)ensure(Array.isArray(v)&&v.every(x=>q.options.some(o=>(typeof o==='string'?o:o.value)===x)),'Unknown selected query option');}}ensure(identifier(c.identity),'Explicit identity field required');if(c.statusField)ensure(identifier(c.statusField),'Invalid statusField');
  if(c.toolbar){only(c.toolbar,['createLabel','createItems','actionGroups','danger','actions'],'toolbar');ensure(typeof c.toolbar.createLabel==='string','createLabel required');ensure(!c.toolbar.actionGroups?.length&&!c.toolbar.danger,'Business toolbar declares actions by name, not by label groups');
      if(c.toolbar.createItems!=null){ensure(Array.isArray(c.toolbar.createItems)&&c.toolbar.createItems.length>0,'createItems must be a non-empty array');const itemKeys=[];for(const item of c.toolbar.createItems){if(typeof item==='string'){ensure(item.trim(),'createItems strings must be non-empty');itemKeys.push(item);}else{only(item,['key','label','origin','confirmedBy'],'create item');ensure(identifier(item.key)&&typeof item.label==='string'&&item.label.trim(),'create item key/label required');ensure(item.origin==null||['requirement','user-confirmed','clarification-pending'].includes(item.origin),'create item origin must be "requirement", "user-confirmed" or "clarification-pending": '+item.key);ensure(item.origin!=='user-confirmed'||typeof item.confirmedBy==='string'&&item.confirmedBy.trim(),'create item origin:"user-confirmed" requires confirmedBy naming a plan.userConfirmations id: '+item.key);itemKeys.push(item.key);}}ensure(new Set(itemKeys).size===itemKeys.length,'createItems keys must be unique');}
      if(c.toolbar.actions){ensure(Array.isArray(c.toolbar.actions)&&new Set(c.toolbar.actions).size===c.toolbar.actions.length,'toolbar.actions must be unique');
        for(const a of c.toolbar.actions){ensure(toolbarActions().includes(a)||c.tree?.maintenance&&c.tree.actions?.some(action=>action.key===a),`Unsupported toolbar action: ${a}`);ensure(p.requiredActions.includes(a),`Toolbar action not declared in page actions: ${a}`);}};}
  const dataset=instance.datasets[p.dataset],rows=dataset.records.map(row=>({...dataset.recordDefaults,...row})),defaults={...dataset.recordDefaults,...c.recordDefaults};
  for(const f of [...fields,...(p.businessDialogs||[]).flatMap(dialog=>dialog.fields)]){const field=c.treeRecord?.fields.parent===f.key?{...f,options:treeRecordReferenceOptions(rows,c.treeRecord)}:f;for(const row of [defaults,...rows])fieldValue(field,row[f.key],p.key+'.'+f.key,true);}
  const incoming=instance.pages.filter(source=>source.routes?.edit===p.key),creates=p.requiredActions.some(action=>['create','save-next'].includes(action))||incoming.some(source=>source.requiredActions?.includes('create'))||(instance.entry===p.key&&p.template==='DetailPageTinperTemplateEdit'),generates=creates||p.requiredActions.includes('copy')||incoming.some(source=>source.requiredActions?.includes('copy'));
  if(generates){const identity=fields.find(f=>f.key===c.identity);if(identity)ensure(['text','textarea',undefined].includes(identity.type)&&!identity.options,'Generated identity must be plain text: '+p.key+'.'+c.identity);}
  for(const f of fields.filter(f=>f.required&&(f.readonly||f.disabled))){
    const automaticAudit=c.treeRecord&&['createdBy','createdAt','modifiedBy','modifiedAt'].some(role=>c.treeRecord.fields[role]===f.key);const fixedRows=[...rows,...(creates&&!automaticAudit&&!['id',c.identity].includes(f.key)?[defaults]:[])];
    for(const row of fixedRows){ensure(row[f.key]!=null&&String(row[f.key]).trim()!=='','Required fixed field has no value/default: '+p.key+'.'+f.key);if(f.min!=null)ensure(row[f.key]>=f.min,'Required fixed field is below minimum: '+p.key+'.'+f.key);}
  }
  for(const[key,t]of Object.entries(c.tables)){
    ensure(list||!t.rowActions?.length,'Detail table rowActions are not rendered; use declared row toolbar actions');
    if(list)ensure(!t.columns.some(col=>col.editable===true),'Inline editing is not supported by the standard list');
    const tab=c.tabs.find(tab=>'detail-'+tab.key===key),source=tab?.source||tab?.key;
    const sameSourceColumns=tab&&!tab.relatedRecords?datasetRecordShape(instance,p.dataset).details[source]||[]:[];
    const values=tab?.relatedRecords?instance.datasets[tab.relatedRecords.entity].records:key==='main-table'?rows:source?[...rows.flatMap(row=>(row.details||dataset.defaultDetails||{})[source]||[]),...(dataset.defaultDetails?.[source]||[]),...(dataset.emptyDetails?.[source]||[])]:[];
    const formulaKeys=new Set(t.columns.flatMap(col=>col.formula?[col.key,...detailFormulaOperands(col.formula)]:[]));
    for(const row of [...values,t.defaultRow||{}])for(const col of t.columns){const value=row[col.key];if(formulaKeys.has(col.key)&&value!=null&&value!==''){ensure(typeof value==='string'||Number.isSafeInteger(value),'Formula values require exact decimal strings or safe integers');exactDecimalProduct(String(value),'1',col.formula?col.formula.scale:12);}else {
      const bounded = col.editable === false && col.min === 0;
      const bounds=sameSourceColumns.filter(field=>field.key===col.key&&field.type==='number'&&field.editable===false&&field.min===0);
      if (bounds.length && ['number','money'].includes(col.type) && !col.control && !col.protectedDisplay && typeof value === 'string' && value !== '') {
        ensure(bounds.every(field=>validNonnegativeDecimalString(value,field.precision)), 'Invalid read-only nonnegative decimal: '+p.key+'.'+key+'.'+col.key);
        if(col.options)ensure(col.options.some(option=>optionValue(option)===value),'Unknown field option: '+p.key+'.'+key+'.'+col.key);
      } else {
        fieldValue(col,value,p.key+'.'+key+'.'+col.key);
        if (bounded && value != null && value !== '') ensure(value >= 0, 'Read-only detail value below minimum: '+p.key+'.'+key+'.'+col.key);
      }
    }}
  }
  if(p.template==='StandardListTinperTemplate')for(const column of c.tables['main-table']?.columns||[])validateStandardListSummaryColumn(column,{identity:c.identity,ensure});
  const links=list?(c.tables['main-table']?.columns||[]).filter(column=>column.type==='link'):formLinks;
  if(list){
    ensure(c.tables['main-table'],'List requires main-table');
    const rowActions=c.tables['main-table'].rowActions||[];
    const foreignLinks=links.filter(column=>column.linkTarget?.relation==='foreign-key');
    if(c.linkNavigationRequired)ensure(links.length&&p.requiredActions.includes('browse')&&(p.routes?.detail||foreignLinks.length),'List link requires declared browse and detail route: '+p.key);
    for(const action of ['browse','edit','copy','delete'])if(p.requiredActions.includes(action))ensure(rowActions.some(a=>a.key===(action==='browse'?'detail':action))||(action==='browse'&&foreignLinks.length&&!p.routes?.detail),'Required row action missing: '+action);
    for(const action of rowActions)ensure(p.requiredActions.includes(action.key==='detail'?'browse':action.key),'Row action is not declared: '+action.key);
  }
  else if(!home)ensure(fields.length>0,'Detail requires fields');
    for(const column of links){
      if(!c.linkNavigationRequired&&column.linkTarget==null)continue;
      const target=column.linkTarget;ensure(object(target),'Link target entity and original sourceQuote required: '+p.key+'.'+column.key);
      only(target,['entity','page','relation','sourceKey','targetKey','sourceQuote','sourceKeySourceQuote','targetKeySourceQuote','targetLabelKey','targetLabelSourceQuote','fixedDefaultSourceQuote'],'column linkTarget');
      ensure(p.requiredActions.includes('browse'),'Link target requires browse: '+p.key+'.'+column.key);
      ensure(typeof target.sourceQuote==='string'&&target.sourceQuote.trim(),'Link target original sourceQuote required: '+p.key+'.'+column.key);
      if(target.relation==='same-record'){
        ensure(p.routes?.detail&&target.page===p.routes.detail&&target.entity===p.dataset&&target.sourceKey==null&&target.targetKey==null&&target.sourceKeySourceQuote==null&&target.targetKeySourceQuote==null&&target.targetLabelKey==null&&target.targetLabelSourceQuote==null&&target.fixedDefaultSourceQuote==null,'Link target must match detail route and same-record relation: '+p.key+'.'+column.key);
      }else{
        ensure(target.relation==='foreign-key'&&target.entity!==p.dataset,'Unsupported link relation: '+p.key+'.'+column.key);
        ensure(identifier(target.sourceKey)&&typeof target.sourceKeySourceQuote==='string'&&target.sourceKeySourceQuote.trim(),'foreign-key sourceKey and sourceKeySourceQuote required: '+p.key+'.'+column.key);
        ensure((pocPreview===true&&target.targetKeySourceQuote==null)||(typeof target.targetKeySourceQuote==='string'&&target.targetKeySourceQuote.trim()),'foreign-key targetKeySourceQuote required: '+p.key+'.'+column.key);
        ensure(instance.shellException?.kind!=='composition','跨实体链接暂不支持组合布局: '+p.key+'.'+column.key);
        const destination=instance.pages.find(page=>page.key===target.page),targetData=instance.datasets[target.entity];
        ensure(destination&&destination.dataset===target.entity&&browseTemplates.has(destination.template)&&targetData&&identifier(target.targetKey)&&destination.config?.identity===target.targetKey,'foreign-key requires target detail page and its unique identity as targetKey: '+p.key+'.'+column.key);
        ensure(dataset.declaredFields?.includes(target.sourceKey)&&targetData.declaredFields?.includes(target.targetKey),'foreign-key source and target keys must be declared in their datasets: '+p.key+'.'+column.key);ensure(typeof targetData.declaredFieldLabels?.[target.targetKey]==='string'&&targetData.declaredFieldLabels[target.targetKey].trim(),'foreign-key target key label is required: '+p.key+'.'+column.key);
        if(target.targetLabelKey!=null||target.targetLabelSourceQuote!=null){ensure(identifier(target.targetLabelKey)&&targetData.declaredFields?.includes(target.targetLabelKey)&&typeof target.targetLabelSourceQuote==='string'&&target.targetLabelSourceQuote.trim(),'foreign-key target display field and source quote required: '+p.key+'.'+column.key);}
        const keys=targetData.records.map(item=>item[target.targetKey]);ensure(keys.every(value=>typeof value==='string'&&value.trim())&&new Set(keys).size===keys.length,'foreign-key target identity must be unique nonempty strings: '+target.entity+'.'+target.targetKey);
        for(const row of rows){const value=row[target.sourceKey];if(value==null||value==='')continue;ensure(typeof value==='string'&&value.trim(),'foreign-key source must be a nonempty string: '+p.key+'.'+column.key);const matches=targetData.records.filter(item=>item[target.targetKey]===value);ensure(matches.length===1,'foreign-key reference missing or not unique: '+p.key+'.'+column.key+' = '+value);if(target.targetLabelKey)ensure(typeof matches[0][target.targetLabelKey]==='string'&&matches[0][target.targetLabelKey].trim()&&row[column.key]===matches[0][target.targetLabelKey],'foreign-key display value must match its target: '+p.key+'.'+column.key);}
      }
    }
  if(p.requiredActions.some(a=>['add-row','insert-row','delete-row'].includes(a)))ensure(c.tabs.length>0,'Detail row actions require tabs');
  const base=JSON.parse(await fs.readFile(at('templates',p.template,'model.json'),'utf8'));ensure(base.meta.pageRole===metadata[p.template]?.meta.pageRole,'Template source metadata mismatch');
  const model={...base,...structuredClone(c),defaults:structuredClone(c.defaults||{}),...(documentPage?{editAppearance}:{}),...(instance.datasets[p.dataset].editStatePolicy?{editStatePolicy:structuredClone(instance.datasets[p.dataset].editStatePolicy)}:{}),key:p.key,templateKey:p.template,title:p.title,dataset:p.dataset,serviceKey:p.dataset,serviceTitle:instance.businessObjects?.[p.dataset]?.name||'',entryRole:home?'home':list?'list':p.template==='DetailPageTinperTemplateEdit'?'edit':'detail',businessProduction:true,statusField:c.statusField||c.treeRecord?.fields.status||null,requiredActions:p.requiredActions,...(p.inlineAlerts?{inlineAlerts:structuredClone(p.inlineAlerts)}:{}),...(p.businessDialogs?{businessDialogs:structuredClone(p.businessDialogs)}:{}),...(p.template==='StandardListTinperTemplate'?{sourceList:true}:{}),...(p.saveNavigation?{saveNavigation:p.saveNavigation}:{}),...(p.returnNavigation?{returnNavigation:p.returnNavigation.target}:{}),...(p.cancelNavigation?{cancelNavigation:p.cancelNavigation.target}:{}),meta:{...base.meta,pageRole:'business-instance',previewAudience:'user-preview',sourceTemplate:p.template},routes:{},schemes:[{id:'default',name:'默认方案',values:c.defaults||{}}],navigation:[],recordDefaults:{...instance.datasets[p.dataset].recordDefaults,...c.recordDefaults},toolbar:toolbarFor(p,c)};
  if(p.template==='StandardListTinperTemplate')model.tables['main-table'].columns=standardListSummaryColumns(model.tables['main-table'].columns,{identity:model.identity});
  if(model.groupColumns)for(const group of model.groups)if(Object.hasOwn(model.groupColumns,group.title))group.columns=model.groupColumns[group.title];
  if(model.treeRecord){const parent=model.groups.flatMap(group=>group.fields).find(field=>field.key===model.treeRecord.fields.parent);parent.options=treeRecordReferenceOptions(rows,model.treeRecord);}
  if(model.sourceList)model.tables['main-table'].columns=model.tables['main-table'].columns.map((column,i)=>({...column,cardIndex:column.cardIndex??(column.key===model.identity?1:column.key===model.statusField?0:column.type==='image'?2:i+3),...(['money','status','attachment','image'].includes(column.type)?{cardRenderer:column.type}:{})}));
  if(!list)for(const table of Object.values(model.tables))table.pagination=false;
  if(model.sourceFlow){model.keyInfo=fields.filter(f=>f.key!==c.identity).slice(0,6).map(f=>({key:f.key,label:f.label}));for(const table of Object.values(model.tables)){table.selectable=false;table.sequence=false;}}
  if(p.template==='ApiSupportPublish'){model.datePresets=(base.datePresets||[]).map(({key,label})=>({key,label}));const flat=nodes=>nodes.flatMap(n=>[n,...flat(n.children||[])]);model.businessTree=projectTreeList(c.tree,{records:rows,identity:c.identity});model.treeSelected=c.tree.selected||model.businessTree.nodes[0]?.id;model.treeExpanded=c.tree.expanded||flat(model.businessTree.nodes).filter(n=>n.children?.length).map(n=>n.id);model.treeSearchPlaceholder=c.tree.searchPlaceholder||'搜索分类';}
  if(home){model.workbenchHome=prepareWorkbenchHome(c.workbenchHome,p,instance);model.workbenchMenuMode='common';model.meta.previewFrameOwner='page';}
  const lifecycle=instance.datasets[p.dataset].lifecycle;
  // Absent unless the plan declares one, so a page without a lifecycle renders
  // exactly as it did before this feature existed.
  if(lifecycle)model.lifecycle=structuredClone(lifecycle);
  if(documentPage&&!c.documentSupport&&lifecycle){const support=planDocumentSupport('',{kind:model.kind,lifecycle});if(support)model.documentSupport=support;}
  model.audit=structuredClone(instance.datasets[p.dataset].audit||[]);
  delete model.sampleRecord;models.push(model);
 }
 // EXPERIMENTAL ONLY: all page models of the dataset receive identical rules.
 const experimentalRules=new Map();
 for(const page of instance.pages)for(const tab of page.config.tabs||[]){
  const table=page.config.tables['detail-'+tab.key],source=tab.source||tab.key;
  for(const col of table.columns.filter(c=>c.formula)){
   const id=page.dataset+'\0'+source+'\0'+col.key,rule={source,target:col.key,formula:col.formula};
   if(experimentalRules.has(id))ensure(canonical(experimentalRules.get(id))===canonical(rule),'Formula must match across pages');else experimentalRules.set(id,rule);
   for(const row of instance.datasets[page.dataset].records)for(const line of row.details?.[source]||[]){
    const result=computeDetailFormula(line,rule,row),target=line[col.key];
    if(result==='')ensure(target==null||target==='','Inactive or incomplete formula target must be blank');
    else{ensure(typeof target==='string'||Number.isSafeInteger(target),'Formula target must be an exact decimal string or safe integer');ensure(exactDecimalProduct(String(target),'1',col.formula.scale)===result,'Initial formula target inconsistent');}
   }
  }
 }
 const detailTotals={};
 for(const [dataset,data] of Object.entries(instance.datasets))if(data.detailTotal){
  const rule=data.detailTotal;only(rule,['source','amount','target','sourceQuote'],'detailTotal');
  ensure(['source','amount','target'].every(key=>identifier(rule[key]))&&typeof rule.sourceQuote==='string'&&rule.sourceQuote.trim(),'detailTotal requires explicit keys and sourceQuote');
  ensure(instance.shellException?.kind!=='composition'&&instance.pages.filter(page=>page.dataset===dataset).every(page=>['StandardListTinperTemplate','DetailPageTinperTemplate','DetailPageTinperTemplateEdit'].includes(page.template)),'detailTotal supports standard PC production only');
  ensure(data.declaredFields?.includes(rule.target)&&instance.pages.filter(page=>page.dataset===dataset).every(page=>page.config.identity!==rule.target),'detailTotal target must be a declared non-identity field');
  ensure(experimentalRules.get(dataset+'\0'+rule.source+'\0'+rule.amount)?.formula.scale===2,'detailTotal must sum an existing two-decimal formula amount');
  ensure(!receiptLinks.some(link=>link.orderEntity===dataset&&Object.values(link.orderSummary||{}).includes(rule.target)||link.receiptEntity===dataset&&Object.values(link.receiptSummary||{}).includes(rule.target)),'detailTotal must not overwrite receipt summaries');
  const fields=instance.pages.filter(page=>page.dataset===dataset).flatMap(page=>[...page.config.groups.flatMap(group=>group.fields),...(page.config.tables['main-table']?.columns||[])]).filter(field=>field.key===rule.target);
  ensure(fields.length&&fields.every(field=>['number','money'].includes(field.type)),'detailTotal target must display as a numeric field');
  detailTotals[dataset]=structuredClone(rule);
 }
 for(const model of models){model.detailTotals=structuredClone(detailTotals);const rule=detailTotals[model.dataset];if(rule)for(const group of model.groups||[])for(const field of group.fields)if(field.key===rule.target)field.readonly=true;
  const origins=instance.pages.flatMap(page=>(page.config.tabs||[]).filter(tab=>tab.relatedRecords?.entity===model.dataset).map(tab=>({page:page.key,tab:tab.key,entity:page.dataset,sourceKey:tab.relatedRecords.sourceKey,targetKey:tab.relatedRecords.targetKey})));if(origins.length)model.relatedRecordOrigins=origins;
 }
 // Conditions are shared data semantics, not per-page column customizations.
 const visibilityRules=new Map();
 for(const page of instance.pages)for(const tab of page.config.tabs||[]){const source=tab.source||tab.key;for(const col of page.config.tables['detail-'+tab.key].columns)if(col.visibleWhen){const id=page.dataset+'\0'+source+'\0'+col.key;if(visibilityRules.has(id))ensure(canonical(visibilityRules.get(id))===canonical(col.visibleWhen),'Visibility must match across pages');else visibilityRules.set(id,col.visibleWhen);}}
 for(const page of instance.pages)for(const tab of page.config.tabs||[]){const prefix=page.dataset+'\0'+(tab.source||tab.key)+'\0',columns=page.config.tables['detail-'+tab.key].columns;for(const[id,condition]of visibilityRules)if(id.startsWith(prefix))ensure(canonical(columns.find(col=>col.key===id.slice(prefix.length))?.visibleWhen)===canonical(condition),'Every page using the detail source must declare identical visibility');}
 // Refuse partially declared or dependent formula graphs across shared sources.
 for(const page of instance.pages)for(const tab of page.config.tabs||[]){
  const source=tab.source||tab.key,table=page.config.tables['detail-'+tab.key];
  const shared=[...experimentalRules.entries()].filter(([id])=>id.startsWith(page.dataset+'\0'+source+'\0')).map(([,rule])=>rule);
  for(const rule of shared){
   const column=table.columns.find(c=>c.key===rule.target);ensure(column?.formula&&canonical(column.formula)===canonical(rule.formula),'Every page using the detail source must declare the identical formula');
   ensure(detailFormulaOperands(rule.formula).every(key=>table.columns.some(c=>c.key===key)&&!shared.some(other=>other.target===key)),'Formula dependency or missing operand is unsupported');
  }
  if(shared.length){ensure(!Object.keys(table.defaultRow||{}).length,'Formula table default rows unsupported');for(const field of ['defaultDetails','emptyDetails'])ensure(!(instance.datasets[page.dataset][field]?.[source]||[]).length,'Formula detail defaults unsupported');}
 }
 for(const model of models){
  const rules=receiptLinks.filter(rule=>rule.orderEntity===model.dataset||rule.receiptEntity===model.dataset);
  if(!rules.length)continue;
  model.receiptLinks=structuredClone(rules);model.foreignTransaction=true;
  for(const rule of rules){
   const source=model.dataset===rule.orderEntity?rule.orderDetails:rule.receiptDetails,derived=[rule.receivedQuantity,rule.remainingQuantity,...(model.dataset===rule.receiptEntity?[rule.receiptOrderQuantity]:[])];
   for(const tab of model.tabs||[])if((tab.source||tab.key)===source)for(const column of model.tables['detail-'+tab.key].columns)if(derived.includes(column.key))column.editable=false;
   if(model.dataset===rule.orderEntity)for(const group of model.groups||[])for(const field of group.fields)if(Object.values(rule.orderSummary||{}).includes(field.key))field.readonly=true;
   if(model.dataset===rule.receiptEntity)for(const group of model.groups||[])for(const field of group.fields)if(Object.values(rule.receiptSummary||{}).includes(field.key))field.readonly=true;
  }
 }
 if(pocPreview===true)for(const model of models)for(const tab of model.tabs||[]){const table=model.tables['detail-'+tab.key],factors=new Set(table.columns.flatMap(column=>column.formula?.factors||[]));for(const column of table.columns)if(factors.has(column.key)&&column.min==null&&column.exclusiveMin==null)column.min=0;}
 for(const model of models)model.experimentalFormulaRules=[...experimentalRules.entries()].filter(([id])=>id.startsWith(model.dataset+'\0')).map(([,rule])=>structuredClone(rule));
 ensure(new Set(instance.pages.map(p=>p.reviewPage)).size===instance.pages.length,'Duplicate reviewPage');
 // All pages that write one protected dataset share the same delivery lock.
 const relationalDatasets=new Set(Object.entries(instance.datasets).filter(([,data])=>data.editStatePolicy).map(([name])=>name)),incomingRelations=new Map();
 for(const page of instance.pages)if(page.businessDialogs?.some(dialog=>dialog.cardPresentation==='inline'))relationalDatasets.add(page.dataset);
 for(const page of instance.pages)for(const column of linkFields(page)){const target=column.linkTarget;if(target?.relation==='foreign-key'){relationalDatasets.add(page.dataset);relationalDatasets.add(target.entity);const relations=incomingRelations.get(target.entity)||[];if(!relations.some(r=>r.sourceDataset===page.dataset&&r.sourceKey===target.sourceKey&&r.targetKey===target.targetKey))relations.push({sourceDataset:page.dataset,sourceKey:target.sourceKey,targetKey:target.targetKey});incomingRelations.set(target.entity,relations);}}
 for(const model of models){if(instance.datasets[model.dataset].businessKeyPolicy)model.businessKeyPolicy=structuredClone(instance.datasets[model.dataset].businessKeyPolicy);if(relationalDatasets.has(model.dataset)||model.businessKeyPolicy||model.treeRecord||model.businessTree?.maintenance)model.foreignTransaction=true;const incoming=incomingRelations.get(model.dataset);if(incoming?.length)model.foreignIncomingRelations=structuredClone(incoming);}
 // Resolve only same-dataset detail pages which explicitly point to this editor.
 for(const page of instance.pages.filter(item=>item.template==='DetailPageTinperTemplateEdit')){
  const model=models.find(item=>item.key===page.key),entries=instance.pages.filter(item=>item.dataset===page.dataset&&item.routes?.edit===page.key),origins=entries.filter(item=>browseTemplates.has(item.template));
  if(origins.length)model.detailReturnRoutes=Object.fromEntries(origins.map(item=>[item.key,item.key+'.html']));
  model.allowedRecordModes=['create','edit','copy'].filter(mode=>entries.some(item=>item.requiredActions.includes(mode))||page.requiredActions.includes(mode)||(mode==='create'&&(page.requiredActions.includes('save-next')||model.treeRecord&&page.requiredActions.some(action=>['create-sibling','create-child'].includes(action)))));
 }
 // Share the already declared editor capabilities with visible detail/edit actions.
 // A global button layout must not grant a new business creation permission.
 for(const page of instance.pages){
  const model=models.find(item=>item.key===page.key);
  const editor=page.template==='DetailPageTinperTemplateEdit'?model:models.find(item=>item.key===page.routes?.edit);
  const canSave=!!editor?.requiredActions?.some(action=>['save','save-next'].includes(action));
  const canCreate=canSave&&editor?.allowedRecordModes?.includes('create')===true;
  model.recordCreateAllowed=canCreate||hasBusinessDialog(page,'create')||!!(model.businessTree?.maintenance&&['create-sibling','create-child'].some(action=>hasBusinessDialog(page,action)));
  if(browseTemplates.has(page.template) && page.requiredActions.includes('edit')){
   const writable=field=>!field.readonly && !field.disabled;
   const writableHeader=editor?.groups.some(group=>group.fields.some(writable));
   const writableLines=editor?.tabs.some(tab=>!tab.relatedRecords && editor.tables['detail-'+tab.key].columns.some(col=>col.editable!==false && writable(col)));
   if(!canSave || !(writableHeader || writableLines))model.recordEditAllowed=false;
  }
  if(page.template==='DetailPageTinperTemplateEdit')model.editActionCapabilities={
   cancel:!!(model.treeRecord&&page.requiredActions.includes('cancel')||page.routes?.list||page.routes?.detail||Object.keys(model.detailReturnRoutes||{}).length),
   draft:canSave,save:canSave,saveNew:canCreate
  };
 }
 // Pass explicitly reviewed relationships to edit pages of the same dataset.
 for(const p of instance.pages){
  const model=models.find(item=>item.key===p.key),bindings=[];
  const formFields=(p.config.groups||[]).flatMap(group=>group.fields||[]);
  const canSave=(p.requiredActions||[]).some(action=>['save','save-next'].includes(action));
  const canCreate=canSave&&instance.pages.some(page=>page.dataset===p.dataset&&(page.requiredActions||[]).includes('create')&&page.routes?.edit===p.key);
  for(const list of instance.pages.filter(page=>page.dataset===p.dataset))for(const column of linkFields(list)){
   const target=column.linkTarget;if(target?.relation!=='foreign-key')continue;
   const display=formFields.find(field=>field.key===column.key),sourceField=formFields.find(field=>field.key===target.sourceKey);
   const writable=field=>field&&!field.readonly&&!field.disabled;
   const canEditAssociation=canSave&&(writable(display)||writable(sourceField));
   if(canCreate||canEditAssociation){
    ensure(target.targetLabelKey&&target.targetLabelSourceQuote,'跨实体新增或修改关联需要目标显示字段及原文依据：'+list.key+'.'+column.key+'；请声明 targetLabelKey 和 targetLabelSourceQuote，或将关联字段设为只读并取消新增关联承诺');
    const defaults={...instance.datasets[p.dataset].recordDefaults,...p.config.recordDefaults},rows=instance.datasets[target.entity].records.filter(row=>row[target.targetKey]===defaults[target.sourceKey]);
    const fixed=canCreate&&!canEditAssociation&&typeof target.fixedDefaultSourceQuote==='string'&&target.fixedDefaultSourceQuote.trim()&&typeof defaults[target.sourceKey]==='string'&&defaults[target.sourceKey].trim()&&typeof defaults[column.key]==='string'&&defaults[column.key].trim()&&rows.length===1&&rows[0][target.targetLabelKey]===defaults[column.key];
    ensure(writable(display)||fixed,'跨实体新增或修改关联需要可用的显示字段选择器；固定默认须明确声明并与目标记录一致：'+p.key+'.'+column.key);
   }
   const binding={displayKey:column.key,...target};const previous=bindings.find(item=>item.displayKey===binding.displayKey);
   if(previous)ensure(['entity','page','sourceKey','targetKey','targetLabelKey'].every(key=>previous[key]===binding[key]),'Conflicting foreign edit binding: '+p.key+'.'+column.key);else {ensure(!bindings.some(item=>(item.targetLabelKey||binding.targetLabelKey)&&(item.sourceKey===binding.sourceKey||item.displayKey===binding.sourceKey||item.sourceKey===binding.displayKey)),'Overlapping foreign edit bindings are not supported: '+p.key+'.'+column.key);ensure(binding.displayKey!==binding.sourceKey||!binding.targetLabelKey||binding.targetLabelKey===binding.targetKey,'A shared foreign source/display field must use the target key as its label: '+p.key+'.'+column.key);bindings.push(binding);}
  }
  if(bindings.length)model.foreignEditBindings=bindings;
 }
 const serviceEntries=workbenchServiceEntries(models);
 for(const model of models){const service=serviceEntries.find(item=>item.pageKeys.includes(model.key));if(service){model.serviceKey=service.key;model.serviceTitle=service.title;model.serviceEntryKey=service.entryKey;}}
 for(const p of instance.pages){only(p.routes,['list','detail','edit'],'routes');for(const[relation,key]of Object.entries(p.routes)){const target=instance.pages.find(x=>x.key===key);ensure(target,'Missing route: '+p.key+'.'+relation);ensure(target.dataset===p.dataset,'Routes must share dataset: '+p.key+'.'+relation+' -> '+target.key+'; 跨实体关联通过字段 linkTarget 的 relation=foreign-key 声明，不要把关联目标的 routes.list 指向来源实体列表；如需求明确要求跨实体返回，应如实登记未实现或澄清。');ensure(relation==='detail'?browseTemplates.has(target.template):relation==='list'?listTemplates.has(target.template):target.template==='DetailPageTinperTemplateEdit','Wrong route type: '+relation);}
  const required=new Set();for(const action of p.requiredActions){if(listTemplates.has(p.template)){if(action==='browse'&&(p.routes?.detail||!(p.config.tables?.['main-table']?.columns||[]).some(column=>column.linkTarget?.relation==='foreign-key')))required.add('detail');if(['create','edit','copy'].includes(action)&&!hasBusinessDialog(p,action))required.add('edit');}else{if(browseTemplates.has(p.template)&&['create','edit','copy'].includes(action))required.add('edit');if(['return','cancel'].includes(action)&&!(action==='cancel'&&p.config.treeRecord)){if(p.template==='DetailPageTinperTemplateEdit'&&!p.routes.list){const origins=instance.pages.filter(item=>browseTemplates.has(item.template)&&item.dataset===p.dataset&&item.routes?.edit===p.key);if(!p.routes.detail)ensure(origins.length===1,'Required same-entity return route missing or ambiguous: '+p.key);else required.add('detail');}else required.add('list');}}}for(const route of required)ensure(p.routes[route],'Required route missing: '+p.key+'.'+route);
  if(p.template==='ApiSupportPublish'&&p.routes.edit){const target=instance.pages.find(x=>x.key===p.routes.edit),field=target.config.groups.flatMap(g=>g.fields).find(f=>f.key===p.config.tree.field),flat=nodes=>nodes.flatMap(n=>[n.id,...flat(n.children||[])]),ids=flat(p.config.tree.nodes);ensure(field&&field.required&&(!field.type||['text','select'].includes(field.type))&&field.options&&field.options.every(option=>ids.includes(optionValue(option))),'Tree editor needs required text/select options matching tree nodes');}
  const model=models.find(m=>m.key===p.key);model.routes=Object.fromEntries(Object.entries(p.routes).map(([k,v])=>[k,v+'.html']));
  // The list can show only stored detail collections declared by an already
  // validated same-entity destination. Related-record tables belong to another
  // entity; they are not silently treated as this document's own line items.
  if(listTemplates.has(p.template)){
   if(model.businessDialogs?.some(dialog=>dialog.cardPresentation==='inline')){
    const detail=models.find(target=>target.key===p.routes.detail&&target.dataset===p.dataset);
    if(detail)model.cardDetailFields=detail.groups.flatMap(group=>group.fields);
   }
   model.listDetails=[];
   for(const targetKey of [p.routes.detail,p.routes.edit].filter(Boolean)){
    const target=models.find(item=>item.key===targetKey&&item.dataset===p.dataset);
    if(!target)continue;
    const declared=(target.tabs||[]).filter(tab=>!tab.relatedRecords).flatMap(tab=>{
     const table=target.tables?.['detail-'+tab.key];
     return table?.columns.length?[{key:tab.key,label:tab.label,source:tab.source||tab.key,sourcePage:target.key,columns:structuredClone(table.columns).map(column=>({...column,editable:false}))}]:[];
    });
    if(declared.length){model.listDetails=declared;break;}
   }
  }
  model.navigation=models.map(m=>({key:m.key,title:m.title,kind:m.kind,layout:m.layout,category:m.category,meta:m.meta,dataset:m.dataset,identity:m.identity,entryRole:m.entryRole,serviceKey:m.serviceKey,serviceTitle:m.serviceTitle,serviceEntryKey:m.serviceEntryKey}));
  if(p.template==='StandardWorkbenchTinperTemplate'){
   model.navigation=model.navigation.filter(m=>m.key!==p.key);
   model.workbenchServices=serviceEntries;
   const configured=model.workbenchHome.quickApps||[];
   model.workbenchHome={...model.workbenchHome,quickApps:serviceEntries.map(service=>{
    const selected=configured.find(app=>service.pageKeys.includes(app.target));
    return {...service.quickApp,...(selected?{iconAsset:selected.iconAsset,iconColor:selected.iconColor}:{}),title:service.title,target:service.entryKey};
   })};
   model.workbenchOpenPages=serviceEntries.filter(service=>['list','tree-list'].includes(models.find(item=>item.key===service.entryKey)?.kind)).map(service=>service.entryKey);
   model.workbenchLazyOpenPages=true;
  }
 }
 const datasets=structuredClone(instance.datasets);
 // Storage validation uses the dataset's declared controls, including fields
 // hidden on the current list and row-scoped controls on its detail pages.
 const arrayFields=fields=>[...new Map(fields.filter(field=>documentFieldAllowsArray(field)||field.protectedDisplay).map(field=>{
  const projected=Object.fromEntries(['key','label','control','reference','referenceObject','temporal','options','protectedDisplay'].filter(key=>field[key]!=null).map(key=>[key,structuredClone(field[key])]));
  return [canonical(projected),projected];
 })).values()];
 for(const [name,data] of Object.entries(datasets)){
  const shape=datasetRecordShape(instance,name),fields=arrayFields(shape.fields);
  const details=Object.fromEntries(Object.entries(shape.details).map(([key,columns])=>[key,arrayFields(columns)]).filter(([,columns])=>columns.length));
  const maintainedTree=instance.pages.some(page=>page.dataset===name&&page.config.tree?.maintenance);
  // Import rules use the boot dataset's own detail collection and field keys.
  // Do not derive them from the file being imported or the currently open page.
  const readonlyNonnegativeDetails = {};
  const readonlyDecimalScales = {};
  for (const [collection, columns] of Object.entries(shape.details)) {
    const bounded = columns.filter(col => col.editable === false && col.min === 0);
    if (!bounded.length) continue;
    readonlyNonnegativeDetails[collection] = [...new Set(bounded.map(col => col.key))];
    const scales = Object.create(null);
    for (const key of readonlyNonnegativeDetails[collection]) {
      const declarations = bounded.filter(col => col.key === key);
      // Every bounded surface must explicitly allow strings at this scale.
      if (declarations.every(col => Number.isInteger(col.precision))) scales[key] = Math.min(...declarations.map(col => col.precision));
    }
    if (Object.keys(scales).length) readonlyDecimalScales[collection] = scales;
  }
  const hasImportBound = Object.keys(readonlyNonnegativeDetails).length > 0;
  let creationMetadataKey;
  if(maintainedTree){creationMetadataKey='prototypeCreatedAt';let suffix=2;while(data.declaredFields.includes(creationMetadataKey))creationMetadataKey='prototypeCreatedAtMeta'+suffix++;}
  if(fields.length||Object.keys(details).length||maintainedTree||hasImportBound)data.recordSchema={fields,details,...(hasImportBound?{readonlyNonnegativeDetails}:{}),...(Object.keys(readonlyDecimalScales).length?{readonlyDecimalScales}:{}),...(fields.some(f=>f.protectedDisplay)||maintainedTree?{declaredFields:maintainedTree?[...data.declaredFields,'prototypeOperationLog',creationMetadataKey]:data.declaredFields}: {}),...(maintainedTree?{creationMetadataKey}: {})};
 }
 return {instance,models,mock:{version:1,datasets}};
}
export async function validatePcReview(contract,instance,source,cleaned,context={}){
 const usageOwnership=validatedUsageOwnership(contract.usageIntent,{source,instance});
 validateInstanceEditStatePolicies(instance,{source,ensure});
 const requirementFile=context.baseDir&&contract.requirement?.file?path.resolve(context.baseDir,contract.requirement.file):undefined;
 const hasSourceBindings=Object.hasOwn(contract.requirementCoverage||{},'sourceBindings');
 const inputContext=await loadParsedRequirementInput({requirementFile,source,required:hasSourceBindings||requiresParsedRequirementInput(instance,source)});
 validateInstanceReferenceScenarios(instance,{source,parsedInput:inputContext?.parsedInput,ensure});
 const pocPreview=contract.previewSentenceAudit===true&&contract.coverageAudit==='POC_PREVIEW'&&contract.requirementAttestation?.delivered==='PARTIAL';
 const {familyFile:requiredFamilyFile}=await import('../../resolve-support.mjs');const {inspectRequiredRules,requiredNarrative}=await import(pathToFileURL(requiredFamilyFile('lib','required-rule-review.mjs')).href);inspectRequiredRules(source,instance,contract.requiredRuleProbes||[]);const semanticSource=requiredNarrative(source);
 const returnAudit={status:'NOT_VERIFIABLE',declaredPages:[],unresolvedPages:[]};
 for(const page of instance.pages){validateBusinessDialogSpecs(page.businessDialogs,{page,source,validateField:field});validateInlineAlerts(page.inlineAlerts,{source,scope:'page'});}
 for(const[name,data]of Object.entries(instance.datasets))if(data.businessKeyPolicy)ensure(hasBusinessKeyEvidence(source,data.businessKeyPolicy.sourceQuote,businessKeyEvidenceContext(instance,name,data)),'businessKeyPolicy requires active original uniqueness and edit-readonly evidence');
 for(const data of Object.values(instance.datasets))if(data.receiptLink)ensure(source.includes(data.receiptLink.sourceQuote),'receiptLink source quote missing');
 for(const data of Object.values(instance.datasets))if(data.detailTotal)ensure(source.includes(data.detailTotal.sourceQuote),'detailTotal source quote missing');
 for(const page of instance.pages)if(page.config.treeRecord)ensure(source.includes(page.config.treeRecord.sourceQuote),'treeRecord source quote missing');
 for(const page of instance.pages)for(const tab of page.config.tabs||[])if(tab.relatedRecords)ensure(source.includes(tab.relatedRecords.sourceQuote),'relatedRecords source quote missing');
 for(const page of instance.pages.filter(p=>p.template==='DetailPageTinperTemplateEdit')){const check=inspectEditReturnSection(source,page.reviewPage,(page.config?.groups||[]).flatMap(group=>(group.fields||[]).map(field=>field.label)),instance.pages.filter(p=>p.template==='DetailPageTinperTemplateEdit').map(p=>p.reviewPage),navigationListTitle(instance,page));if(!page.returnNavigation&&check.state==='SCOPED'&&check.direct.length)ensure(false,'EDIT_RETURN_LIST_DECLARATION_MISSING: 编辑页明确返回列表但实例没有 returnNavigation：'+page.key);if(!page.returnNavigation&&check.possible&&(check.state!=='SCOPED'||!check.direct.length))returnAudit.unresolvedPages.push(page.key);if(page.returnNavigation)returnAudit.declaredPages.push(page.key);}
 const {models:preparedModels}=await prepareBusinessInstance(instance,{pocPreview,source,parsedInput:inputContext?.parsedInput});ensure(contract.version===2&&contract.terminal==='pc','Invalid review terminal');if(instance.shellException)ensure((source+'\n'+cleaned).includes(instance.shellException.sourceQuote),'shellException sourceQuote missing from requirements');const review=contract.semanticReview;ensure(review?.status==='complete'&&review.method==='agent'&&typeof review.reviewer==='string'&&review.reviewer.trim(),'Agent semantic review required');ensure(Array.isArray(review.unresolved)&&!review.unresolved.length,'Unresolved requirement');unique(review.findings,'id','findings');
 if(instance.pages.some(page=>page.template==='StandardDashboardTinperTemplate'))assertDashboardShell(instance,{source,review,requireReview:true});
 const quote=(item,text,where)=>ensure(typeof item?.sourceQuote==='string'&&item.sourceQuote.trim()&&text.includes(item.sourceQuote),'Evidence quote missing from requirements: '+where+'；请从需求原文逐字复制该处引文，不要改写或补造');
 if(contract.previewSentenceAudit)ensure(contract.coverageAudit==='POC_PREVIEW'&&contract.requirementAttestation?.delivered==='PARTIAL','POC 预览必须标为 POC_PREVIEW 和 PARTIAL');
 if(contract.coverageAudit==='POC_PREVIEW')ensure(contract.previewSentenceAudit===true,'POC_PREVIEW 必须标明未逐句审核');
 const strictAudit=['STRICT','POC_PREVIEW'].includes(contract.coverageAudit);
 if(hasSourceBindings)ensure(strictAudit,'Input source bindings require STRICT source review');
 const deliveryContext=await resolveDeliveryReviewContext({source,cleaned,contract,instance,baseDir:context.baseDir,ownerFile:context.ownerFile});
 if(hasSourceBindings)ensure(!deliveryContext&&semanticSource===source,'Input source bindings cannot be mixed with an artifact-scoped or transformed source');
 if(deliveryContext){ensure(contract.coverageAudit==='STRICT'&&!contract.previewSentenceAudit,'Scoped artifact review requires STRICT production');const summary=deliveryReviewSummary(deliveryContext);ensure(canonical(contract.deliveryReviewScope)===canonical(summary),'Artifact scope summary differs from the current parent material');returnAudit.deliveryReviewScope=summary;}
 if(strictAudit)ensure(contract.sourceStructurePolicy==='STRUCTURE_V2','STRICT 新构建必须使用 STRUCTURE_V2 来源审核，旧版仅允许只读核对');
 // 审计档=STRICT 或 WAIVED：两档都逐项硬核 create-source（v2 绕过反例——物化侧对 WAIVED 硬核
 // 而封存侧只核 STRICT，直接封存 WAIVED 合同即可放行无依据来源/待澄清来源）。
 // 依据文本只用原始需求引用（contract.requirement 指向的文件，文件名不限——直接 seal 原生支持
 // 自定义需求文件名）与真实用户追加确认原文；cleanedRequirement 是 agent 可改写的整理稿，
 // 不构成来源证据。确认文档本身也可能由 agent 伪造：本门禁只核可追溯性（逐字出现、落名），
 // 不作真实性认证，quote/SHA-256 不等于用户真实签名，真实性由人工审查负责。
 const auditedAudit=strictAudit||contract.coverageAudit==='WAIVED';
 for(const page of instance.pages)for(const f of (page.config.groups||[]).flatMap(g=>g.fields||[]))if(f.requiredOnCreate){let historical=false,fence=false,match=false;for(const raw of source.split(/\r?\n/)){const line=raw.trim();if(/^(?:`{3,}|~{3,})/.test(line)){fence=!fence;continue;}if(fence)continue;if(/^#{1,6}\s*/.test(line))historical=/(?:历史|旧版|此前|条件|假设)/.test(line);if(historical||/^(?:>|历史|此前|之前|如果|假如|仅当|除非)/.test(line))continue;if(line===f.requiredOnCreateQuote.trim()||(!line.startsWith('|')&&line.split(/[。！？!?]/).some(part=>part.trim()===f.requiredOnCreateQuote.trim().replace(/[。！？!?]$/,''))))match=true;}ensure(match&&!/[“”‘’"'`]/.test(f.requiredOnCreateQuote),'requiredOnCreate quote missing or not a direct original requirement: '+f.key);}
 if(strictAudit)for(const p of instance.pages){if(listTemplates.has(p.template)&&p.requiredActions.includes('search'))ensure(Array.isArray(p.config.queryFields)&&p.config.queryFields.length>0,'Page '+p.key+' declares search but has no queryFields; configure at least one usable query condition');}
 // 原始需求引用与整理稿分离：grounding 只用 contract.requirement 指向的原始需求文本，cleaned
 // （agent 整理稿）不参与来源核验；两者必须是不同文件，review 不能把整理稿冒充原始需求引用。
 // 边界声明：文件名与 SHA-256 都不能证明原文由用户提供——把任意内容改名成 requirement.md 同样
 // 能通过形状检查， seal 在计划数据内部无法验证需求原件的出处；真实性认证属于人工审查
 // （核对需求文件出处与用户会话记录）。自定义需求文件名是直接 seal 入口的原生支持形态，不受限。
 ensure(contract.requirement?.file!==contract.cleanedRequirement?.file,'PC review must keep the original requirement reference separate from the cleaned copy — 整理稿不能冒充原始需求参与来源核验（文件名与哈希不能证明原文由用户提供，真实性属人工审查）');
 let foreignEvidence;
 for(const page of instance.pages)for(const column of linkFields(page))if(column.linkTarget){
  ensure(source.includes(column.linkTarget.sourceQuote),'Link target sourceQuote missing from original requirement: '+page.key+'.'+column.key);
  if(column.linkTarget.relation==='foreign-key'){
   ensure(source.includes(column.linkTarget.sourceKeySourceQuote),'Link sourceKeySourceQuote missing from original requirement: '+page.key+'.'+column.key);
   if(column.linkTarget.targetLabelKey)ensure(source.includes(column.linkTarget.targetLabelSourceQuote),'Link targetLabelSourceQuote missing from original requirement: '+page.key+'.'+column.key);
   if(column.linkTarget.fixedDefaultSourceQuote){
    const link=column.linkTarget,editors=instance.pages.filter(item=>item.template==='DetailPageTinperTemplateEdit'&&item.dataset===page.dataset&&instance.pages.some(entry=>entry.dataset===page.dataset&&entry.requiredActions.includes('create')&&entry.routes?.edit===item.key));
    ensure(editors.length>0&&link.targetLabelKey,'固定关联默认需要声明目标显示字段和新增编辑页：'+page.key+'.'+column.key);
    for(const editor of editors){const defaults={...instance.datasets[page.dataset].recordDefaults,...editor.config.recordDefaults};ensure(fixedDefaultEvidence(source,link.fixedDefaultSourceQuote,instance.datasets[page.dataset].declaredFieldLabels?.[link.sourceKey],defaults[link.sourceKey],column.label,defaults[column.key]),'固定关联默认需要原文中的直接肯定完整句，并明确默认编码和名称；条件、否定或历史语境请澄清：'+page.key+'.'+column.key);}
   }
   if(pocPreview&&column.linkTarget.targetKeySourceQuote!=null)ensure(source.includes(column.linkTarget.targetKeySourceQuote),'Link targetKeySourceQuote missing from original requirement: '+page.key+'.'+column.key);
   if(!pocPreview){
   ensure(source.includes(column.linkTarget.targetKeySourceQuote),'Link targetKeySourceQuote missing from original requirement: '+page.key+'.'+column.key);
   if(!foreignEvidence){const {familyFile}=await import('../../resolve-support.mjs');foreignEvidence=await import(pathToFileURL(familyFile('lib','foreign-key-evidence.mjs')).href);}
   ensure(foreignEvidence.hasExplicitUniqueEvidence(source,column.linkTarget.targetKeySourceQuote,instance.datasets[column.linkTarget.entity].declaredFieldLabels[column.linkTarget.targetKey]),'foreign-key needs a direct explicit global unique-key sentence from the original requirement; clarify if absent: '+page.key+'.'+column.key);
   const quote=column.linkTarget.targetKeySourceQuote;
   const fields=instance.pages.flatMap(item=>linkFields(item).filter(candidate=>candidate.linkTarget?.relation==='foreign-key'&&candidate.linkTarget.targetKeySourceQuote===quote).map(candidate=>'field:'+item.key+'.'+candidate.key));
   ensure((contract.requirementCoverage?.attested||[]).some(item=>item.sourceQuote===quote&&fields.includes(item.evidence)),'foreign-key unique-key premise must be disclosed as attested on a delivered link; lookup checks cannot prove external uniqueness: '+page.key+'.'+column.key);
   }
  }
 }
 for(const page of instance.pages)for(const [key,table]of Object.entries(page.config?.tables||{}))if((table.columns||[]).some(col=>col.formula||col.visibleWhen))validateDetailColumnRules({columns:table.columns,headerFields:(page.config.groups||[]).flatMap(group=>group.fields||[]),source,where:page.key+'.'+key,pocPreview});
 for(const page of instance.pages)for(const table of Object.values(page.config?.tables||{}))for(const col of table.columns||[])if(col.minimumSourceQuote)ensure(source.includes(col.minimumSourceQuote),'Detail minimum quote missing from requirements: '+page.key+'.'+col.key);
 for(const [name,data] of Object.entries(instance.datasets)){const p=data.editStatePolicy;if(p)ensure(source.includes(p.sourceQuote),'editStatePolicy sourceQuote missing from original requirement: '+name);}
 const auditKeys=controlKeys(instance,preparedModels);
 // Show every mechanical finding problem together, using the current runtime registry.
 // The existing individual gates below remain authoritative; no review is auto-corrected.
 const mechanics=inspectReviewMechanics({review,source,cleaned,controlKeys:auditKeys,requireDeliveredBy:strictAudit,validateControlPrefixes:false});
 ensure(mechanics.valid,mechanics.diagnostics.filter(item=>item.severity==='error').map(item=>item.path+': '+item.message).join('\n')+'\n本次计划finding可用的完整控制键：'+[...auditKeys].filter(isFindingControlKey).sort().join(' / '));
 // create-source 可追溯门禁：具体新增来源必须有原始需求依据或用户追加确认（见 createSourceGrounding 注释）。
 // 审计档（STRICT/WAIVED）逐项硬核，待澄清（即未经具名依据的来源）同样不放行；
 // 非审计档（旧计划/未审计）只提示不阻断，避免无故拒掉存量计划。
 for(const model of preparedModels){
  const items=model?.toolbar?.createItems||[];if(!items.length)continue;
  const grounding=createSourceGrounding(items,source,contract.userConfirmations||[]);
  if(auditedAudit){
   for(const problem of grounding.problems)ensure(false,model.key+': '+problem);
   for(const label of grounding.pending)ensure(false,model.key+': create-source「'+label+'」处于待人工审查（clarification-pending），审计档（'+contract.coverageAudit+'）不接受未经具名依据的来源——补需求点名或用户追加确认后重出计划');
   for(const w of grounding.warnings)console.warn('[prototype-builder] create-source 冲突记录（可追溯放行，供人工复核）'+model.key+': '+w);
  }
  else for(const line of [...grounding.problems,...grounding.warnings,...grounding.pending.map(label=>'「'+label+'」待人工审查（clarification-pending）')])console.warn('[prototype-builder] 旧计划/未审计档 create-source 未核（仅提示不阻断）'+model.key+': '+line);
 }
 for(const f of review.findings){
  if(strictAudit&&f.status==='resolved'){
   ensure(Array.isArray(f.deliveredBy)&&f.deliveredBy.length,'Finding '+f.id+' is marked resolved under requirement audit, so it must name the controls that deliver it (deliveredBy)');
   const missing=f.deliveredBy.filter(key=>!auditKeys.has(key));
   ensure(!missing.length,'Finding '+f.id+' names controls that are not delivered: '+missing.join(', ')+'（本页可用控制：'+[...auditKeys].filter(key=>key.startsWith('display:')||key.startsWith('action:')).slice(0,8).join(' / ')+'）');
  }
  quote(f,source,'semanticReview.findings.'+f.id);ensure(f.status==='resolved'&&f.resolution?.decision?.trim(),'Unresolved finding');quote(f.resolution,source+'\n'+cleaned,'semanticReview.findings.'+f.id+'.resolution');}
 ensure(Array.isArray(review.rules),'semanticReview.rules must be an array; use [] when no conditional permission rules are required');
 ensure(!review.rules.length,'Conditional permission rules are not implemented for PC production');unique(contract.pages,'key','review pages');ensure(contract.pages.length===instance.pages.length,'Review page scope differs');
 const titleSourceQuotes=[],pageSourceEvidence=new Map();
 const structureContext=resolveStructureContext({source,contract,instance,baseDir:context.baseDir,ownerFile:context.ownerFile});
 const fieldTableStructure=verifyDocumentFieldTableStructure({source,contract,instance});
 if(fieldTableStructure.tables.length)returnAudit.fieldTableStructure=fieldTableStructure;
 for(const p of instance.pages){if(p.config.dashboard)validateDashboardEvidence(p.config.dashboard,source+'\n'+cleaned);const c=contract.pages.find(x=>x.key===p.key);ensure(c&&canonical(c.definition)===canonical(p),'Page definition changed: '+p.key);quote(c,source,'page.'+p.key);pageSourceEvidence.set(p.key,pageSourceQuotes({source,page:c,actualPage:p,requireActual:Object.hasOwn(c,'sourceQuotes'),inputContext}));if(Object.hasOwn(c,'titleSourceQuote'))titleSourceQuotes.push(validateTitleSourceQuote({source,page:{key:p.key,title:p.title,titleSourceQuote:c.titleSourceQuote}}));ensure(Array.isArray(c.fieldEvidence)&&Array.isArray(c.actionEvidence),'Field/action evidence required');ensure(canonical(c.fieldEvidence.map(f=>f.key).sort())===canonical(fieldKeys(p,instance.datasets[p.dataset])),'Field evidence incomplete: '+p.key);ensure(canonical(c.actionEvidence.map(a=>a.key).sort())===canonical([...p.requiredActions].sort()),'Action evidence incomplete: '+p.key);c.fieldEvidence.forEach(item=>quote(item,source+'\n'+cleaned,'page.'+p.key+'.field.'+item.key));c.actionEvidence.forEach(item=>quote(item,source+'\n'+cleaned,'page.'+p.key+'.action.'+item.key));}
 // 显式排序工具栏（toolbar.actions 写成数组）时，被漏掉的工具栏可执行动作必须具名承诺可达范围；
 // 范围承诺只能引具体需求句，不能用页面级引文交差。一旦发生漏项，需求里的每一句都必须由
 // 控制级引文（页面/字段/动作/范围/壳例外/显式未实现）落在该句内部来核销，否则拒绝。
 // 空数组与非空但漏项走同一条判据；不含漏项的计划不受本检查约束。
 const dropped = [];
 const displayed = [];
 for(const p of instance.pages){
  const c=contract.pages.find(x=>x.key===p.key);const model=preparedModels.find(m=>m.key===p.key);
  const actual=actionSurfaces(model);const scopes=Array.isArray(c.actionScopes)?c.actionScopes:[];
  for(const scope of scopes){
   ensure(SCOPE_SURFACES.includes(scope.surface),'Unknown action surface '+JSON.stringify(scope.surface)+' on page '+p.key+'（可用：'+SCOPE_SURFACES.join('/')+'）');
   ensure(p.requiredActions.includes(scope.action),'Action scope names an action this page does not declare: '+p.key+'.'+scope.action);
   // Only reject a standalone negative used as positive browse-surface evidence.
   // Wider quotations and other controls still require semantic review.
   if(scope.action==='browse'){
    const item='(?:查看详情(?:页面|页)?|详情(?:页面|页)?|浏览(?:详情(?:页面|页)?)?)(?:功能|操作|按钮)?';
    const negative=new RegExp('^(?:无需|不需要|不要|禁止|不支持|不允许)\\s*'+item+'(?:\\s*(?:、|以及|和|或|及)\\s*'+item+')*[。！？!?]?$','u');
    ensure(typeof scope.sourceQuote!=='string'||!negative.test(scope.sourceQuote.trim()),'A directly negative quote cannot serve as positive browse actionScope evidence: '+p.key+'.browse');
   }
   ensure((source+'\n'+cleaned).includes(scope.sourceQuote),'Action scope quote missing from requirements: '+p.key+'.'+scope.action+'@'+scope.surface);
   ensure(scope.sourceQuote!==c.sourceQuote,'Action scope quote must name the specific requirement sentence, not reuse the page-level quote: '+p.key+'.'+scope.action+'@'+scope.surface);
   const rendered=actual[scope.action]||[];
   ensure(rendered.includes(scope.surface),'Declared action surface is not rendered: '+p.key+'.'+scope.action+'@'+scope.surface+'（该动作的实际入口：'+(rendered.length?rendered.join('/'):'无')+'）');
  }
  if(p.cancelNavigation){
   const q=p.cancelNavigation.sourceQuote;
   ensure(source.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'cancelNavigation needs a complete sentence in original requirements: '+p.key);
   if(!isLegacyEditCancelQuote(q)){
    const check=inspectEditCancelSection(source,p.reviewPage,(p.config?.groups||[]).flatMap(group=>(group.fields||[]).map(field=>field.label)),instance.pages.filter(page=>page.template==='DetailPageTinperTemplateEdit').map(page=>page.reviewPage),navigationListTitle(instance,p));
    ensure(check.state==='SCOPED'&&check.direct.includes(q.trim().replace(/[。！？!?]$/,'')),'cancelNavigation needs a complete direct sentence in the original edit-page section: '+p.key);
    ensure(typeof c.sourceQuote==='string'&&c.sourceQuote.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'cancelNavigation quote must be a complete sentence in the edit page review quote: '+p.key);
   }
  }
  if(p.returnNavigation){const q=p.returnNavigation.sourceQuote,check=inspectEditReturnSection(source,p.reviewPage,(p.config?.groups||[]).flatMap(group=>(group.fields||[]).map(field=>field.label)),instance.pages.filter(page=>page.template==='DetailPageTinperTemplateEdit').map(page=>page.reviewPage),navigationListTitle(instance,p));ensure(check.state==='SCOPED'&&check.direct.includes(q.trim().replace(/[。！？!?]$/,'')),'returnNavigation needs a complete direct sentence in the original edit-page section: '+p.key);ensure(typeof c.sourceQuote==='string'&&c.sourceQuote.split(/[。！？!?；;\n]/).some(s=>s.trim()===q.trim().replace(/[。！？!?]$/,'')),'returnNavigation quote must be a complete sentence in the edit page review quote: '+p.key);}

  const saveNav=p.saveNavigation;
  if(saveNav!=null){
   // 三方一致性：模型声明了保存去向，审查就必须用同一条具体需求句承诺同一个目标。
   // target 漂移、引文缺失或拿页级引文交差，都在封存期 BLOCK——运行时不再自己猜语义。
   ensure(object(c.saveScope),'Page '+p.key+' declares saveNavigation, so the review must carry saveScope {target, sourceQuote} anchored in its own requirement sentence');
   only(c.saveScope,['target','sourceQuote','confirmationId'],'saveScope');
   ensure(c.saveScope.target===saveNav,'saveScope.target must equal the model saveNavigation: '+p.key+'（model='+saveNav+', review='+JSON.stringify(c.saveScope.target)+'）');
   ensure(typeof c.saveScope.sourceQuote==='string'&&c.saveScope.sourceQuote.trim()&&(source+'\n'+cleaned).includes(c.saveScope.sourceQuote),'saveScope quote missing from requirements: '+p.key);
   ensure(c.saveScope.sourceQuote!==c.sourceQuote,'saveScope quote must name the specific requirement sentence, not reuse the page-level quote: '+p.key);
   // 结构化绑定（语义判定在封存期，见 review-production.mjs）：确认记录必须存在且绑定本页 save 动作。
   if(c.saveScope.confirmationId!=null){const confirmation=(contract.userConfirmations||[]).find(x=>x.id===c.saveScope.confirmationId);ensure(confirmation,'saveScope.confirmationId names no user confirmation: '+p.key+' -> '+String(c.saveScope.confirmationId));ensure(confirmation.page===p.key,'saveScope confirmation is not bound to this page: '+p.key);ensure(confirmation.action==='save','saveScope confirmation is not bound to the save action: '+p.key);}
  }else{
   ensure(!c.saveScope,'Review carries a saveScope but the page definition declares no saveNavigation: '+p.key);
   // 兼容 v1：旧计划没有 saveNavigation。行为保持原样（声明 routes.detail 时保存后跳详情，
   // 否则留在编辑页），但欠下的行为声明要在封存期说出口，而不是静默沿用隐式约定。
   if(p.template==='DetailPageTinperTemplateEdit')console.warn('[prototype-builder] 编辑页 '+p.key+' 未声明 saveNavigation，保存去向保持 v1 行为：声明 routes.detail 时保存后跳详情，否则留在编辑页。如需显式行为，请在计划页补充 saveNavigation（list/detail/stay + sourceQuote）。');
  }
  const displays=Array.isArray(c.displayScopes)?c.displayScopes:[];
  for(const scope of displays){
   const known=[...displaySurfaces(),...unavailableDisplaySurfaces()];
   ensure(known.includes(scope.display),'Unknown display surface '+JSON.stringify(scope.display)+' on page '+p.key+'（可声明：'+displaySurfaces().join('/')+'；生产线不可得：'+unavailableDisplaySurfaces().join('/')+'）');
   ensure((source+'\n'+cleaned).includes(scope.sourceQuote),'Display scope quote missing from requirements: '+p.key+'.'+scope.display);
   ensure(scope.sourceQuote!==c.sourceQuote,'Display scope quote must name the specific requirement sentence, not reuse the page-level quote: '+p.key+'.'+scope.display);
   ensure(!DISPLAY_UNAVAILABLE[scope.display],'Page '+p.key+' declares the '+scope.display+' display, which the production line never renders: '+DISPLAY_UNAVAILABLE[scope.display]+' — 用已支持的面重新表达（'+displaySurfaces().join('/')+'），或写进 plan.requirementCoverage.unimplemented 具名登记为未实现（正式生成会因此拒绝出整包）');
   ensure(displayRealized(model,scope.display),'Declared display surface is not realized on page '+p.key+'.'+scope.display+'（本页实际可展示：'+(realizedDisplays(model).join('/')||'无')+'）');
   displayed.push(p.key+'.'+scope.display);
  }
  const ordered=p.config?.toolbar?.actions;
  if(!Array.isArray(ordered))continue;
  for(const action of toolbarCapableActions(model).filter(item=>!ordered.includes(item))){
   const claim=scopes.find(scope=>scope.action===action);
   ensure(claim,'Page '+p.key+' orders toolbar.actions='+JSON.stringify(ordered)+' while still declaring '+action+': either keep '+action+' in toolbar.actions or add an actionScopes claim for it (surface row, with its own requirement sentence)');
   dropped.push(p.key+'.'+action);
  }
 }
 if(strictAudit||dropped.length||displayed.length){
  const discharge=Object.values(instance.datasets).map(data=>data.editStatePolicy?.sourceQuote).filter(Boolean);
  discharge.push(...titleSourceQuotes,...(structureContext?.verification.headings||[]).map(item=>item.sourceQuote));
  // A structurally validated formula is delivered by its declared detail column.
  for(const page of instance.pages)for(const table of Object.values(page.config?.tables||{}))for(const col of table.columns||[]){if(col.formula||col.visibleWhen)discharge.push(...detailRuleQuotes(col));}
  for(const c of contract.pages){
   discharge.push(...pageSourceEvidence.get(c.key));
   for(const item of c.fieldEvidence||[])if(item.sourceQuote)discharge.push(item.sourceQuote);
   for(const item of c.actionEvidence||[])if(item.sourceQuote)discharge.push(item.sourceQuote);
   discharge.push(...businessDialogQuotes(c.definition));
   for(const scope of c.actionScopes||[])if(scope.sourceQuote)discharge.push(scope.sourceQuote);
   for(const scope of c.displayScopes||[])if(scope.sourceQuote)discharge.push(scope.sourceQuote);
   // 保存去向（saveScope）同样是控制级承诺：一旦有展示承诺或工具栏漏项触发逐句核销，
   // 只被保存去向承担的句子不能被当成无主句拒掉——这是新增合同字段时漏掉的消费点。
   if(c.saveScope&&c.saveScope.sourceQuote)discharge.push(c.saveScope.sourceQuote);
   for(const item of contract.requirementCoverage?.attested||[])if(item.sourceQuote)discharge.push(item.sourceQuote);
  }
  if(contract.shellScope?.sourceQuote)discharge.push(contract.shellScope.sourceQuote);
  if(contract.diagramScope){
   const scope=contract.diagramScope;
   ensure(['skip','generate'].includes(scope.choice)&&typeof scope.sourceQuote==='string'&&scope.sourceQuote.trim()&&source.includes(scope.sourceQuote),'流程图范围依据必须是原始需求中的明确语句');
   const {familyFile}=await import('../../resolve-support.mjs');
   const {simpleDiagramScope,compoundDiagramScope,hasCompoundDiagramOccurrence,nodeChainDiagramScope}=await import(pathToFileURL(familyFile('lib','diagram-scope-quote.mjs')).href);
   const simple=simpleDiagramScope(scope,semanticSource);
   const compound=compoundDiagramScope(scope,source);
   const chain=nodeChainDiagramScope(scope,source);
   if(!pocPreview)ensure(compound||!hasCompoundDiagramOccurrence(scope,source),'复合流程图请求须为无否定、条件或历史限定的完整请求，且不得包含其他未核销的要求');
   if(!pocPreview)ensure(simple||compound||chain,'流程图范围依据必须与选择一致，且为独立、明确的完整语句：'+scope.sourceQuote);
   if(!pocPreview)ensure(simple||compound||sentences(semanticSource).some(sentence=>flatten(sentence)===flatten(scope.sourceQuote))||source.includes('（'+scope.sourceQuote+'）')||source.includes('('+scope.sourceQuote+')'),'流程图依据必须是完整需求句或完整括号范围：'+scope.sourceQuote);
   // The two clauses are distinct commitments. Generation alone is not evidence
   // of navigation: produce must later deliver and verify navigation before PASS.
   discharge.push(...(compound?[compound.diagram,compound.navigation]:[scope.sourceQuote]));
  }
  {
  /* 逐句归属的三类主人：控制级引文、壳决策引文、以及点名了物化控制或随包样式的 attested 条目 */
  }
  for(const item of contract.requirementCoverage?.attested||[]){
   ensure((source+'\n'+cleaned).includes(item.sourceQuote),'requirementCoverage.attested quote missing from requirements: '+item.sourceQuote);
   if(/^css:/i.test(item.evidence)){const check=await cssEvidenceSatisfied(item.evidence);ensure(check.ok,'requirementCoverage.attested css evidence not found: '+item.evidence+'（'+check.reason+'）— '+item.sourceQuote);}
   else ensure(auditKeys.has(item.evidence),'requirementCoverage.attested evidence names no delivered control: '+item.evidence+'（'+item.sourceQuote+'）');
  }
  if(instance.shellException?.sourceQuote)discharge.push(instance.shellException.sourceQuote);
  for(const item of contract.requirementCoverage?.unimplemented||[]){
   ensure(typeof item.reason==='string'&&item.reason.trim(),'requirementCoverage.unimplemented needs a reason: '+(item.sourceQuote||''));
   ensure((source+'\n'+cleaned).includes(item.sourceQuote),'requirementCoverage.unimplemented quote missing from requirements: '+item.sourceQuote);
   discharge.push(item.sourceQuote);
  }
  // 近似登记：需求里点名要某种展示、但只能以已支持的面兑现时，必须写明用哪个面、
  // 为什么等价，并让它出现在回执里；不能悄悄用状态流转顶掉审批面板。
  for(const item of contract.requirementCoverage?.approximated||[]){
   ensure(typeof item.reason==='string'&&item.reason.trim(),'requirementCoverage.approximated needs a reason: '+(item.sourceQuote||''));
   ensure((source+'\n'+cleaned).includes(item.sourceQuote),'requirementCoverage.approximated quote missing from requirements: '+item.sourceQuote);
   ensure(displaySurfaces().includes(item.display),'requirementCoverage.approximated must name a supported display surface as the substitute: '+item.sourceQuote+'（可用：'+displaySurfaces().join('/')+'）');
   ensure(preparedModels.some(model=>displayRealized(model,item.display)),'requirementCoverage.approximated claims '+item.display+' but no delivered page realizes it: '+item.sourceQuote);
   ensure(!discharge.some(quote=>quote&&flatten(quote)===flatten(item.sourceQuote)),'an approximated sentence must not also be claimed verbatim by a control: '+item.sourceQuote);
   discharge.push(item.sourceQuote);
  }
  const {familyFile:ownershipFamilyFile}=await import('../../resolve-support.mjs');const {ownsLeadingSkillClause}=await import(pathToFileURL(ownershipFamilyFile('lib','skill-invocation-ownership.mjs')).href);
  const verifyInput=strictAudit&&!deliveryContext&&semanticSource===source&&(contract.requirementAttestation?.delivered==='FULL'||hasSourceBindings)&&inputContext;
  const verifyWorksheet=verifyInput&&inputContext.parsedInput.facts.some(row=>row.source?.kind==='xlsx');
  const partition=sourceParts(semanticSource,contract.requirementCoverage?.contextDeclarations||[],{strictStructure:strictAudit,structureVerification:structureContext?.verification,includeOccurrences:!!verifyInput});
  const worksheet=verifyWorksheet&&worksheetOwnership(source,inputContext.parsedInput,instance,partition.requiredOccurrences);
  const metadata=inputSourceMetadata(verifyInput,source,partition.requiredOccurrences);
  const inputOwnership=verifyInputSourceOwnership({source,inputContext:verifyInput||null,occurrences:partition.requiredOccurrences,contract,instance});
  const workflow=verifyWorkflowObligations({source,bindings:contract.requirementCoverage?.sourceBindings?.workflowObligations,inputContext:verifyInput||null,occurrences:partition.requiredOccurrences,stage:'produce',instance});
  const typedIndices=new Set([...metadata.indices,...inputOwnership.indices,...workflow.indices]);
  partition.sourceProvenance.push(...metadata.sourceProvenance,...inputOwnership.sourceProvenance,...workflow.sourceProvenance);
  if(inputOwnership.documentScope)returnAudit.documentScope=inputOwnership.documentScope;
  if(inputOwnership.wordStructure)returnAudit.wordStructure=inputOwnership.wordStructure;
  if(workflow.obligations.length)returnAudit.workflowObligations=workflow.obligations;
  if(worksheet)returnAudit.worksheetOwnership=worksheet.summary;
  const structural=new Set(partition.structural);
  if(partition.sourceProvenance.length)returnAudit.sourceProvenance=partition.sourceProvenance;
  if(deliveryContext)for(const evidence of [...discharge.filter(Boolean),...usageOwnership.evidence.map(item=>item.sourceQuote)])assertDeliveryEvidence(deliveryContext,evidence,'current delivered control or usage decision');
  const required=deliveryContext?deliveryContext.required.map(row=>row.sourceQuote):partition.required;
  // Proven facts remain required and use exact typed source occurrence ownership,
  // never the general flattened quote matcher or a whole-JSON discharge quote.
  const uncovered=required.filter((sentence,index)=>!typedIndices.has(index)&&!worksheet?.owned?.has(index)&&!usageOwnership.owns(sentence)&&!ownsDocumentFieldTableStructure({source,sentence,verification:fieldTableStructure})&&!ownsProvenFactValue({source,sentence,verification:structureContext?.verification})&&!discharge.some(quote=>quote&&(structural.has(sentence)?flatten(sentence)===flatten(quote):(flatten(sentence).includes(flatten(quote))||flatten(quote).includes(flatten(sentence))||ownsLeadingSkillClause(semanticSource,sentence,quote)))));
     const strictWording='STRICT 逐句需求归属校验未通过；未被子句引文核销的需求句（标题或表头请核对业务语义：真实要求须按完整原文绑定控件，普通标题可逐行声明待人工审核）：';
     const dropWording='Page(s) '+dropped.join(', ')+' drop a declared toolbar entry,'+' so every requirement sentence must be discharged by control-level evidence；未被子句引文核销的需求句：';
   const displayWording='Page(s) '+displayed.join(', ')+' committed a display surface,'+' so every requirement sentence must be discharged by control-level evidence；未被子句引文核销的需求句：';
   const bothWording='Page(s) '+[...dropped,...displayed].join(', ')+' committed a dropped toolbar entry and a display surface,'+' so every requirement sentence must be discharged by control-level evidence；未被子句引文核销的需求句：';
   if(uncovered.length&&!contract.previewSentenceAudit){const preview=uncovered.slice(0,5).map(item=>'「'+(item.length>240?item.slice(0,240)+'…':item)+'」').join(' ');const error=new Error('PC production: '+(dropped.length&&displayed.length?bothWording:displayed.length?displayWording:dropped.length?dropWording:strictWording)+preview+`（共 ${uncovered.length} 句；使用 produce 可获取完整清单。确实不做的，写进 plan.requirementCoverage.unimplemented 并给出 reason）`);Object.defineProperties(error,{uncoveredRequirementSentences:{value:uncovered},sourceProvenance:{value:partition.sourceProvenance}});throw error;}
  // 同一句需求不能既被判"已实现"又被判"未实现"：显式未实现的引文不得被任何 resolved 结论引用。
  for(const item of contract.requirementCoverage?.unimplemented||[]){
   for(const f of review.findings){
    const claimed=[f.sourceQuote,f.resolution?.sourceQuote].filter(text=>typeof text==='string'&&text.trim());
    ensure(!claimed.some(text=>{const a=flatten(text),b=flatten(item.sourceQuote);return Boolean(a)&&Boolean(b)&&(a===b||a.includes(b)||b.includes(a));}),'Requirement sentence is both marked resolved by a finding and declared unimplemented: '+item.sourceQuote);
   }
  }
 }
 // 档位声明在账本之外也要核：WAIVED 即使没触发逐句核销，同样不许读成完整交付。
 assertRequirementAttestation(contract);
 return returnAudit;
}

// 归属档位与"是否自称完整实现"必须一致：只有严格档、且既没有未实现也没有近似，才允许 FULL。
export function assertRequirementAttestation(contract){
 const unimplementedCount=(contract.requirementCoverage?.unimplemented||[]).length;
 const approximatedCount=(contract.requirementCoverage?.approximated||[]).length;
 const attestedCount=(contract.requirementCoverage?.attested||[]).length;
 const contextCount=(contract.requirementCoverage?.contextDeclarations||[]).length;
 const attestation=contract.requirementAttestation;
 if(contextCount)ensure(['STRICT','POC_PREVIEW'].includes(contract.coverageAudit)&&attestation?.delivered==='PARTIAL','contextDeclarations are unverified and require STRICT and PARTIAL');
 if(['STRICT','WAIVED','POC_PREVIEW'].includes(contract.coverageAudit)){
  ensure(attestation,'PC 正式交付必须声明 requirementAttestation（FULL 或 PARTIAL），不能靠沉默冒充完整实现（当前档位 '+contract.coverageAudit+'）');
  if(attestation.delivered==='FULL')ensure(contract.coverageAudit==='STRICT'&&!unimplementedCount&&!approximatedCount&&!attestedCount&&!contextCount,'requirementAttestation=FULL 只允许用于严格归属且零未实现、零近似、零引用归属的交付（当前 '+contract.coverageAudit+'，未实现 '+unimplementedCount+'，近似 '+approximatedCount+'，仅登记引用 '+attestedCount+'）：attested 能被机器证明的只有「引用存在」，证不了「语义已兑现」，这些句子必须按 PARTIAL 写进 reason，等人工引文核对与真实浏览器验收');
  if(attestation.delivered!=='FULL')ensure(typeof attestation.reason==='string'&&attestation.reason.trim(),'PARTIAL 归属声明必须写清缺了什么：'+contract.coverageAudit);
 } else if(attestation&&attestation.delivered!=='FULL')ensure(typeof attestation.reason==='string'&&attestation.reason.trim(),'PARTIAL 归属声明必须写清缺了什么');
}
// 保存去向的语义与材料复核：直接 build（--instance）同样要过这一关，
// 否则手写 instance + contract 可以绕开计划与封存两道门禁。
// 判定器来自公共制品 familyFile，避免 pack 内再复制一份规则。
let saveQuoteToolsCache=null;
async function saveQuoteTools(){
  if(!saveQuoteToolsCache){const {familyFile}=await import('../../resolve-support.mjs');saveQuoteToolsCache=await import(pathToFileURL(familyFile('lib','save-navigation-quote.mjs')).href);}
  return saveQuoteToolsCache;
}
async function verifySaveScopeEvidence(contract,contractDir){
  const {classifySaveNavigationQuote,confirmedTarget}=await saveQuoteTools();
  for(const page of contract.pages||[]){
    const scope=page.saveScope;if(!scope)continue;
    const verdict=classifySaveNavigationQuote(scope.sourceQuote);
    if(verdict.state==='explicit'){ensure(verdict.target===scope.target,'saveScope.target contradicts its sourceQuote（该句写明'+verdict.target+'）：'+page.key);continue;}
    ensure(scope.confirmationId,'saveScope 引语不能作为明确依据（'+verdict.state+'：'+verdict.reasons.join('；')+'）：'+page.key);
    const confirmation=(contract.userConfirmations||[]).find(c=>c.id===scope.confirmationId);
    ensure(confirmation,'saveScope.confirmationId names no user confirmation: '+page.key+' -> '+String(scope.confirmationId));
    ensure(confirmation.page===page.key,'saveScope confirmation is not bound to this page: '+page.key);
    ensure(confirmation.action==='save','saveScope confirmation is not bound to the save action: '+page.key);
    ensure(typeof confirmation.file==='string'&&confirmation.file.trim()&&typeof confirmation.sha256==='string'&&confirmation.sha256.trim(),'用户确认缺少材料绑定（file+sha256）：'+scope.confirmationId);
    let text;try{text=await fs.readFile(path.resolve(contractDir,confirmation.file),'utf8');}catch{throw new Error('PC production: 用户确认材料不可读：'+scope.confirmationId);}
    ensure(sha256(text)===confirmation.sha256,'用户确认材料已变更（sha256 不符）：'+scope.confirmationId);
    ensure(text.includes(confirmation.quote),'用户确认引文不在材料中：'+scope.confirmationId);
    ensure(confirmedTarget([confirmation],{target:scope.target,page:page.key}),'用户确认的引语没有明确指向 '+scope.target+'：'+scope.confirmationId);
  }
}

export async function loadBusinessInstance(file){
 const text=await fs.readFile(file,'utf8'),instance=JSON.parse(text),contractFile=path.resolve(path.dirname(file),instance.productionContract),bytes=await fs.readFile(contractFile),contract=JSON.parse(bytes);
 async function material(item,label){ensure(typeof item?.file==='string'&&typeof item.sha256==='string',label+' missing');const text=await fs.readFile(path.resolve(path.dirname(contractFile),item.file),'utf8');ensure(sha256(text)===item.sha256,label+' changed');return text;}
 const source=await material(contract.requirement,'requirement'),cleaned=await material(contract.cleanedRequirement,'cleaned requirement');ensure(contract.instanceSha256===sha256(text),'instance changed since review');
 for(const page of instance.pages)if(page.template==='ApiSupportPublish')validateTreeList(page.config.tree,{page,dataset:instance.datasets[page.dataset],source});
 const inputContext=await loadParsedRequirementInput({requirementFile:path.resolve(path.dirname(contractFile),contract.requirement.file),source,required:Object.hasOwn(contract.requirementCoverage||{},'sourceBindings')||requiresParsedRequirementInput(instance,source)});
 const prepared=await prepareBusinessInstance(instance,{pocPreview:contract.previewSentenceAudit===true&&contract.coverageAudit==='POC_PREVIEW'&&contract.requirementAttestation?.delivered==='PARTIAL',source,parsedInput:inputContext?.parsedInput});
 const returnAudit=await validatePcReview(contract,instance,source,cleaned,{baseDir:path.dirname(contractFile),ownerFile:contractFile});
 await verifySaveScopeEvidence(contract,path.dirname(contractFile));
 const {familyFile:requiredFamily}=await import('../../resolve-support.mjs');const {inspectRequiredRules}=await import(pathToFileURL(requiredFamily('lib','required-rule-review.mjs')).href);
 return {...prepared,requirementSource:source,requiredMappings:inspectRequiredRules(source,instance,contract.requiredRuleProbes||[]).declaredMappings,receipt:{version:2,terminal:'pc',mode:'reviewed-production',semanticStatus:returnAudit.unresolvedPages.length?'NEEDS_REVIEW':'complete',returnScopeAudit:{...returnAudit,browserStatus:returnAudit.declaredPages.length?'NOT_VERIFIED':'NOT_DECLARED'},instanceSha256:sha256(text),contractSha256:sha256(bytes),requirementSha256:contract.requirement.sha256,cleanedRequirementSha256:contract.cleanedRequirement.sha256,capabilitySha256:sha256(canonical(capabilities)),parityStatus:'NOT_RUN'}};
}
