import {buildStandardListPlanDraft} from './standard-list-plan-draft.mjs';
import {buildDocumentPlanDraft} from './document-plan-draft.mjs';

// Route the requested PC page kinds before using the editable-document builder.
// A missing draft is a review boundary, not permission to invent entities, tree
// nodes, page bindings or document data.
export function buildPcPlanDraft(recommendation, options = {}) {
 const pages=recommendation?.pages||[],kinds=new Set(pages.map(page=>page.kind));
 const source=options.source??pages.map(page=>page.sourceQuote||'').join('\n');
 const requestedPages=pages.map(({suggestedKey,title,kind,template,sourceQuote})=>({suggestedKey,title,kind,template,sourceQuote}));
 const pending=(code,message,extra={})=>({version:1,status:'NEEDS_SCOPE_REVIEW',plan:null,
  requestedPages,requirementSha256:recommendation?.requirementSha256,
  pending:[{code,message,sourceQuote:source,...extra}],
  note:'No business page or sample record was generated. Resolve the quoted page-specific facts in the ordinary plan review.'});
 if(kinds.has('workbench')){
  if(options.usageIntent?.frame==='none')return pending('WORKBENCH_SHELL_CONFLICT',
   '标准工作台入口必须保留工作台外壳。请确认保留标准工作台并选择带壳，或保留无壳交付并只生成标准列表；草案不会代选或放宽外壳门禁。');
  return pending('WORKBENCH_BUSINESS_PAGE_REVIEW',
   '已识别标准工作台及所选业务页。请分别审查工作台应用入口、目标页面路由和业务字段；未声明的指标、人员、示例记录保持空态。工作台不会路由到主子表编辑草案或指标看板。');
 }
 const listDraft=buildStandardListPlanDraft(recommendation,options);
 if(listDraft)return listDraft;
 const draft=buildDocumentPlanDraft(recommendation,options);
 // The existing tree-record builder owns its accepted layout-switch condition.
 // Direct selection does not authorize creating category nodes or treeRecord.
 if(kinds.has('tree-list')&&!draft?.plan)return pending('TREE_AXIS_NODES_AND_ORDER_BINDING_UNSPECIFIED',
  '左树右表已选定；请明确分类维度、真实节点层级、稳定标识及每条业务记录的节点归属。未接受布局切换或未补齐这些依据前，不生成 treeRecord、树参照或上级分类。',
  {existingDraftStatus:draft?.status});
 if(draft?.plan)return draft;
 const noDocument=draft?.pending?.some(item=>item.code==='NO_EDITABLE_DOCUMENT');
 if(kinds.has('edit')&&(noDocument||draft?.pending?.some(item=>item.code==='MASTER_DETAIL_REQUIRED')))return pending('MASTER_DETAIL_FIELD_OWNERSHIP_UNSPECIFIED',
  '已识别可编辑主子表及创建/编辑意图，但原文字段尚未分别定位到表头和明细集合。请核对字段归属与单据标识；草案不会凭模板选择分配字段或补造样本单据。',
  {existingDraftStatus:draft?.status});
 if(kinds.has('detail')&&!kinds.has('edit')&&noDocument)return pending('READONLY_DETAIL_PLAN_REVIEW',
  '已识别详情页；请按原文审查字段、记录标识和路由，保留只读/查询约束。BIP 标准 PC 普通详情同时需要同实体列表承载，列表列取自详情基本信息、记录进入对应详情；不会为获得单据草案而改成编辑页。');
 if(kinds.has('list')&&noDocument)return pending('LIST_FIELDS_AND_IDENTITY_REVIEW',
  '已识别标准列表；请审查列表字段、记录标识及查询/详情/创建动作对应的页面。列表不会被当成主子表编辑页，未提供记录保持空表。');
 if(noDocument)return pending('PC_PAGE_SCOPE_REVIEW',
  '当前页面范围尚无对应的自动草案。请依据推荐页型拆解页面和字段，不会把只读、查询或看板意图改成编辑页。');
 return draft;
}
