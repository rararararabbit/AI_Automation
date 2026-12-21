import {documentDefinitionSource,inferFieldSemantics,documentOperationIntent} from './document-field-semantics.mjs';

const detailMode=kind=>['mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'].includes(kind);
export const mobileEntityKey=value=>typeof value==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]*$/u.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const clean=value=>value.replace(/^[ \t]*[-*][ \t]+/u,'').trim();
const namePattern=/^([^\s：:，,。；;]{1,32}?(?:列表(?:页)?|详情(?:页)?(?:[-－]浏览态)?|浏览态))(?=只读|显示|展示|支持|包含|按|[，,])/u;

// Named page sections take precedence. Some requirements describe the two pages in one sentence.
export function implicitMobileSections(source){
 const clauses=documentDefinitionSource(source).split(/[。；;\r\n]/u).map(clean).filter(Boolean);
 const named=clauses.filter(value=>namePattern.test(value)&&!value.startsWith('#'));
 return named.some(v=>/列表/u.test(namePattern.exec(v)[1]))&&named.some(v=>/详情|浏览态/u.test(namePattern.exec(v)[1]))?named:[];
}
export function mobilePageTitle(heading){
 return namePattern.exec(heading)?.[1]||heading;
}
export function mobilePageKind(title,source){
 const subject=title.split(/[。；;，,\n]/u)[0].trim();
 const requested=subject.replace(/(?:不要|不带|无需|不需要|无)(?:工作台|首页|看板|仪表板)/gu,'');
 if(/看板|仪表板|dashboard/iu.test(requested))return 'mobile-dashboard';
 if(/工作台|首页/u.test(requested))return 'mobile-workbench';
 if(/三栏|左树/u.test(requested))return null;
 if(/列表|台账/u.test(requested)&&!/返回列表|进入列表/u.test(requested))return 'mobile-list-card';
 if(/流式/u.test(requested))return 'mobile-detail-flow-browse';
 if(/浏览态|只读详情|单据浏览/u.test(requested))return 'mobile-detail-browse';
 const text=documentDefinitionSource(source);
 if(/详情|编辑|新增|表单/u.test(requested)){
  const intent=documentOperationIntent(text);
  if(intent.readonly||/(?:详情(?:页面|页)?(?:为|是)?只读|^(?:只读(?:业务)?详情)|(?:详情页|该页面|本页)(?:只|仅)(?:用于|允许|支持|供)?(?:查看|浏览))/mu.test(text))return 'mobile-detail-browse';
  return 'mobile-detail-edit';
 }
 if(/详情(?:页面|页)?(?:为|是)?只读|只读详情/u.test(text))return 'mobile-detail-browse';
 if(/(?:制作|生成|构建)(?:移动端|手机端)?[^。；;\n]{0,20}(?:看板|仪表板)/u.test(text))return 'mobile-dashboard';
 return null;
}

function pageFields(text,source){
 const fields=new Map(),format={文本:'text',金额:'money',数字:'number',日期:'date',备注:'textarea',开关:'switch'};
 const add=(key,label,type,quote)=>{if(!fields.has(label))fields.set(label,{key,label,type,sourceQuote:quote});};
 for(const line of text.split(/\r?\n/u)){
  const cells=clean(line).replace(/^\||\|$/gu,'').split('|').map(v=>v.trim());
  if(cells.length>=3&&mobileEntityKey(cells[0])&&Object.hasOwn(format,cells[2])){
   add(cells[0],cells[1],format[cells[2]],line.trim());
  }
 }
 for(const m of text.matchAll(/(?:显示|展示|字段(?:分别)?(?:为|是|有|包括|包含)?[：:]?)[ \t]*([^，,。；;\r\n|]+)/gu)){
  for(const raw of m[1].split(/[、及和与]/u)){
   const label=raw.trim();if(!/^[\p{L}\p{N}_（）()]{1,18}$/u.test(label)||/支持|进入|页面|点击|数据|明细$|列表$/u.test(label))continue;
   const field=inferFieldSemantics(label,{source,terminal:'mobile',scope:'header'});
   // Bare labels never supply a dictionary, default, reference target or business record.
   const type=['money','number','date','textarea'].includes(field.proposedType)?field.proposedType:'text';
   add(field.key,label,type,label);
  }
 }
 return [...fields.values()];
}

