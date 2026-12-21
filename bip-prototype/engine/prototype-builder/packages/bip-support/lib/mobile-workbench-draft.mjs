import {inspectMobileVoucherStatuses} from './mobile-status-planning.mjs';
import {buildStandaloneMobileDraft,mobileEntityKey} from './mobile-page-draft.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import {bindWorksheetFacts} from './requirement-input-planning.mjs';

const trimmed = line => line.replace(/^\s*[-*]\s*/, '').trim();
const xml = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g,'') || 'mobile-workbench';
const formats = {文本:'text', 金额:'money', 数字:'number', 日期:'date'};

export function buildMobileWorkbenchDraft(recommendation, {requirement,name,source,planFile,project,parsedInput}) {
  const statusReview=inspectMobileVoucherStatuses({source});
  if(statusReview.pending.length)return {status:'NEEDS_STATUS_CLARIFICATION',plan:null,pending:statusReview.pending,statusReview};
  const suggestions = recommendation.pages;
  const homes = suggestions.filter(page => page.kind === 'mobile-workbench');
  const pending = [{code:'SEMANTIC_REVIEW_REQUIRED',reason:'核对页面组件、操作、模拟数据、跳转与流程图后，另存已审查计划。'}];
  const sheet=bindWorksheetFacts(parsedInput,source);
  if(sheet){
    const reject=reason=>({status:'NEEDS_SOURCE_REVIEW',plan:null,pending:[{code:'MOBILE_WORKSHEET_REVIEW',reason}]});
    if(sheet.error)return reject(sheet.error);
    const request=sheet.request;
    if(!/列表/u.test(request)||!/只读详情/u.test(request)||!sheet.identity||homes.length)return reject('请明确移动列表、只读详情与唯一的记录标识；工作台和编辑表单需单独规划。');
    if(sheet.records.some(row=>typeof row[sheet.identity]!=='string'))return reject('移动记录标识必须是文本。');
    const fields=sheet.fields.map(({key,label,type,sourceQuote})=>({key,label,type,sourceQuote}));
    const records=sheet.records.map(({id,...row})=>row);
    const identity=fields.find(field=>field.key===sheet.identity),search=request.includes('按'+identity.label+'搜索');
    const title=/生成(?:移动端)?[“「"]?([^。，“”「」"\n]{1,35}?列表)/u.exec(request)?.[1]||'单据列表';
    const plan={version:1,name:slug(name),terminal:'mobile',title,requirement,frame:'none',entry:'list',
      semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:pending.map(item=>item.reason)},
      entities:{documents:{identity:identity.key,fields,records}},pages:[
        {key:'list',title,kind:'mobile-list-card',entity:'documents',actions:[...(search?['search']:[]),'browse'],routes:{detail:'detail'},...(search?{searchFields:[identity.key]}:{}),sourceQuote:request.trim()},
        {key:'detail',title:title.replace(/列表$/u,'详情'),kind:'mobile-detail-browse',entity:'documents',actions:['browse','return'],routes:{list:'list'},sourceQuote:request.trim()}
      ]};
    if(/(?:不需要|不生成|无需)[^。；\n]*流程图/u.test(request))plan.businessFlowDiagram={choice:'skip'};
    return {status:'REQUIRES_AGENT_REVIEW',plan,pending,fieldMapping:sheet.fields,recordSources:sheet.recordSources};
  }
  if (!homes.length) return buildStandaloneMobileDraft(recommendation,{source,requirement,name});
  if (homes.length !== 1) return {status:'UNSUPPORTED_SCOPE',plan:null,pending:[...pending,{code:'ONE_WORKBENCH_REQUIRED',reason:'移动工作台草案需要唯一工作台入口。'}]};
  const keys = new Map(suggestions.map((page, index) => [page.title, page === homes[0] ? 'workbench' : 'page-' + (index + 1)]));
  if (keys.size !== suggestions.length) return {status:'UNSUPPORTED_SCOPE',plan:null,pending:[...pending,{code:'DUPLICATE_PAGE_TITLE',reason:'应用跳转按页面标题绑定，标题需要唯一。'}]};
  const report = (code, reason, sourceQuote) => pending.push({code,reason,sourceQuote});
  const parts = page => page.sourceQuote.split(/\r?\n/);
  const property = (page, label) => parts(page).map(trimmed).find(line => line.startsWith(label+'：'))?.slice(label.length + 1).trim();
  const resolve = (title, line, kind) => {
    const page = suggestions.find(item => item.title === title && item.kind === kind);
    if (!page) report('ROUTE_REQUIRES_TARGET', '补全或修正目的页面：'+title, line);
    return page ? keys.get(page.title) : undefined;
  };
  const plan = {version:1,name:slug(name),terminal:'mobile',title:homes[0].title,requirement,entry:'workbench',frame:'none',
    semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:[]},entities:{},pages:[]};

  function registerEntity(entity,schema,quote){
    const current=plan.entities[entity];
    if(!current){plan.entities[entity]=schema;return;}
    if(current.identity&&schema.identity&&current.identity!==schema.identity)report('MOBILE_ENTITY_CONFLICT','同一数据集声明了不同的记录标识。',quote);
    current.identity??=schema.identity;
    for(const field of schema.fields){
      const existing=current.fields.find(item=>item.key===field.key);
      if(!existing)current.fields.push(field);
      else if(existing.label!==field.label||existing.type!==field.type)report('MOBILE_ENTITY_CONFLICT','共享字段的名称或类型不一致：'+field.key,quote);
    }
    for(const row of schema.records){
      const existing=current.identity&&current.records.find(item=>item[current.identity]===row[current.identity]);
      if(!existing)current.records.push(row);
      else if(JSON.stringify(row)!==JSON.stringify(existing))report('MOBILE_ENTITY_CONFLICT','同一标识的记录有冲突。',quote);
    }
  }

  for (const suggestion of suggestions.filter(page => page !== homes[0])) {
    const {title,kind,sourceQuote} = suggestion, key = keys.get(title);
    if(kind==='mobile-dashboard'){
      const {plan:document,pending:notes}=buildStandaloneMobileDraft({pages:[suggestion]},{source,requirement,name,routeKeys:keys});
      const declared=property(suggestion,'数据集');
      const entity=mobileEntityKey(declared)?declared:key;
      const dashboard={...document.pages[0],key,entity};
      for(const chart of dashboard.dashboard?.charts||[])if(chart.detailPage&&keys.has(chart.detailPage))chart.detailPage=keys.get(chart.detailPage);
      registerEntity(entity,Object.values(document.entities)[0],sourceQuote);
      plan.pages.push(dashboard);
      pending.push(...notes.filter(item=>!['SEMANTIC_REVIEW_REQUIRED','DIAGRAM_SCOPE_REQUIRES_REVIEW'].includes(item.code)));
      continue;
    }
    if (!['mobile-list-card','mobile-detail-browse','mobile-detail-flow-browse'].includes(kind)) {
      report('PAGE_REQUIRES_REVIEW','补全该页面的标准页型、字段及操作。',sourceQuote);
      continue;
    }
    const list = kind === 'mobile-list-card';
    const listTitle = property(suggestion, '返回列表');
    const listKey = listTitle && resolve(listTitle, sourceQuote, 'mobile-list-card');
    const declared=property(suggestion,'数据集')||(!list&&listKey?property(suggestions.find(item=>keys.get(item.title)===listKey),'数据集'):null);
    if(declared&&!mobileEntityKey(declared))report('MOBILE_ENTITY_REQUIRES_REVIEW','需使用有效的数据集标识。',sourceQuote);
    const entity=mobileEntityKey(declared)?declared:(list?key:listKey);
    const page = {key,title,kind,entity,actions:list ? [] : ['browse'],sourceQuote};
    if (list) {
      const fields = [];
      const records = [];
      for (const line of parts(suggestion)) {
        if (/^\s*\|/.test(line)) {
          const [field,label,type] = line.trim().slice(1).split('|').map(value=>value.trim());
          if (/^[A-Za-z][A-Za-z0-9_]*$/.test(field) && label && Object.hasOwn(formats,type)) fields.push({key:field,label,type:formats[type],sourceQuote:line});
        }
        const sample = /^模拟记录：(.+)$/.exec(trimmed(line));
        if (sample) {
          try {
            const record = JSON.parse(sample[1]);
            if (!record || typeof record !== 'object' || Array.isArray(record)) throw Error('expected object');
            records.push(record);
          } catch { report('INVALID_SAMPLE_RECORD','模拟记录需要一个 JSON 对象。',line); }
        }
      }
      const identity = property(suggestion, '记录标识');
      if (!fields.some(field=>field.key===identity)) report('LIST_FIELDS_REQUIRES_REVIEW','补齐字段表与记录标识。',sourceQuote);
      registerEntity(entity,{identity,fields,records},sourceQuote);
      const search = (property(suggestion, '搜索字段') || '').split(/[,，、]/).map(value=>value.trim()).filter(Boolean);
      if (search.length) {
        page.searchFields = search;
        page.actions.push('search');
        if (search.some(key=>!fields.some(field=>field.key===key))) report('SEARCH_FIELD_REQUIRES_REVIEW','搜索字段需要在当前列表字段表中声明。',sourceQuote);
      }
      const detail = property(suggestion, '打开详情');
      if (detail) {
        const detailKind = suggestions.find(item=>item.title===detail)?.kind;
        const target = resolve(detail,sourceQuote,['mobile-detail-browse','mobile-detail-flow-browse'].includes(detailKind)?detailKind:'mobile-detail-browse');
        if (target) { page.routes = {detail:target}; page.actions.push('browse'); }
      }
    } else if (listKey) {
      page.routes = {list:listKey};
      page.actions.push('return');
    } else report('DETAIL_ENTITY_REQUIRES_REVIEW','指定详情所用的数据实体和返回列表。',sourceQuote);
    plan.pages.push(page);
  }

  const home = homes[0], tabs = [];
  let tab,metricGroup;
  for (const original of parts(home).slice(1)) {
    const line = trimmed(original);
    const heading = /^#{2,6}\s*页签[：:]\s*(.+)$/.exec(line);
    if (heading) { metricGroup=null;tab = {label:heading[1].trim(),apps:[],tasks:[],analytics:[]}; tabs.push(tab); continue; }
    if (!tab || !line) continue;
    const component = /^(主标题|简介|横幅|应用|待办|指标组|指标)[：:]\s*(.+)$/.exec(line);
    if (!component) continue;
    const [, role, content] = component;
    if (role === '主标题') tab.title = content;
    if (role === '简介') tab.description = content;
    if (role === '横幅') tab.promo = content;
    const segments = content.split(/\s*(?:→|->)\s*/);
    if (role === '应用') {
      const [label,dest] = segments;
      const target = resolve(dest, original, 'mobile-list-card');
      tab.apps.push([label,'wb-icon-doc',null,null,target]);
    }
    const analysisTarget = title => {
      const target=suggestions.find(item=>item.title===title&&['mobile-list-card','mobile-dashboard'].includes(item.kind));
      if(!target)report('ROUTE_REQUIRES_TARGET','指标的目标必须是已声明的列表或移动看板：'+title,original);
      return target?keys.get(target.title):undefined;
    };
    if(role==='指标组'){
      const match=/^(.+?)[｜|]\s*([1-4])列$/u.exec(segments[0]);
      if(!match){metricGroup=null;report('METRIC_LAYOUT_REQUIRES_REVIEW','指标组需明确标题和 1 到 4 列。',original);continue;}
      metricGroup=[match[1].trim(),[],segments[1]?analysisTarget(segments[1]):null,Number(match[2])];
      tab.analytics.push(metricGroup);
    }
    if (role === '待办' || role === '指标') {
      const [label, display = ''] = segments[0].split(/\s*[＝=]\s*/,2);
      const target = segments[1] ? (role==='指标'?analysisTarget(segments[1]):resolve(segments[1], original, 'mobile-list-card')) : null;
      if (!display) { report('METRIC_REQUIRES_VALUE','补充指标或待办显示值。',original); continue; }
      if (role === '待办') tab.tasks.push([label,display,target]);
      if(role==='指标'){
        if(metricGroup){
          const [metricLabel,icon]=label.split(/\s*[|｜]\s*图标[：:]\s*/u,2);
          metricGroup[1].push([metricLabel,display,null,{...(icon?{icon}:{}),...(target?{target}:{})}]);
        }else tab.analytics.push([label,[[label,display]],target]);
      }
    }
  }
  const organization = property(home, '组织');
  if (!organization || !tabs.length) report('HOME_COMPONENTS_REQUIRE_REVIEW','补齐组织和至少一个页签。',home.sourceQuote);
  const hasApps=tabs.some(tab=>tab.apps.length);
  const hasMetricTarget=tabs.some(tab=>tab.analytics.some(([,metrics,target])=>target||metrics.some(([, , ,options])=>options?.target)));
  const actions=[...(tabs.length>1?['switch-tab']:[]),...(hasApps?['search']:[]),...(hasApps||hasMetricTarget?['navigate']:[])];
  plan.pages.unshift({key:plan.entry,title:home.title,kind:home.kind,actions,sourceQuote:home.sourceQuote,home:{organization,tabs}});

  const diagramClauses=[...source.matchAll(/[^。；;\r\n]+[。.]?/gu)].map(match=>trimmed(match[0])).filter(sentence=>/^本次(?:不)?生成业务流程图[。.]?$/u.test(sentence));
  const diagramClause=new Set(diagramClauses.map(sentence=>sentence.includes('不生成'))).size===1?diagramClauses[0]:null;
  let flow;
  if (!diagramClause) report('DIAGRAM_SCOPE_REQUIRES_REVIEW','记录流程图决定和对应需求原句。',home.sourceQuote);
  else if (diagramClause.includes('不生成')) plan.businessFlowDiagram = {choice:'skip',sourceQuote:diagramClause};
  else if (pending.length === 1) {
    const reference = path.relative(project, path.resolve(path.dirname(planFile), requirement));
    if (reference === '..' || reference.startsWith('..'+path.sep)) report('DIAGRAM_SOURCE_REQUIRES_PROJECT','把草案及其需求快照放在项目范围内，再生成流程图。',diagramClause);
    else {
      const prefix = path.basename(planFile);
      plan.businessFlowDiagram = {choice:'generate',diagramId:'mobile-business-flow',xmlFile:prefix+'.drawio',metadataFile:prefix+'.bindings.json',sourceQuote:diagramClause};
      flow = buildFlow(plan, source, reference);
    }
  }
  return {status:'REQUIRES_AGENT_REVIEW',plan,pending,...(flow ? {flow} : {})};
}

