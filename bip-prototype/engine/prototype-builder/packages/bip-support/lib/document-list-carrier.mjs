import {isDeepStrictEqual} from 'node:util';
import {projectDocumentOptions} from './document-field-semantics.mjs';

const copy=value=>structuredClone(value);
const own=(value,key)=>Object.hasOwn(value,key);
const noList=/(?:不需要|无需|不要|禁止|不允许|不支持|不)(?:单独|另外|额外)?(?:生成|显示|提供|创建|新增|增加|使用|展示|带|做)?(?:(?:工作台|看板|流程图)(?:、|和|及|与))*(?:任何|独立|单独|额外)?的?(?:业务|记录|单据|数据)?(?:列表|清单)(?:页面?|入口)?(?=[\s，。；、,;.!！]|以及|或|和|与|及|但|$)/u;
const browseOnly=/(?:列表|清单)(?:页(?:面)?)?(?:为|是)?(?:只读|仅供浏览|只允许浏览|仅允许浏览|仅可浏览)/u;
const detailCreationOnly=/(?:只能|仅能|仅可|只允许|仅允许)(?:在|从)(?:单据)?(?:详情|编辑)页(?:面)?(?:上|中)?(?:新建|新增|创建)|(?:新增|新建|创建)(?:单据|记录)?(?:只能|只|仅)(?:在|从)(?:单据)?(?:详情|编辑)页/u;
const singleRecord=/(?:只|仅)(?:允许|需|要)?(?:操作|处理|生成|编辑|展示|显示|保留|支持)?(?:一[张条笔个]|单[条张笔个]?|当前这?(?:张|条)?)(?:业务)?(?:单据|记录)/u;
const reject=(code,message)=>{throw Object.assign(new Error('BIP_DETAIL_LIST_'+code+': '+message),{code:'BIP_DETAIL_LIST_'+code});};

// Basic-field queries respect renderer limits.
function documentListDefaults(fields){
 const query=[],counts={text:0,date:0,options:0};
 for(const field of fields){
  let item,kind;
  if(field.control==='reference'){
   if(!field.reference?.kind||!field.options?.length)continue;
   item=Object.fromEntries(['key','label','control','reference','referenceObject','referenceScenario','options','optionSource','source','sourceRef'].filter(key=>own(field,key)).map(key=>[key,copy(field[key])]));
   item.type=field.type==='select'?'select':'text';
  }else if(field.control)continue;
  else if(field.type==='date'){kind='date';item={key:field.key,label:field.label,type:'dateRange'};}
  else if(field.options?.length&&field.options.every(option=>typeof option==='string'||!option.children)){
   kind='options';item={key:field.key,label:field.label,options:copy(field.options)};
  }else if(field.type==='text'||field.type==null){kind='text';item={key:field.key,label:field.label,type:'text'};}
  else continue;
  if(kind&&counts[kind]++>=3)continue;
  query.push(item);
 }
 return {fieldKeys:fields.map(field=>field.key),query};
}
function basicFields(detail,entity){
 const declared=entity.fields||[],byKey=new Map(declared.map(field=>[field.key,field]));
 const keys=Array.isArray(detail.config?.groups)
  ?detail.config.groups.filter(group=>group.title==='基本信息').flatMap(group=>(group.fields||[]).map(field=>field.key))
  :(detail.fieldKeys||declared.map(field=>field.key)).filter(key=>!byKey.get(key)?.group||byKey.get(key).group==='基本信息');
 if(!keys.length||new Set(keys).size!==keys.length||keys.some(key=>!byKey.has(key)))
  reject('FIELDS_REVIEW','请核对详情基本信息与实体字段的唯一对应：'+detail.key);
 // Group display overrides must match entity fields.
 const displayKeys=['label','type','options','control','reference','referenceObject','referenceScenario','temporal','optionSource','precision','unit','unitSource','percentage','protectedDisplay'];
 for(const group of detail.config?.groups||[])if(group.title==='基本信息')for(const shown of group.fields||[]){
  const declared=byKey.get(shown.key);
  for(const key of displayKeys)if(own(shown,key)){
   const expected=key==='options'&&declared.options?projectDocumentOptions(declared.options):declared[key];
   if(!isDeepStrictEqual(shown[key],expected))reject('FIELDS_REVIEW','详情基本信息显示定义须与实体字段一致：'+detail.key+'.'+shown.key+'.'+key);
  }
 }
 return keys.map(key=>byKey.get(key));
}