// A dashboard draft only compiles metrics and dimensions named in the requirement.
function dashboardFromText(text,fields,pageKeys){
 const field=name=>fields.find(item=>item.label===name.trim()||item.key===name.trim());
 const filters=[],metrics=[],charts=[];
 for(const sentence of text.split(/[。；;\r\n]/u).map(clean)){
  const global=/^全局筛选[：:]\s*(.+)$/u.exec(sentence);
  if(global)for(const name of global[1].split(/[、，,]/u)){const f=field(name);if(!f)return null;filters.push({key:f.key,label:f.label});}
  const metric=/^指标[：:]\s*(.+?)[＝=]\s*(.+?)(?:的)?(合计|求和|记录数|计数)$/u.exec(sentence);
  if(metric){
   const f=field(metric[2]);if(!f)return null;
   metrics.push({key:'metric'+(metrics.length+1),label:metric[1].trim(),field:f.key,aggregate:/合计|求和/u.test(metric[3])?'sum':'count'});
  }
  const chart=/^(?:图表[：:]\s*)?(?:(.+?)[＝=]\s*)?按(.+?)(?:汇总|统计)(.+?)(?:的|，?\s*绘制)(柱状图|折线图)(?:\s*(?:→|->)\s*(.+))?$/u.exec(sentence);
  if(chart){
   const dim=field(chart[2]),measure=field(chart[3]);if(!dim||!measure)return null;
   const target=chart[5]?pageKeys.get(chart[5].trim()):null;
   if(chart[5]&&!target)return null;
   charts.push({key:'chart'+(charts.length+1),title:chart[1]?.trim()||sentence,dimension:dim.key,measure:measure.key,aggregate:'sum',type:chart[4]==='折线图'?'line':'bar',...(target?{detailPage:target}:{})});
  }
 }
 return metrics.length||charts.length?{filters,metrics,charts}:null;
}