function buildFlow(plan, source, locator) {
  const {diagramId,sourceQuote} = plan.businessFlowDiagram;
  const pageId = 'mobile-flow';
  const [home,...documents] = plan.pages;
  const lists = documents.filter(page=>page.kind==='mobile-list-card');
  const details = documents.filter(page=>page.kind!=='mobile-list-card');
  const position = (pages, x) => pages.map((page,index)=>[page,x,56 + index * 116]);
  const homeY = 56 + Math.max(0, lists.length - 1) * 58;
  const vertices = [[home,32,homeY], ...position(lists,312), ...position(details,592)].map(([page,x,y]) =>
    `<mxCell id="${page.key}" value="${xml(page.title)}" vertex="1" parent="1" style="rounded=1;whiteSpace=wrap;html=0;fillColor=#f0f5ff;strokeColor=#7a92b5;"><mxGeometry x="${x}" y="${y}" width="176" height="58" as="geometry"/></mxCell>`).join('');
  const edges = new Map();
  const add = (from,to,label) => { if (to) { const key = from+'|'+to; if (!edges.has(key)) edges.set(key,[from,to,label]); } };
  for (const tab of home.home.tabs) {
    for (const [,,,,target] of tab.apps) add(home.key,target,'打开应用');
    for (const [,,target] of [...tab.tasks,...tab.analytics]) add(home.key,target,'打开业务页面');
    for(const [,metrics] of tab.analytics)for(const [, , ,options] of metrics)add(home.key,options?.target,'打开指标明细');
  }
  for (const page of lists) add(page.key,page.routes?.detail,'查看单据');
  const connectors = [...edges.values()].map(([from,to,label],index)=>{
    const tabIndex = lists.findIndex(page=>page.key===to);
    const branch = from === home.key;
    const exitY = branch ? (tabIndex + 1) / (lists.length + 1) : 0.5;
    const waypoints = branch && lists.length > 1
      ? `<Array as="points"><mxPoint x="${232 + 44 * exitY}" y="${56 + tabIndex * 116 + 29}"/></Array>` : '';
    return `<mxCell id="edge-${index}" value="${label}" edge="1" parent="1" source="${from}" target="${to}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=0;labelBackgroundColor=#ffffff;exitX=1;exitY=${exitY};entryX=0;entryY=0.5;"><mxGeometry relative="1" as="geometry"><mxPoint x="0" y="-14" as="offset"/>${waypoints}</mxGeometry></mxCell>`;
  }).join('');
  const diagram = `<mxfile><diagram id="${pageId}" name="移动业务流程"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${vertices}${connectors}</root></mxGraphModel></diagram></mxfile>\n`;
  const bindings = {schemaVersion:1,kind:'bindings',diagramId,baseRevision:'initial',metadataVersion:1,
    sourceInputs:[{id:'req',kind:'original',locator,sha256:crypto.createHash('sha256').update(source).digest('hex'),sourceQuote}],
    nodes:plan.pages.map(page=>({pageId,cellId:page.key,label:page.title,reviewStatus:'grounded',
      targets:[{prototypeId:'mobile-main',terminal:'mobile',pageKey:page.key,label:page.title,purpose:'browse'}]}))};
  return {diagram,bindings};
}