// Shared draft/review/production defaults; no review signature.
export function normalizeBipDetailListCarriers(plan,{source='',preferListEntry=false,listTitle}={}){
 if(plan?.terminal!=='pc'||plan.layout||plan.deliveryProfile==='reference-fidelity')return [];
 const pages=plan.pages||[],changes=[],queries=[],keys=new Set(pages.map(page=>page.key));
 const lists=pages.filter(page=>page.kind==='list'&&!page.config?.treeRecord);
 const explicitQueries=(list)=>{
  const bound=[list.sourceQuote,...(Array.isArray(list.sourceQuotes)?list.sourceQuotes:[])].filter(quote=>typeof quote==='string'&&quote&&source.includes(quote));
  // A list-specific source section still governs even if a draft omits its quote.
  const section=[];
  let active=false;
  for(const line of source.split(/\r?\n/u)){
   const page=line.match(/^\s*#{1,6}\s*页面\s*[：:]\s*(.*?)\s*$/u);
   if(page)active=page[1]===list.title;
   else if(active)section.push(line);
  }
  return [...bound,...section].some(text=>/(?:^|[。；;\n])\s*(?:[-*]\s*)?(?:列表(?:页)?(?:的)?)?(?:查询|筛选)(?:条件|字段)\s*(?:为|是|包括|包含|[：:])/u.test(text));
 };
 for(const list of lists){
  if(own(list,'query')||own(list.config||{},'queryFields'))continue;
  const details=pages.filter(page=>page.key===list.routes?.detail&&page.entity===list.entity&&page.kind==='detail'&&!page.config?.treeRecord);
  if(details.length!==1)continue;
  if(details[0].detailEditPolicy?.mode==='readonly'&&list.actions?.includes('search')&&explicitQueries(list))
   throw Object.assign(new Error('READONLY_SEARCH_QUERY_REQUIRED: 原文已指定查询条件，请在计划中明确映射：'+list.key),{code:'READONLY_SEARCH_QUERY_REQUIRED',details:{page:list.key}});
  if(own(list.config?.tables?.['main-table']||{},'columns'))continue;
  const titles=[list.title,...(lists.length===1?['列表','列表页','列表页面']:[])];
  if(source.split(/[。；;\n]/u).some(clause=>titles.some(title=>title&&clause.trim().startsWith(title)&&/^(?:不需要|无需|不显示|不提供)查询区$/u.test(clause.trim().slice(title.length)))))continue;
  const fields=basicFields(details[0],plan.entities?.[list.entity]||{});
  queries.push({list,query:documentListDefaults((list.fieldKeys||fields.map(field=>field.key)).map(key=>fields.find(field=>field.key===key)).filter(Boolean)).query});
 }
 for(const detail of pages.filter(page=>page.kind==='detail'&&!page.config?.treeRecord)){
  if(pages.some(page=>page.entity===detail.entity&&(['list','tree-list'].includes(page.kind)||page.config?.treeRecord)))continue;
  if(pages.filter(page=>page.entity===detail.entity&&['detail','flow','switch'].includes(page.kind)).length!==1)
   reject('ROUTES_REVIEW','同一实体有多个详情视图，请明确列表与详情的对应：'+detail.entity);
  const entity=plan.entities?.[detail.entity],request=source;
  // Never replace full-source restrictions with page quotations.
  if(noList.test(request))reject('SCOPE_REVIEW','BIP 标准详情需要列表承载；原文明确排除列表，请先核对交付范围：'+detail.key);
  if((entity?.records?.length||0)>1&&singleRecord.test(request))reject('SCOPE_REVIEW','原文限定单条记录但已提供多条，请核对记录选择范围：'+detail.key);
  const fields=basicFields(detail,entity||{}),identity=fields.find(field=>field.key===entity?.identity);
  if(!identity?.sourceQuote||!source.includes(identity.sourceQuote))
   reject('IDENTITY_REVIEW','列表记录标识须来自详情基本信息和原文字段：'+detail.key);
  if(identity.linkTarget&&(identity.linkTarget.relation!=='same-record'||identity.linkTarget.entity!==detail.entity||identity.linkTarget.page!==detail.key))
   reject('IDENTITY_REVIEW','记录标识已有不同跳转，请保留原声明并核对列表入口：'+detail.key);
  if(detail.routes?.list)reject('ROUTES_REVIEW','详情的列表路由未指向同实体列表：'+detail.key);
  const editors=pages.filter(page=>page.entity===detail.entity&&page.kind==='edit');
  const edit=detail.routes?.edit?editors.find(page=>page.key===detail.routes.edit):editors.length===1?editors[0]:null;
  if(edit?.routes&&own(edit.routes,'list'))
   reject('ROUTES_REVIEW','编辑页已声明列表路由，请核对自动补全列表与原路由的对应：'+edit.key);
  const readonly=detail.detailEditPolicy?.mode==='readonly',canSave=edit?.actions?.some(action=>action==='save'||action==='save-next');
  const allowCreate=canSave&&edit.actions.includes('create')&&(!readonly||detail.actions?.includes('create'))&&!browseOnly.test(request)&&!detailCreationOnly.test(request);
  const allowEdit=canSave&&!readonly&&detail.actions?.includes('edit')&&!browseOnly.test(request);
  const base=detail.key.replace(/Detail$/u,'')+'List';
  let key=base,suffix=2;while(keys.has(key))key=base+suffix++;
  keys.add(key);
  const title=listTitle||detail.title.replace(/(?:详情(?:页面|页)?|浏览(?:页面|页)?)$/u,'')+'列表';
  const list={key,title,kind:'list',entity:detail.entity,...documentListDefaults(fields),
   actions:['browse',...(allowCreate?['create']:[]),...(allowEdit?['edit']:[])],sourceQuote:detail.sourceQuote,
   routes:{detail:detail.key,...(allowCreate||allowEdit?{edit:edit.key}:{})},config:{linkNavigationRequired:true}};
  changes.push({detail,identity,edit,list});
 }
 // Validate all candidates before mutation; explicit configuration wins.
 for(const {detail,identity,edit,list} of changes){
  identity.display='link';
  identity.linkTarget={entity:detail.entity,page:detail.key,relation:'same-record',sourceQuote:identity.sourceQuote};
  detail.routes={...detail.routes,list:list.key};
  detail.actions=[...new Set([...(detail.actions||[]),'return'])];
  if(edit)edit.routes={...edit.routes,detail:edit.routes?.detail||detail.key,list:list.key};
  pages.push(list);
  if(!plan.entry||plan.entry===detail.key||preferListEntry)plan.entry=list.key;
 }
 for(const {list,query} of queries)list.query=query;
 return changes.map(({list})=>list.key);
}