export function buildStandaloneMobileDraft(recommendation,{source,requirement,name,routeKeys}){
 const pending=[{code:'SEMANTIC_REVIEW_REQUIRED',reason:'逐页核对字段、实体、授权动作和路由，再完成业务审查。'}];
 const pages=recommendation.pages||[],supported=new Set(['mobile-list-card','mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse','mobile-dashboard']);
 if(!pages.length||pages.some(p=>!supported.has(p.kind)))return {status:'UNSUPPORTED_SCOPE',plan:null,pending:[...pending,{code:'MOBILE_PAGE_MODE_REQUIRED',reason:'当前输入仍包含待确认的移动页型。'}]};
 const property=(text,label)=>text.split(/\r?\n/u).map(clean).find(line=>line.startsWith(label+'：'))?.slice(label.length+1).trim();
 const plainPageTitle=page=>page.title.replace(/^(?:标准)?(?:移动端|移动)/u,'').replace(/(?:只读)?(?:列表页?|详情页?|浏览态|看板|仪表板)$/u,'');
 const note=(code,reason,sourceQuote)=>pending.push({code,reason,sourceQuote});
 const plan={version:1,name:name||'mobile-pages',title:pages[0].title,requirement,terminal:'mobile',frame:'none',entry:'page-1',
  semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:[]},entities:{},pages:[]};
 const lists=pages.filter(p=>p.kind==='mobile-list-card');
 const byTitle=new Map(pages.map((p,i)=>[p.title,'page-'+(i+1)]));
 if(byTitle.size!==pages.length)return {status:'UNSUPPORTED_SCOPE',plan:null,pending:[...pending,{code:'DUPLICATE_PAGE_TITLE',reason:'页面标题重复，无法绑定路由。'}]};
 const owner=new Map();
 for(const page of pages){
  const matches=lists.filter(list=>list===page||property(page.sourceQuote,'返回列表')===list.title||property(list.sourceQuote,'打开详情')===page.title||
   (plainPageTitle(page)&&plainPageTitle(page)===plainPageTitle(list))||
   (detailMode(page.kind)&&list.sourceQuote.includes(page.title)&&/点击|点记录|打开|浏览/u.test(list.sourceQuote)));
  if(matches.length>1)note('MOBILE_ROUTE_REQUIRES_REVIEW','存在多个可能关联的列表，需声明明确目标。',page.sourceQuote);
  owner.set(page,page.kind==='mobile-list-card'?page:matches.length===1?matches[0]:page);
 }
 for(const page of pages){
  const sourceQuote=page.sourceQuote,key=byTitle.get(page.title),list=page.kind==='mobile-list-card';
  const explicitEntity=property(sourceQuote,'数据集');
  if(explicitEntity&&!mobileEntityKey(explicitEntity))note('MOBILE_ENTITY_REQUIRES_REVIEW','需使用有效的数据集标识。',sourceQuote);
  const entity=mobileEntityKey(explicitEntity)?explicitEntity:'data'+(pages.indexOf(owner.get(page))+1);
  const data=plan.entities[entity]??={identity:null,fields:[],records:[]};
  const localFields=pageFields(sourceQuote,source);
  for(const field of localFields){
   const current=data.fields.find(existing=>existing.key===field.key);
   if(!current)data.fields.push(field);
   else if(current.label!==field.label||current.type!==field.type)note('MOBILE_ENTITY_CONFLICT','共享字段的名称或类型冲突：'+field.key,sourceQuote);
  }
  const declared=property(sourceQuote,'记录标识');
  if(declared){
   const field=data.fields.find(f=>f.key===declared||f.label===declared);
   if(!field||data.identity&&data.identity!==field.key)note('MOBILE_IDENTITY_REQUIRES_REVIEW','标识字段不存在或与同实体的另一页存在冲突。',sourceQuote);
   else data.identity=field.key;
  }
  for(const line of sourceQuote.split(/\r?\n/u).map(clean).filter(line=>line.startsWith('模拟记录：'))){
   try{const row=JSON.parse(line.slice('模拟记录：'.length));if(!row||typeof row!=='object'||Array.isArray(row))throw Error();data.records.push(row);}
   catch{note('INVALID_SAMPLE_RECORD','模拟记录需要原文中的 JSON 对象。',line);}
  }
  const model={key,title:page.title,kind:page.kind,entity,actions:[],sourceQuote};
  if(localFields.length)model.fieldKeys=localFields.map(f=>f.key);
  const details=pages.filter(p=>detailMode(p.kind)&&owner.get(p)===page);
  if(list&&details.length===1){model.routes={detail:byTitle.get(details[0].title)};model.actions.push('browse');}
  if(detailMode(page.kind)){
   if(page.kind!=='mobile-detail-edit'){
    model.actions.push('browse');
    const sourceBody=documentDefinitionSource(sourceQuote);
    const counts=[...sourceBody.matchAll(/(?:默认|初始)(?:只|仅)?(?:显示|展示|露出)(?:前)?\s*([1-9]\d*)\s*(?:个(?:字段)?|条(?:字段)?|行)/gu)].map(match=>Number(match[1]));
    const all=/(?:默认|初始|浏览态|基础信息区)(?:字段)?(?:全部|全量)展开|(?:所有|全部)字段(?:默认)?展开|(?:默认|初始)(?:显示|展示)全部字段/u.test(sourceBody);
    if(new Set(counts).size>1||(all&&counts.length))note('MOBILE_FOLD_SCOPE_CONFLICT','同一详情声明了不同的默认折叠方式。',sourceQuote);
    else if(all)model.visibleFieldsLimit='all';
    else if(counts.length)model.visibleFieldsLimit=counts[0];
    if(/展开|查看更多|分组折叠/u.test(sourceQuote)||counts.length)model.actions.push('expand');
    if(/(?:支持|允许|可)[^。；;\n]{0,20}打印/u.test(sourceQuote))model.actions.push('print');
    if(/明细/u.test(sourceQuote))note('MOBILE_COLLECTIONS_REQUIRE_REVIEW','按原文核对明细集合及汇总规则。',sourceQuote);
   }
   else for(const [word,action]of [['保存','save'],['取消','cancel']])if(sourceQuote.includes(word))model.actions.push(action);
   if(owner.get(page)!==page){model.routes={list:byTitle.get(owner.get(page).title)};model.actions.push('return');}
  }
  if(list&&/搜索/u.test(sourceQuote)){
   const named=property(sourceQuote,'搜索字段')?.split(/[,，、]/u).map(v=>v.trim());
   const fields=data.fields.filter(f=>named?named.includes(f.key)||named.includes(f.label):sourceQuote.includes('搜索'+f.label));
   if(fields.length){model.searchFields=fields.map(f=>f.key);model.actions.push('search');}else note('MOBILE_SEARCH_FIELDS_REQUIRED','搜索需要明确已声明的字段。',sourceQuote);
  }
  if(list&&/层级列表|逐级下钻/u.test(sourceQuote)){
   const findField=value=>data.fields.find(f=>f.key===value||f.label===value)?.key;
   const parent=findField(property(sourceQuote,'上级字段')),label=findField(property(sourceQuote,'名称字段'));
   if(parent&&label)model.hierarchy={parentField:parent,labelField:label};
   else note('MOBILE_HIERARCHY_BINDING_REQUIRED','指定同实体的上级字段、名称字段与稳定记录标识，才可按层级浏览。',sourceQuote);
  }
  if(list&&/H5自建(?:的)?列表详情双栏|H5独立分栏/iu.test(sourceQuote))model.adaptive='list-detail';
  if(page.kind==='mobile-dashboard'){
   const config=property(sourceQuote,'看板配置');
   try{
    model.dashboard=config?JSON.parse(config):dashboardFromText(sourceQuote,data.fields,routeKeys||byTitle);
    if(!model.dashboard||!Array.isArray(model.dashboard.charts)||!Array.isArray(model.dashboard.metrics))throw Error();
    model.actions.push('browse');
    if(model.dashboard.filters?.length||model.dashboard.charts.some(chart=>chart.filters?.length))model.actions.push('filter');
    if(model.dashboard.charts.some(chart=>chart.detailPage))model.actions.push('drill');
    for(const chart of model.dashboard.charts)if((routeKeys||byTitle).has(chart.detailPage))chart.detailPage=(routeKeys||byTitle).get(chart.detailPage);
   }
   catch{delete model.dashboard;note('MOBILE_DASHBOARD_BINDINGS_REQUIRED','核对指标口径、维度、事实、筛选与明细目标后配置移动仪表板。',sourceQuote);}
  }
  plan.pages.push(model);
 }
 for(const [key,data] of Object.entries(plan.entities)){
  if(!data.identity)data.identity=data.fields.find(f=>/(?:编号|编码|ID|标识)$/iu.test(f.label))?.key??null;
  if(!data.fields.length||!data.identity)note('MOBILE_FIELDS_REQUIRE_REVIEW','补全实体 '+key+' 的字段及稳定标识。',plan.pages.find(p=>p.entity===key).sourceQuote);
 }
 const skip=/本次(?:不生成|无需|不需要)(?:业务)?流程图/u.exec(source);
 if(skip)plan.businessFlowDiagram={choice:'skip',sourceQuote:skip[0]};
 else note('DIAGRAM_SCOPE_REQUIRES_REVIEW','核对是否生成业务流程图及其原文依据。',pages[0].sourceQuote);
 plan.semanticReview.unresolved=pending.map(x=>x.reason);
 return {status:'REQUIRES_AGENT_REVIEW',plan,pending};
}
