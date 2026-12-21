import crypto from 'node:crypto';
import {suggestStandardListFields,suggestedPlanField,documentOperationIntent} from './document-field-semantics.mjs';
import {draftDiagramChoice} from './document-plan-draft.mjs';
import {validateUsageIntent,applyUsageIntent} from './usage-intent.mjs';
const copy=value=>structuredClone(value);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const pendingItem=(code,message,extra={})=>({code,message,...extra});

// One affirmative/negative prefix governs only its bounded flat action list.
// Slash is punctuation, not a reason to invent a master/detail document recipe.
export function standardListActions(source){
 const atom='(?:高级查询|查询|详情|浏览|查看|新增|新建|编辑|修改|删除)(?:页面|页)?';
 const expression=new RegExp('(需要|支持|提供|具备|要求|要能|可以|允许|禁止|不允许|不支持|不需要|无需|不要)[ \\t]*('+atom+'(?:[ \\t]*(?:[/／、，,]|以及|和|及|与)[ \\t]*'+atom+')*)(?:功能|操作|按钮)?(?=[。；;，,\\r\\n]|$)','gu');
 const yes=new Set(),no=new Set(),evidence=[];
 for(const match of String(source).matchAll(expression)){
  const negative=/禁止|不允许|不支持|不需要|无需|不要/u.test(match[1]);
  const names=[...match[2].matchAll(/高级查询|查询|详情|浏览|查看|新增|新建|编辑|修改|删除/gu)].map(m=>({高级查询:'advanced-search',查询:'search',详情:'browse',浏览:'browse',查看:'browse',新增:'create',新建:'create',编辑:'edit',修改:'edit',删除:'delete'})[m[0]]);
  names.forEach(key=>(negative?no:yes).add(key));evidence.push({actions:names,negative,sourceQuote:match[0]});
 }
 return {actions:[...yes].filter(key=>!no.has(key)),prohibited:[...no],conflicts:[...yes].filter(key=>no.has(key)),evidence};
}

export function buildStandardListPlanDraft(recommendation,options={}){
 const source=String(options.source??recommendation?.pages?.map(page=>page.sourceQuote||'').join('\n')??'');
 const pages=recommendation?.pages||[];
 if(pages.length!==1||pages.some(page=>page.recipe||!['list','detail','edit'].includes(page.kind))||pages.filter(page=>page.kind==='list').length!==1)return null;
 const intake=suggestStandardListFields(source);
 if(!intake.hasDeclaration)return null;
 const pending=intake.pending.map(item=>pendingItem(item.code,item.message||'核对重复或歧义字段声明。',item));
 if(/(?:不需要|无需|不要|不做|不生成|不提供|禁止)(?:生成|制作|提供|交付)?[^。；;，,\r\n]{0,20}?(?:列表|台账)(?:页面|页)?(?=[，,。；;：:\s]|$)/u.test(intake.definitions))return {version:1,status:'NEEDS_SCOPE_REVIEW',plan:null,pending:[pendingItem('LIST_PAGE_SCOPE_REVIEW','原文明确排除或冲突声明列表页面，先核对页面范围；字段声明不能覆盖交付范围限制。',{sourceQuote:source})],requirementSha256:recommendation.requirementSha256};
 if(!intake.fields.length)return {version:1,status:'NEEDS_SCOPE_REVIEW',plan:null,pending:[pendingItem('LIST_FIELDS_REQUIRED','补齐原文明示的列表字段，再按当前来源绑定编写标准列表计划；查询条件不能替代业务列。')],requirementSha256:recommendation.requirementSha256};
 const actionScope=standardListActions(intake.definitions),intent=documentOperationIntent(intake.definitions,{declaredFields:intake.fields});
 const requested=actionScope.actions,actions=intent.readonly?requested.filter(action=>['browse','search','advanced-search'].includes(action)):requested;
 if(actionScope.conflicts.length||intent.readonly&&requested.some(action=>['create','edit','delete'].includes(action)))pending.push(pendingItem('LIST_ACTION_SCOPE_REVIEW','存在真实只读声明或动作允许/禁止冲突；草案保留只读范围，须按原文裁定写入动作。',{sourceQuote:source,requested,prohibited:actionScope.prohibited}));
 if(!actionScope.evidence.length)pending.push(pendingItem('LIST_ACTIONS_REVIEW','核对本列表的详情、新增、编辑、删除范围；未识别到直接动作声明时不擅自增加写操作。',{sourceQuote:source}));
 const name=options.name||'standard-list',entityKey='records',listKey='RecordList',detailKey='RecordDetail',editKey='RecordEdit';
 const title=intake.title||pages.find(page=>page.kind==='list').title||'列表';
 const fields=intake.fields.map(field=>{
  const result=suggestedPlanField(field);
  for(const key of ['options','optionSource'])if(field[key]!=null)result[key]=copy(field[key]);
  return result;
 });
 const query=[],queryMapping=[],queryKeys=new Set();
 for(const item of intake.queries){
  let matches=fields.filter(field=>field.label===item.label),proposed=false;
  if(!matches.length){matches=fields.filter(field=>field.label===item.label+'名称');proposed=matches.length===1;}
  if(matches.length!==1||queryKeys.has(matches[0]?.key)){
   pending.push(pendingItem('LIST_QUERY_BINDING_REQUIRED','查询条件必须独立绑定到实际业务字段；不得擅自合并或新增业务列。',{label:item.label,sourceQuote:item.label,candidates:fields.filter(field=>field.label.startsWith(item.label)).map(field=>({key:field.key,label:field.label}))}));continue;
  }
  const field=matches[0];queryKeys.add(field.key);
  const control={key:field.key,label:item.label};
  if(field.type==='select'&&field.options?.length){control.options=copy(field.options);}
  else if(field.type==='date'||field.control==='temporal'&&field.temporal?.range){control.type='dateRange';}
  else control.type='text';
  query.push(control);queryMapping.push({label:item.label,key:field.key,sourceQuote:item.label,source:{kind:'text',start:item.start,end:item.end},status:proposed?'PROPOSED_REQUIRES_REVIEW':'DECLARED_REQUIRES_REVIEW'});
  if(proposed||/(?:公司|工厂|部门|组织|期间|账期)$/u.test(item.label)&&!field.temporal&&!field.options?.length)pending.push(pendingItem('LIST_QUERY_CONTROL_REVIEW','保留独立查询项；核对其业务字段绑定、参照档案和控件形态。当前文字控件仅为待审占位，不代表已确认参照或期间类型。',{label:item.label,key:field.key,sourceQuote:item.label}));
 }
 if(!query.length&&actions.some(action=>['search','advanced-search'].includes(action)))pending.push(pendingItem('LIST_QUERY_FIELDS_REVIEW','原文要求查询但未明确实际查询字段；请按原文或实际澄清配置独立 query，不能只放查询按钮或从列表列猜查询范围。',{sourceQuote:source}));
 const hasDetail=actions.includes('browse'),hasEditor=actions.some(action=>['create','edit'].includes(action));
 const list={key:listKey,title,kind:'list',entity:entityKey,fieldKeys:fields.map(field=>field.key),query,
  actions:[...(query.length?['search',...(actions.includes('advanced-search')?['advanced-search']:[])]:[]),...actions.filter(action=>!['search','advanced-search'].includes(action))],sourceQuote:source,
  routes:{...(hasDetail?{detail:detailKey}:{}),...(hasEditor?{edit:editKey}:{})}};
 const planPages=[list];
 if(hasDetail){
  const editable=actions.includes('edit');
  planPages.push({key:detailKey,title:title+'详情',kind:'detail',entity:entityKey,sourceQuote:source,
   detailEditPolicy:{mode:editable?'editable':'readonly',sourceQuote:source},
   actions:[...(editable?['edit']:[]),'return'],routes:{list:listKey,...(editable?{edit:editKey}:{})}});
  if(!editable)pending.push(pendingItem('LIST_DETAIL_POLICY_REVIEW','详情未启用编辑；核对真实只读完整句或补齐可编辑详情与编辑页，不能用缺少动作推定只读业务。',{sourceQuote:source}));
  pending.push(pendingItem('LIST_LINK_FIELD_REVIEW','查看动作已指向同一记录详情；若需业务列下划线入口，审查实际显示字段并绑定 same-record，内部 id 不得成为业务列。',{fields:fields.map(({key,label})=>({key,label}))}));
 }
 if(hasEditor)planPages.push({key:editKey,title:title+'编辑',kind:'edit',entity:entityKey,sourceQuote:source,actions:['save','cancel','return'],routes:{list:listKey,...(hasDetail?{detail:detailKey}:{})}});
 pending.unshift(pendingItem('SEMANTIC_REVIEW_REQUIRED','这是未签署的可审查草案。逐项核对原文、字段、独立查询、参照来源及动作后，通过现有 review entry 和 apply-review 续接。'));
 pending.push(pendingItem('LIST_FIELD_RULES_REVIEW','核对新增/编辑字段范围、数值类型、精度和必填规则；原文未声明的规则不推定。',{fields:fields.map(({key,label})=>({key,label}))}));
 pending.push(pendingItem('LIST_IDENTITY_REVIEW','运行时 id 只用于同一记录路由和存储，不添加到业务字段、表头或查询；未推定任何业务唯一键。'));
 pending.push(pendingItem('LIST_SOURCE_DATA_REVIEW','未提供并审查实际业务记录时保持 records:[]；公司、工厂、期间候选和业务演示行均未捏造。'));
 const usageIntent=validateUsageIntent(options.usageIntent,{source:options.source});
 const plan={version:1,name,terminal:'pc',title,requirement:options.requirement||'requirements.md',frame:'workbench',theme:options.theme||'red',
  semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:[]},
  entities:{[entityKey]:{identity:'id',fields,records:[]}},pages:planPages,entry:listKey,
  requirementAttestation:{delivered:'PARTIAL',reason:'可审查标准列表草案，尚未签署语义审查、宿主测试或完整交付。'}};
 applyUsageIntent(plan,usageIntent,{source:options.source});
 const diagram=draftDiagramChoice(options,recommendation.requirementSha256);
 if(diagram.decision)plan.businessFlowDiagram=diagram.decision;
 else pending.push(pendingItem('FLOW_DIAGRAM_CHOICE','生成前按实际选择填写流程图 generate/skip；草案不代替用户确认。'));
 plan.semanticReview.unresolved=pending.map(item=>item.message);
 return {version:1,status:'DRAFT_REQUIRES_REVIEW',plan,pending,requirementSha256:recommendation.requirementSha256||hash(source),
  ...(diagram.evidence?{businessFlowDiagramEvidence:diagram.evidence}:{}),
  fieldMapping:intake.fields.map(field=>({key:field.key,label:field.label,type:field.proposedType,sourceQuote:field.sourceQuote,source:copy(field.source)})),
  queryMapping,requestedQueries:copy(intake.queries),actionEvidence:actionScope.evidence,
  defaults:{records:'empty; no invented business rows',identity:'internal runtime id outside business fields',inferredRequired:false,inferredUnique:false,inferredPrecision:false},
  note:'Draft creation retains unresolved source questions and does not approve or materialize a delivery.'};
}
