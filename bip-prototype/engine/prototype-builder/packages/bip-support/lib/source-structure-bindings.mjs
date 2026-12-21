import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {resolveDeliveryScope} from './dashboard-metric-planning.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v,k) => Object.hasOwn(v,k);
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const safeKey = v => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(v) && !['__proto__','prototype','constructor'].includes(v);
const canonical = v => JSON.stringify(v, (_k,x) => object(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k,x[k]])) : x);
const fail = (code,message) => {throw Error('Source structure ['+code+']: '+message);};
const need = (yes,code,message) => {if(!yes) fail(code,message);};
const shape = (v,keys,label) => {need(object(v),'SHAPE',label+' must be an object');need(Object.keys(v).every(k=>keys.includes(k)),'SHAPE',label+' has an unknown property');};
const array = (v,label,nonempty=true) => {need(Array.isArray(v)&&(!nonempty||v.length),'SHAPE',label+' must be '+(nonempty?'a nonempty':'an')+' array');return v;};
const unique = (items,label) => need(new Set(items).size===items.length,'DUPLICATE',label+' must be unique');
const clone = v => structuredClone(v);
const freeze = v => {if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const proofs = new WeakSet();
const results = new WeakSet();
const documentKinds = new Set(['list','tree-list','edit','detail','flow','switch']);
const PC_PAGE_TEMPLATES=Object.freeze({dashboard:'StandardDashboardTinperTemplate',list:'StandardListTinperTemplate',detail:'DetailPageTinperTemplate',edit:'DetailPageTinperTemplateEdit',flow:'DetailPageFlowTinperTemplate',switch:'DetailPageLayoutSwitchTinperTemplate','tree-list':'ApiSupportPublish'});
const category = kind => kind==='dashboard'?'dashboard':documentKinds.has(kind)?'document':null;
const unsafeContext = /历史|旧版|旧方案|此前|曾经|引用|摘录|参考(?:材料|方案)|假设|假如|如果|仅当|除非/u;
const headingPatterns = {
  // Deliberately finite grammar. Unsupported domain prose remains ordinary required source.
  'field-definition': /^(?:(?:采购|销售|应收|应付|库存|费用|报销|光伏|自来水|能源|电费|水费|成本|利润|收入|预算|合同|订单|单据|表单|业务|经营|财务)){0,4}字段(?:定义|清单)(?:\s+v\d+(?:\.\d+)*)?$/iu,
  'provided-facts': /^(?:(?:原始模拟事实|原始事实|已提供事实|初始模拟数据|模拟数据|事实数据)(?:[（(]\d+(?:条|行)[）)])?|冻结的原始事实[（(]\d+(?:条|行)[，,]本地演示[）)])$/u,
  'delivery-scope': /^(?:本次)?(?:交付|生成)范围$/u
};

function sourceLines(source) {
  need(typeof source==='string','SOURCE','original source must be text');
  let at=0, fence=null, comment=false;
  return source.split('\n').map((line,index)=>{
    const start=at;at+=line.length+1;
    const marker=/^\s*(\x60{3,}|~{3,})(.*)\r?$/.exec(line);
    const inFence=!!fence;
    if(marker){if(!fence)fence={char:marker[1][0],length:marker[1].length};else if(marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;}
    let commented=comment;
    if(!inFence&&!marker){const open=line.indexOf('<!--'),close=line.lastIndexOf('-->');if(comment||open>=0){commented=true;comment=close<Math.max(open,0);}}
    const heading=!inFence&&!marker&&!commented?/^\s{0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line):null;
    return {line,number:index+1,start,end:start+line.length,inFence,commented,marker:!!marker,heading:heading?{depth:heading[1].length,title:heading[2]}:null};
  });
}

/** Coordinates only: never writes a review, approves a heading, or changes coverage. */
export function describeStructureSection(source,lineNumber) {
  const lines=sourceLines(source),line=lines[lineNumber-1];
  need(Number.isSafeInteger(lineNumber)&&line?.heading,'HEADING','lineNumber must identify a real unquoted Markdown heading outside a fence');
  const next=lines.slice(lineNumber).find(item=>item.heading);
  const end=next?next.start:source.length;
  return {sourceSha256:sha(source),heading:{lineNumber,lineSha256:sha(line.line)},
    section:{start:line.start,end,sha256:sha(source.slice(line.start,end))}};
}

function fields(items,label) {
  array(items,label,false);
  const answer=items.map(f=>{need(object(f)&&safeKey(f.key)&&typeof f.label==='string'&&f.label.trim(),'PROOF_FIELD',label+' needs real keys and labels');return {key:f.key,label:f.label};});
  unique(answer.map(f=>f.key),label+' keys');return answer;
}
function datasetSources(dashboard) {
  need(object(dashboard.sources),'PROOF_DASHBOARD','dashboard.sources required');
  return Object.entries(dashboard.sources).map(([entity,schema])=>{need(safeKey(entity)&&object(schema),'PROOF_DASHBOARD','source schema required');return {entity,keys:Object.keys(schema)};});
}
function pageSurfaces({key,kind,entity,config},headerFields) {
  const surfaces=[];
  if(kind==='dashboard'){
    const d=config?.dashboard;need(object(d),'PROOF_DASHBOARD','dashboard config required');
    for(const view of array(d.views,'dashboard views')) for(const block of array(view.blocks,'dashboard blocks',false)){
      if(block.type!=='table')continue;
      const query=(d.queries||[]).find(q=>q.key===block.query);
      need(query&&safeKey(query.dataset)&&Array.isArray(query.select),'PROOF_DASHBOARD','only direct dataset table surfaces are supported');
      const columns=fields(block.columns,'dashboard table '+block.key);
      need(columns.every(f=>query.select.includes(f.key)&&own(d.sources?.[query.dataset]||{},f.key)),'PROOF_DASHBOARD','table fields must be selected from its real source');
      surfaces.push({id:'dashboard:'+block.key,scope:'dataset',entity:query.dataset,fields:columns});
    }
  }else{
    const list=['list','tree-list'].includes(kind);
    let header;
    if(list)header=config?.tables?.['main-table']?.columns||headerFields;
    else header=config?.groups?config.groups.flatMap(g=>g.fields||[]):headerFields;
    surfaces.push({id:'header',scope:'header',entity,fields:fields(header||[],'header '+key)});
    for(const tab of config?.tabs||[]){
      if(tab.relatedRecords)continue;
      const table=config?.tables?.['detail-'+tab.key];
      if(!table)continue;
      const collection=tab.source||tab.key;
      need(safeKey(collection),'PROOF_DETAIL','detail collection must be explicit');
      surfaces.push({id:'detail:'+collection,scope:'detail',entity,collection,fields:fields(table.columns||[],'detail '+key+'.'+collection)});
    }
  }
  unique(surfaces.map(s=>s.id),'page surfaces');return surfaces;
}


/** A direct, explicitly identified table can prove unchanged flat source values.
 * Visible columns must consume every claimed key through the same actual query.
 * Presentation labels are not source aliases; no predicate or derived value is inferred. */
function directTableFactSources(d) {
  const evidence=[];
  if(!object(d)||!Array.isArray(d.views)||!Array.isArray(d.queries)||!Array.isArray(d.filters))return evidence;
  const blockKeys=['key','type','title','query','span','sourceQuote','description','definition','columns','pageSize','height','action','ranked','notePlacement'];
  for(const view of d.views)for(const block of view.blocks||[]){
    if(block.type!=='table'||!safeKey(view.key)||!safeKey(block.key)
      ||!Object.keys(view).every(key=>['key','title','blocks'].includes(key))
      ||!Object.keys(block).every(key=>blockKeys.includes(key)))continue;
    const matches=d.queries.filter(q=>q.key===block.query);
    if(matches.length!==1)continue;
    const q=matches[0],schema=d.sources?.[q.dataset],policy=q.factPolicy;
    if(!safeKey(q.key)||!safeKey(q.dataset)||!object(schema)
      ||!Object.entries(schema).every(([key,type])=>safeKey(key)&&['text','number','date'].includes(type))
      ||!Object.keys(q).every(key=>['key','dataset','filters','select','orderBy','factPolicy','note'].includes(key)))continue;
    const sourceKeys=items=>Array.isArray(items)&&new Set(items).size===items.length
      &&items.every(key=>safeKey(key)&&own(schema,key));
    if(!object(policy)||!Object.keys(policy).every(key=>['identity','missingValues'].includes(key))
      ||!sourceKeys(policy.identity)||policy.identity.length!==1||policy.identity[0]!=='id'
      ||!['propagate','ignore'].includes(policy.missingValues)
      ||!sourceKeys(q.select)||!q.select.length||!Array.isArray(block.columns)||!block.columns.length)continue;
    const columnKeys=block.columns.map(column=>column?.key);
    if(!sourceKeys(columnKeys)||!columnKeys.every(key=>q.select.includes(key))
      ||block.columns.some(column=>!object(column)||typeof column.label!=='string'||!column.label.trim()
        ||!Object.keys(column).every(key=>['key','label','unit','precision','scale','secondaryField','format'].includes(key))
        ||column.secondaryField&&!q.select.includes(column.secondaryField)))continue;
    if(!Array.isArray(q.orderBy||[])||(q.orderBy||[]).some(order=>!object(order)
      ||!Object.keys(order).every(key=>['field','direction'].includes(key))
      ||!q.select.includes(order.field)||!['asc','desc'].includes(order.direction)))continue;
    const definitions=d.filters.map(filter=>filter?.key);
    if(!definitions.every(safeKey)||new Set(definitions).size!==definitions.length||!object(q.filters)
      ||!definitions.every(key=>own(q.filters,key))
      ||!Object.entries(q.filters).every(([key,field])=>{
        const filter=d.filters.find(f=>f.key===key);
        return filter&&['select','organization','dateRange'].includes(filter.type)
          &&(field===false?typeof q.note==='string'&&!!q.note.trim():sourceKeys([field])&&(filter.type!=='dateRange'||schema[field]==='date'));
      }))continue;
    const dependencies=[...policy.identity.map(field=>({role:'identity',field})),
      ...Object.entries(q.filters).filter(([,field])=>field!==false).map(([filter,field])=>({role:'filter',field,filter,type:d.filters.find(f=>f.key===filter).type})),
      ...columnKeys.map(field=>({role:'select',field}))];
    evidence.push({kind:'dashboard-table-source',entity:q.dataset,view:view.key,block:block.key,query:q.key,
      output:columnKeys,schema:clone(schema),querySha256:sha(canonical(q)),dependencies});
  }
  return evidence;
}

/** Data consumption evidence is separate from visible field surfaces. Unsupported
 * query forms provide no evidence; use a real direct metric or identified table. */
function pageFactSources({kind,config}) {
  if(kind!=='dashboard')return [];
  const d=config?.dashboard,evidence=directTableFactSources(d);
  if(!object(d)||!Array.isArray(d.views)||!Array.isArray(d.queries))return evidence;
  for(const view of d.views)for(const block of view.blocks||[]){
    if(block.type!=='metric'||!safeKey(view.key)||!safeKey(block.key)||!safeKey(block.field)
      ||!Object.keys(view).every(key=>['key','title','blocks'].includes(key))
      ||!Object.keys(block).every(key=>['key','type','title','query','span','sourceQuote','description','definition','field','unit','precision','scale','comparison','trend','action','threshold','icon','tone','sparkline','support','comparisonMode','notePlacement','link','ring'].includes(key)))continue;
    const matches=d.queries.filter(q=>q.key===block.query);
    if(matches.length!==1)continue;
    const q=matches[0],schema=d.sources?.[q.dataset],policy=q.factPolicy;
    if(!safeKey(q.key)||!safeKey(q.dataset)||!object(schema)
      ||!Object.entries(schema).every(([key,type])=>safeKey(key)&&['text','number','date'].includes(type)))continue;
    // Fixed/precomputed windows, predicates, calculations and alternate outputs
    // need their own dependency proof; do not infer consumption for them here.
    if(!Object.keys(q).every(key=>['key','dataset','filters','groupBy','metrics','calculate','factPolicy','note'].includes(key))
      ||!Array.isArray(q.calculate||[])||(q.calculate||[]).length)continue;
    const sourceKeys=items=>Array.isArray(items)&&new Set(items).size===items.length
      &&items.every(key=>safeKey(key)&&own(schema,key));
    if(!object(policy)||!Object.keys(policy).every(key=>['identity','missingValues'].includes(key))
      ||!sourceKeys(policy.identity)||!policy.identity.length
      ||policy.missingValues!=null&&!['propagate','ignore'].includes(policy.missingValues)
      ||!sourceKeys(q.groupBy)||!Array.isArray(q.metrics)||!q.metrics.length)continue;
    const metricKeys=q.metrics.map(m=>m?.key);
    if(!metricKeys.every(safeKey)||new Set(metricKeys).size!==metricKeys.length
      ||metricKeys.some(key=>q.groupBy.includes(key)))continue;
    const directMetric=m=>object(m)&&Object.keys(m).every(key=>['key','op','field','where'].includes(key))
      &&['sum','count','distinct','avg','min','max'].includes(m.op)
      &&Array.isArray(m.where||[])&&!(m.where||[]).length
      &&(m.field?sourceKeys([m.field])&&(['count','distinct'].includes(m.op)||schema[m.field]==='number'):m.op==='count');
    if(!q.metrics.every(directMetric))continue;
    const metric=q.metrics.find(m=>m.key===block.field);
    if(!metric||!object(q.filters)||!Array.isArray(d.filters))continue;
    const definitions=d.filters.map(f=>f?.key);
    if(!definitions.every(safeKey)||new Set(definitions).size!==definitions.length
      ||!definitions.every(key=>own(q.filters,key))
      ||!Object.entries(q.filters).every(([key,field])=>{
        const filter=d.filters.find(f=>f.key===key);
        return filter&&['select','organization','dateRange'].includes(filter.type)
          &&(field===false||sourceKeys([field])&&(filter.type!=='dateRange'||schema[field]==='date'));
      }))continue;
    const dependencies=[
      ...policy.identity.map(field=>({role:'identity',field})),
      ...Object.entries(q.filters).filter(([,field])=>field!==false).map(([key,field])=>({
        role:'filter',field,filter:key,type:d.filters.find(f=>f.key===key).type
      })),
      ...q.groupBy.map(field=>({role:'group',field})),
      ...(metric.field?[{role:'aggregate',field:metric.field,op:metric.op,output:metric.key}]:[])
    ];
    evidence.push({entity:q.dataset,view:view.key,block:block.key,query:q.key,output:block.field,
      schema:clone(schema),querySha256:sha(canonical(q)),dependencies});
  }
  return evidence;
}
const pageDatasets = pages => pages.flatMap(p=>[p.entity,...p.surfaces.map(s=>s.entity),...(p.factSources||[]).map(s=>s.entity)]);

/**
 * Recompute from a current plan, OR the current instance plus its matching contract.
 * Instance kinds use the fixed published PC template map; caller aliases cannot change kinds.
 * Results are process-local and immutable; serialized proof JSON is never trusted.
 */
export function normalizeStructureProof({plan,contract,instance}={}) {
  need((!!plan)!==(!!instance),'PROOF','provide a plan or a current instance');
  let pages=[],datasets={},sourceKind;
  if(plan){
    need(plan.terminal==='pc'&&object(plan.entities),'PROOF','only PC plans are supported');
    sourceKind='plan';
    for(const p of array(plan.pages,'plan pages')){
      need(safeKey(p.key)&&safeKey(p.entity)&&category(p.kind),'PROOF_PAGE','only document/dashboard page kinds are supported');
      const entity=plan.entities[p.entity];need(entity&&Array.isArray(entity.fields),'PROOF_ENTITY','actual page entity fields required');
      const header=entity.fields.filter(f=>!p.fieldKeys||p.fieldKeys.includes(f.key));
      pages.push({key:p.key,kind:p.kind,entity:p.entity,surfaces:pageSurfaces(p,header),factSources:pageFactSources(p)});
    }
    const used=new Set(pageDatasets(pages));
    for(const p of plan.pages)if(p.kind==='dashboard')for(const item of datasetSources(p.config.dashboard))used.add(item.entity);
    for(const entity of used){const e=plan.entities[entity];need(e&&Array.isArray(e.records),'PROOF_RECORDS','explicit current records required for '+entity);datasets[entity]={records:clone(e.records),keys:[...new Set((e.fields||[]).map(f=>f.key))]};}
  }else{
    need(instance.terminal==='pc'&&object(instance.datasets)&&object(contract),'PROOF','current PC contract and instance required');
    sourceKind='instance';
    const inverse=Object.fromEntries(Object.entries(PC_PAGE_TEMPLATES).map(([kind,template])=>[template,kind]));
    need(contract.pages?.length===instance.pages?.length,'PROOF_CONTRACT','contract and instance page counts differ');
    for(const p of array(instance.pages,'instance pages')){
      const cp=contract.pages.find(item=>item.key===p.key);
      need(cp&&isDeepStrictEqual(cp.definition,p),'PROOF_CONTRACT','contract definition differs from current instance page '+p.key);
      const kind=inverse[p.template];
      need(safeKey(p.key)&&safeKey(p.dataset)&&category(kind),'PROOF_PAGE','actual template is not a supported document/dashboard kind');
      const page={key:p.key,kind,entity:p.dataset,config:p.config};
      pages.push({key:p.key,kind,entity:p.dataset,surfaces:pageSurfaces(page,[]),factSources:pageFactSources(page)});
    }
    const used=new Set(pageDatasets(pages));
    for(const p of instance.pages)if(p.config?.dashboard)for(const item of datasetSources(p.config.dashboard))used.add(item.entity);
    for(const entity of used){
      const d=instance.datasets[entity];need(d&&Array.isArray(d.records),'PROOF_RECORDS','actual dataset records required for '+entity);
      const visible=pages.flatMap(p=>p.surfaces.filter(s=>s.entity===entity).flatMap(s=>s.fields.map(f=>f.key)));
      const sourceKeys=instance.pages.flatMap(p=>Object.keys(p.config?.dashboard?.sources?.[entity]||{}));
      datasets[entity]={records:clone(d.records),keys:[...new Set([...visible,...sourceKeys,...(d.declaredFields||[])])]};
    }
  }
  unique(pages.map(p=>p.key),'proof pages');
  for(const p of pages)for(const s of p.surfaces)need(datasets[s.entity],'PROOF_ENTITY','missing surface dataset');
  const proof=freeze({version:1,sourceKind,pages,datasets});
  proofs.add(proof);return proof;
}
function proofProjection(proof,kind) {
  const pages=proof.pages.filter(p=>category(p.kind)===kind);
  const used=new Set(pageDatasets(pages));
  return {pages,datasets:Object.fromEntries([...used].sort().map(k=>[k,{records:proof.datasets[k]?.records}]))};
}
function wholeProjection(proof) {
  return {pages:proof.pages,datasets:Object.fromEntries(Object.keys(proof.datasets).sort().map(k=>[k,{records:proof.datasets[k].records}]))};
}
function boundSpan(source,span,label,section) {
  shape(span,['start','end','sha256'],label);
  need(Number.isSafeInteger(span.start)&&Number.isSafeInteger(span.end)&&span.start>=0&&span.end>span.start&&span.end<=source.length,'SPAN',label+' needs an exact nonempty source span');
  need(span.sha256===sha(source.slice(span.start,span.end)),'SPAN_SHA',label+' source bytes changed');
  if(section)need(span.start>=section.start&&span.end<=section.end,'SPAN_SECTION',label+' must stay inside its section');
  return source.slice(span.start,span.end);
}
function verifyHeader(source,binding,lines) {
  shape(binding,['id','role','sourceSha256','heading','section','review','targets'],'binding');
  need(typeof binding.id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(binding.id),'BINDING_ID','short unique binding id required');
  need(own(headingPatterns,binding.role),'ROLE','unsupported structural role');
  shape(binding.heading,['lineNumber','lineSha256'],'heading');
  const expected=describeStructureSection(source,binding.heading.lineNumber);
  need(binding.sourceSha256===expected.sourceSha256,'SOURCE_SHA','binding source changed');
  need(isDeepStrictEqual(binding.heading,expected.heading),'HEADING_SHA','heading line or exact digest changed');
  need(isDeepStrictEqual(binding.section,expected.section),'SECTION_SHA','complete heading section changed');
  const line=lines[binding.heading.lineNumber-1];
  need(headingPatterns[binding.role].test(line.heading.title),'METADATA_LABEL','only a strict role label can be metadata; rule/negative/arbitrary titles remain required');
  const ancestors=[];
  for(const prior of lines.slice(0,binding.heading.lineNumber)){
    if(!prior.heading)continue;
    while(ancestors.length&&ancestors.at(-1).heading.depth>=prior.heading.depth)ancestors.pop();
    ancestors.push(prior);
  }
  need(!ancestors.some(item=>unsafeContext.test(item.heading.title)),'HISTORICAL_CONTEXT','quoted/historical/conditional sections cannot be current structural evidence');
  const preceding=lines.slice(0,binding.heading.lineNumber-1).filter(item=>item.line.trim()).at(-1);
  need(!preceding||!/^>\s*|^(?:历史|旧版|此前|引用|摘录|假设|如果|假如|以下为(?:历史|引用|旧))/u.test(preceding.line.trim()),'HISTORICAL_CONTEXT','preceding context is historical or quoted');
  shape(binding.review,['status','reviewer','decision'],'structure review');
  need(binding.review.status==='reviewed'&&typeof binding.review.reviewer==='string'&&binding.review.reviewer.trim()&&binding.review.decision==='metadata-only','REVIEW','each role needs an explicit individual metadata-only review');
  need(object(binding.targets),'TARGETS','typed current targets required');
  return line;
}
function declarationsIn(lines,binding) {
  const declarations=[];
  for(const line of lines){
    if(line.start<=binding.section.start||line.start>=binding.section.end||line.inFence||line.marker||line.commented)continue;
    const match=/^\s*(表头字段|表体字段|明细字段|字段声明|字段定义|数据字段|字段)[：:]\s*(.+?)\s*$/u.exec(line.line);
    if(!match)continue;
    const labels=match[2].replace(/[。.]$/u,'').split(/[、，,]/u).map(s=>s.trim());
    need(labels.length&&labels.every(s=>s&&!/[；;。:：]|必须|不得|禁止|仅当|如果|应当|不能|不允许/u.test(s)),'FIELD_DECLARATION','only explicit pure field lists are supported');
    unique(labels,'source field names within one scope');
    declarations.push({lineNumber:line.number,scope:match[1]==='表头字段'?'header':/^(表体|明细)/u.test(match[1])?'detail':'dataset',labels});
  }
  need(declarations.length,'FIELD_DECLARATION','no explicit field lists exist in this section');
  return declarations;
}
function strictJson(text, properties = []) {
  let at=0;
  const ws=()=>{while(at<text.length&&/\s/u.test(text[at]))at++;};
  const string=()=>{const start=at++;let escaped=false;for(;at<text.length;at++){const c=text[at];if(!escaped&&c==='"'){at++;return JSON.parse(text.slice(start,at));}if(!escaped&&c==='\\')escaped=true;else escaped=false;}fail('FACT_JSON','unterminated JSON string');};
  const value=(trail=[])=>{
    ws();const c=text[at];
    if(c==='"')return string();
    if(c==='['){at++;const out=[];ws();if(text[at]===']'){at++;return out;}while(true){out.push(value([...trail,out.length]));ws();if(text[at]===']'){at++;return out;}need(text[at++ ]===',','FACT_JSON','invalid JSON array');}}
    if(c==='{'){at++;const entries=[],seen=new Set();ws();if(text[at]==='}'){at++;return {};}while(true){ws();need(text[at]==='"','FACT_JSON','object key must be a string');const propertyStart=at,key=string();need(!seen.has(key),'FACT_DUPLICATE_KEY','duplicate JSON key '+key);need(!['__proto__','prototype','constructor'].includes(key),'FACT_JSON','unsafe JSON property');seen.add(key);ws();need(text[at++ ]===':','FACT_JSON','missing JSON colon');ws();const valueStart=at,item=value([...trail,key]),end=at;entries.push([key,item]);if(trail.length===1&&Number.isInteger(trail[0])&&(item===null||['string','number','boolean'].includes(typeof item)))properties.push({recordIndex:trail[0],key,start:propertyStart,end,valueStart,valueEnd:end});ws();if(text[at]==='}'){at++;return Object.fromEntries(entries);}need(text[at++ ]===',','FACT_JSON','invalid JSON object');}}
    const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(text.slice(at));
    need(token,'FACT_JSON','invalid JSON value');at+=token[0].length;return JSON.parse(token[0]);
  };
  const result=value();ws();need(at===text.length,'FACT_JSON','trailing JSON data');return result;
}
function factJson(source,binding,lines) {
  const bodyLines=lines.filter(l=>l.start>binding.section.start&&l.start<binding.section.end);
  // Ordinary prose before/after the data stays required business source. Only
  // one unquoted current fence is eligible; other fenced content is ambiguous.
  const openers=bodyLines.filter(l=>l.marker&&!l.inFence&&!l.commented);
  need(openers.length===1,'FACT_JSON_AMBIGUOUS','facts section must contain one unambiguous current JSON block');
  const opening=openers[0],opener=/^\s*(\x60{3,}|~{3,})json\s*$/iu.exec(opening.line);
  need(opener,'FACT_JSON','facts section needs one current JSON block');
  const prelude=bodyLines.filter(l=>l.start<opening.start&&l.line.trim());
  need(!prelude.some(l=>/^>\s*|^(?:历史|旧版|此前|引用|摘录|假设|如果|假如|以下为(?:历史|引用|旧))/u.test(
    l.line.trim().replace(/^(?:说明|备注)[：:]\s*/u,''))),
    'FACT_JSON','quoted, historical or conditional prelude cannot provide current facts');
  const close=bodyLines.find(l=>l.start>opening.start&&l.marker&&l.inFence&&!l.commented
    &&new RegExp('^\\s*'+opener[1][0]+'{'+opener[1].length+',}\\s*$').test(l.line));
  need(close,'FACT_JSON','JSON fence is not closed inside the section');
  const rawStart=opening.end+1,raw=source.slice(rawStart,close.start);
  const leading=raw.length-raw.trimStart().length,trailing=raw.length-raw.trimEnd().length;
  const start=rawStart+leading,end=close.start-trailing;
  const span={start,end,sha256:sha(source.slice(start,end))};
  need(isDeepStrictEqual(binding.targets.json,span),'FACT_JSON_SPAN','JSON binding must cover exactly the entire current fenced value');
  const properties=[];
  const parsed=strictJson(boundSpan(source,binding.targets.json,'facts JSON',binding.section),properties);
  array(parsed,'facts JSON array',false);need(parsed.every(object),'FACT_JSON','fact rows must be objects');
  const count=/[（(](\d+)(?:条|行)(?:[，,]本地演示)?[）)]/u.exec(lines[binding.heading.lineNumber-1].heading.title);
  if(count)need(Number(count[1])===parsed.length,'FACT_COUNT','heading fact count differs from provided rows');
  const fences=[['opening',opening],['closing',close]].map(([role,line])=>({bindingId:binding.id,role,sourceSha256:binding.sourceSha256,lineNumber:line.number,lineSha256:sha(line.line),start:line.start,end:line.end,sourceQuote:line.line,sectionSha256:binding.section.sha256}));
  return {records:parsed,fences,properties:properties.map(p=>({...p,start:start+p.start,end:start+p.end,valueStart:start+p.valueStart,valueEnd:start+p.valueEnd}))};
}
function mapping(items,label) {
  array(items,label,false);
  for(const item of items){shape(item,['source','target'],label+' item');need(typeof item.source==='string'&&item.source.trim()&&safeKey(item.target),'FACT_MAPPING','mapping needs exact source property and current target key');}
  unique(items.map(i=>i.source),label+' sources');unique(items.map(i=>i.target),label+' targets');return items;
}
function mapped(row,items,label) {
  const out={};
  for(const item of items)if(own(row,item.source)){
    const v=row[item.source];need(v===null||['string','boolean'].includes(typeof v)||typeof v==='number'&&Number.isFinite(v),'FACT_SCALAR',label+' mapped values must remain scalar');
    out[item.target]=clone(v);
  }
  return out;
}
function rowsHaveOnly(row,keys,label) {
  need(Object.keys(row).every(k=>keys.has(k)),'FACT_UNMAPPED',label+' contains an unmapped original property');
}
function realId(row,key,label) {
  need(own(row,key)&&typeof row[key]==='string'&&row[key].trim(),'FACT_ID',label+' requires its stable supplied string ID');return row[key];
}
function verifyFacts(source,binding,proof,lines) {
  shape(binding.targets,['json','projections'],'fact targets');
  const {records,fences,properties}=factJson(source,binding,lines),projections=array(binding.targets.projections,'fact projections');
  unique(projections.map(p=>p.entity),'fact projection datasets');
  const reports=[];
  for(const p of projections){
    shape(p,['entity','mode','recordId','fields','detail'],'fact projection');
    need(safeKey(p.entity)&&proof.datasets[p.entity],'FACT_TARGET','projection must name a current dataset');
    need(['flat','nested','flatten-detail'].includes(p.mode)&&typeof p.recordId==='string'&&p.recordId,'FACT_MODE','explicit supported projection and source record ID required');
    const fm=mapping(p.fields,'header fact fields');
    need(fm.every(m=>proof.datasets[p.entity].keys.includes(m.target)),'FACT_TARGET','mapped header key does not exist in current target');
    const headerSurfaces=proof.pages.flatMap(pg=>pg.surfaces.filter(surface=>surface.entity===p.entity&&surface.scope!=='detail'));
    let sourceEvidence=null;
    const tableConsumer=p.mode==='flat'&&p.recordId==='id'&&fm.every(m=>m.source===m.target)
      ?proof.pages.flatMap(page=>(page.factSources||[]).filter(s=>s.entity===p.entity&&s.kind==='dashboard-table-source').map(s=>({page:page.key,...s})))
        .find(s=>['id',...fm.map(m=>m.target)].every(key=>s.dependencies.some(d=>d.role==='select'&&d.field===key)))
      :null;
    if(tableConsumer)sourceEvidence=tableConsumer;
    else if(p.mode==='flat'&&!headerSurfaces.length){
      need(p.recordId==='id'&&fm.every(m=>m.source===m.target),'FACT_SOURCE','metric-only facts require unchanged flat source keys and supplied id');
      const required=new Set(['id',...fm.map(m=>m.target)]);
      // Unmarked legacy entries are metrics; a table never supplies this fallback.
      const consumers=proof.pages.flatMap(page=>(page.factSources||[]).filter(s=>s.entity===p.entity
        &&(s.kind===undefined||s.kind==='dashboard-metric-source')).map(s=>({page:page.key,...s})));
      const consumer=consumers.find(s=>s.dependencies.some(d=>d.role==='identity'&&d.field==='id')
        &&[...required].every(key=>s.dependencies.some(d=>d.field===key)));
      need(consumer,'FACT_SOURCE','every flat fact field must be consumed by one real metric query with its source identity, filters, grouping and aggregate');
      sourceEvidence={kind:'dashboard-metric-source',...consumer};
    }else need(fm.every(m=>headerSurfaces.some(surface=>surface.fields.some(f=>f.key===m.target&&f.label===m.source))),'FACT_LABEL','provided header properties must bind their exact actual field labels');
    let dm=[];
    if(p.mode==='flat')need(p.detail==null,'FACT_MODE','flat projection cannot declare details');
    else{
      shape(p.detail,['source','collection','lineId','fields'],'detail projection');
      need(typeof p.detail.source==='string'&&p.detail.source&&safeKey(p.detail.collection)&&typeof p.detail.lineId==='string'&&p.detail.lineId,'FACT_MODE','explicit detail source/collection/ID required');
      dm=mapping(p.detail.fields,'detail fact fields');
      if(p.mode==='nested'){
        const surfaces=proof.pages.flatMap(pg=>pg.surfaces.filter(s=>s.entity===p.entity&&s.scope==='detail'&&s.collection===p.detail.collection));
        need(surfaces.length&&dm.every(m=>surfaces.every(s=>s.fields.some(f=>f.key===m.target))),'FACT_TARGET','nested fields must belong to actual detail collection surfaces');
        need(dm.every(m=>surfaces.every(s=>s.fields.some(f=>f.key===m.target&&f.label===m.source))),'FACT_LABEL','provided detail properties must bind exact actual field labels');
      }else{
        need(dm.every(m=>proof.datasets[p.entity].keys.includes(m.target)),'FACT_TARGET','flattened detail field not in current source schema');
        need(dm.every(m=>headerSurfaces.some(s=>s.fields.some(f=>f.key===m.target&&f.label===m.source))),'FACT_LABEL','flattened detail properties must bind exact actual field labels');
        unique([...fm,...dm].map(m=>m.target),'flattened header/detail target keys');
      }
    }
    const expected=[],recordIds=new Set();
    for(const row of records){
      const id=realId(row,p.recordId,'record');need(!recordIds.has(id),'FACT_ID','duplicate source record ID');recordIds.add(id);
      rowsHaveOnly(row,new Set([p.recordId,...fm.map(m=>m.source),...(p.detail?[p.detail.source]:[])]),'source record');
      const header=mapped(row,fm,'header');
      need(!own(header,'id')||header.id===id,'FACT_ID','mapped ID cannot contradict source record ID');
      if(p.mode==='flat'){expected.push({...header,id});continue;}
      const present=own(row,p.detail.source);
      if(p.mode==='flatten-detail')need(present,'FACT_MISSING','flattening cannot treat missing lines as an empty array');
      const list=present?array(row[p.detail.source],'source details',false):null,lineIds=new Set(),detail=[];
      for(const line of list||[]){
        need(object(line),'FACT_JSON','detail rows must be objects');
        const lineId=realId(line,p.detail.lineId,'detail');need(!lineIds.has(lineId),'FACT_ID','duplicate detail ID inside one record');lineIds.add(lineId);
        rowsHaveOnly(line,new Set([p.detail.lineId,...dm.map(m=>m.source)]),'source detail');
        const cells=mapped(line,dm,'detail');need(!own(cells,'id')||cells.id===lineId,'FACT_ID','detail ID changed by mapping');
        detail.push({...cells,id:lineId});
        if(p.mode==='flatten-detail'){
          const factId='fact-'+sha(canonical([p.entity,id,lineId])).slice(0,24);
          expected.push({...header,...cells,id:factId,sourceRecordId:id,sourceLineId:lineId});
        }
      }
      if(p.mode==='nested')expected.push({...header,id,...(present?{details:{[p.detail.collection]:detail}}:{})});
    }
    need(isDeepStrictEqual(expected,proof.datasets[p.entity].records),'FACT_VALUES','current records differ from exact provided values, order, IDs, null/missing or zero for '+p.entity);
    reports.push({entity:p.entity,mode:p.mode,fields:fm,detail:p.detail||null,recordCount:expected.length,recordsSha256:sha(canonical(expected)),...(sourceEvidence?{sourceEvidence}:{})});
  }
  const used=[...new Set(pageDatasets(proof.pages))].sort();
  need(isDeepStrictEqual([...projections.map(p=>p.entity)].sort(),used),'FACT_TARGET','provided facts must be reviewed for every current delivery dataset');
  const report=reports.length===1&&reports[0].mode==='flat'&&reports[0].sourceEvidence?reports[0]:null;
  if(report)need(properties.length===records.reduce((count,row)=>count+Object.keys(row).length,0),'FACT_SOURCE','all flat scalar properties need exact parsed source coordinates');
  const provenValueSources=report?properties.map(p=>({
    kind:report.sourceEvidence.kind==='dashboard-table-source'?'table-flat-scalar':'metric-flat-scalar',bindingId:binding.id,sourceSha256:binding.sourceSha256,json:clone(binding.targets.json),
    entity:report.entity,recordIndex:p.recordIndex,recordId:records[p.recordIndex].id,sourceKey:p.key,targetKey:p.key,
    property:{start:p.start,end:p.end,sha256:sha(source.slice(p.start,p.end))},
    value:{start:p.valueStart,end:p.valueEnd,sha256:sha(source.slice(p.valueStart,p.valueEnd))},
    sourceQuote:source.slice(p.start,p.end),recordsSha256:report.recordsSha256,consumer:clone(report.sourceEvidence)
  })):[];
  return {reports,fences,provenValueSources};
}
function verifyFields(binding,proof,lines,factReports) {
  shape(binding.targets,['groups'],'field targets');
  const declared=declarationsIn(lines,binding),groups=array(binding.targets.groups,'field target groups');
  const used=new Set(),seen=new Set(),surfaceGroups=new Map();
  for(const group of groups){
    shape(group,['sourceLineNumber','sourceScope','page','surface','keys'],'field group');
    const d=declared.find(d=>d.lineNumber===group.sourceLineNumber);
    need(d&&group.sourceScope===d.scope,'FIELD_SCOPE','group must bind correct source declaration and original scope');
    array(group.keys,'target field keys');need(group.keys.length===d.labels.length&&group.keys.every(safeKey),'FIELD_COUNT','all source fields must map one-to-one');
    const page=proof.pages.find(p=>p.key===group.page),surface=page?.surfaces.find(s=>s.id===group.surface);
    need(surface,'FIELD_TARGET','current page surface missing');
    need(surface.scope==='dataset'||surface.scope===d.scope||d.scope==='dataset'&&surface.scope==='header','FIELD_SCOPE','original header/detail scope differs from target surface');
    const token=group.page+'|'+group.surface+'|'+group.sourceLineNumber;need(!seen.has(token),'DUPLICATE','duplicate field target group');seen.add(token);used.add(d.lineNumber);
    const mapped=group.keys.map((key,index)=>({key,label:d.labels[index]}));
    for(const f of mapped)need(surface.fields.some(actual=>isDeepStrictEqual(actual,f)),'FIELD_LABEL','exact source name/key missing on current surface');
    if(surface.scope==='dataset'&&d.scope!=='dataset'){
      const projection=factReports.find(p=>p.entity===surface.entity&&p.mode==='flatten-detail');
      const list=d.scope==='header'?projection?.fields:projection?.detail?.fields;
      need(list&&mapped.every(f=>list.some(m=>m.source===f.label&&m.target===f.key)),'FIELD_FLAT_SCOPE','flat source scope needs the same reviewed actual header/detail fact projection');
    }
    const id=group.page+'|'+group.surface;
    if(!surfaceGroups.has(id))surfaceGroups.set(id,{surface,groups:[]});
    surfaceGroups.get(id).groups.push({line:d.lineNumber,fields:mapped});
  }
  need(declared.every(d=>used.has(d.lineNumber)),'FIELD_OMITTED','a source field declaration has no real target');
  for(const {surface,groups:items} of surfaceGroups.values()){
    const combined=items.sort((a,b)=>a.line-b.line).flatMap(i=>i.fields);
    need(isDeepStrictEqual(combined,surface.fields),'FIELD_ORDER','actual complete target field order or scope differs');
  }
  for(const page of proof.pages)for(const surface of page.surfaces)if(surface.fields.length)need(surfaceGroups.has(page.key+'|'+surface.id),'FIELD_OMITTED','a current display surface was not individually bound');
  return {declarationLines:[...used],surfaces:surfaceGroups.size};
}
function verifyScope(source,binding,proof,lines) {
  shape(binding.targets,['scope','request','pages'],'delivery targets');
  need(['document','dashboard','both'].includes(binding.targets.scope),'DELIVERY_SCOPE','explicit supported requested scope required');
  const body=lines.filter(l=>l.start>binding.section.start&&l.start<binding.section.end&&l.line.trim());
  const first=body[0];
  need(first&&!first.inFence&&!first.marker&&!/^\s*>/u.test(first.line)&&!unsafeContext.test(first.line),'DELIVERY_SOURCE','current unquoted scope sentence required');
  need(/^\s*(?:本次)?(?:只|仅|同时|生成|制作|交付|提供|需要)/u.test(first.line),'DELIVERY_SOURCE','scope must be a direct present request, not an inferred narrative');
  const span={start:first.start,end:first.end,sha256:sha(first.line)};
  need(isDeepStrictEqual(binding.targets.request,span),'DELIVERY_SOURCE','bind the complete first scope request line');
  const requested=resolveDeliveryScope(boundSpan(source,binding.targets.request,'delivery request',binding.section));
  need(requested.scope===binding.targets.scope,'DELIVERY_SCOPE','reviewed scope contradicts explicit source line');
  const actual=proof.pages.map(p=>({key:p.key,kind:p.kind,entity:p.entity}));
  for(const p of array(binding.targets.pages,'delivery pages'))shape(p,['key','kind','entity'],'delivery page');
  need(isDeepStrictEqual(binding.targets.pages,actual),'DELIVERY_PAGES','binding must match all actual current page keys, types, entities and order');
  const kinds=[...new Set(actual.map(p=>category(p.kind)))].sort();
  const expected=binding.targets.scope==='both'?['dashboard','document']:[binding.targets.scope];
  need(isDeepStrictEqual(kinds,expected),'DELIVERY_PAGES','actual delivery kind set differs from source scope');
  return {requested:binding.targets.scope,requestedKinds:kinds};
}

/**
 * Verify metadata-only roles without attesting business clauses or delivery completion.
 * parentProof must be a freshly normalized real parent plan: the caller loads and
 * checks its file+SHA at EVERY stage. Stored proof JSON cannot replace that load.
 * No body, JSON content, context declaration or arbitrary heading is discharged.
 */
export function validateStructureBindings({source,bindings=[],proof,parentProof,childKind}={}) {
  array(bindings,'structureBindings',false);need(typeof source==='string','SOURCE','original source required');
  need(proofs.has(proof),'PROOF','fresh normalized actual proof required; serialized proof is not trusted');
  let effective=proof;
  if(parentProof!=null){
    need(proofs.has(parentProof)&&['document','dashboard'].includes(childKind),'PARENT_PROOF','fresh actual parent proof and one child kind required');
    const parentKinds=new Set(parentProof.pages.map(p=>category(p.kind)));
    need(parentKinds.has('document')&&parentKinds.has('dashboard'),'PARENT_SCOPE','parent must be the actual combined plan');
    need(isDeepStrictEqual(wholeProjection(proof),proofProjection(parentProof,childKind)),'CHILD_PROJECTION','child pages/fields/records differ from exact parent scope projection');
    effective=parentProof;
  }else need(childKind==null,'PARENT_PROOF','childKind requires a verified real parent');
  const lines=sourceLines(source),headers=bindings.map(b=>verifyHeader(source,b,lines));
  unique(bindings.map(b=>b.id),'structure binding IDs');unique(bindings.map(b=>b.heading.lineNumber),'bound heading lines');
  const verifiedFacts=bindings.filter(b=>b.role==='provided-facts').map(b=>verifyFacts(source,b,effective,lines));
  const factReports=verifiedFacts.flatMap(result=>result.reports),factFences=verifiedFacts.flatMap(result=>result.fences);
  // A child can own values only through its own current consumer and records,
  // never a different kind of page inherited from the parent's proof.
  const currentConsumers=proof.pages.flatMap(page=>(page.factSources||[]).map(s=>({kind:'dashboard-metric-source',page:page.key,...s})));
  const provenValueSources=verifiedFacts.flatMap(result=>result.provenValueSources).filter(item=>
    currentConsumers.some(consumer=>isDeepStrictEqual(consumer,item.consumer))
    &&proof.datasets[item.entity]&&sha(canonical(proof.datasets[item.entity].records))===item.recordsSha256);
  const audits=[],scopes=[];
  for(const b of bindings){
    if(b.role==='field-definition')audits.push({id:b.id,...verifyFields(b,effective,lines,factReports)});
    if(b.role==='delivery-scope')scopes.push(verifyScope(source,b,effective,lines));
  }
  if(parentProof)need(scopes.some(s=>s.requested==='both'),'PARENT_SCOPE','child inheritance requires actual reviewed combined-scope binding');
  unique(scopes.map(s=>s.requested),'delivery scope bindings');
  const headings=bindings.map((b,index)=>({id:b.id,role:b.role,lineNumber:b.heading.lineNumber,lineSha256:b.heading.lineSha256,sourceQuote:headers[index].line.trim(),sourceSha256:b.sourceSha256,sectionSha256:b.section.sha256}));
  // Only the fully verified result exposes immutable formatting ranges; fact bodies remain ordinary source.
  const result=freeze({version:1,status:'VERIFIED',sourceSha256:sha(source),headings,factFences,provenValueSources,facts:factReports.map(({fields,detail,...rest})=>rest),fields:audits,
    scope:{requested:scopes[0]?.requested??null,validatedKinds:[...new Set(proof.pages.map(p=>category(p.kind)))].sort(),inheritedFromParent:!!parentProof,batchCompletion:'NOT_ASSESSED'},
    bodyCoverage:'UNCHANGED',contextDeclarations:'UNCHANGED'});
  results.add(result);return result;
}
export function isVerifiedStructureResult(value){return results.has(value);}

/** Typed fact ownership, separate from general quote matching and exemptions.
 * Ambiguous repeated text remains unowned if any occurrence is outside a
 * proved scalar property. No flattening or whole-JSON discharge is permitted. */
export function ownsProvenFactValue({source,sentence,verification}={}){
  if(verification==null)return false;
  need(results.has(verification),'FACT_VALUE_PROOF','fresh verified structure result required for fact value ownership');
  need(typeof source==='string'&&verification.sourceSha256===sha(source),'FACT_VALUE_SOURCE','fact value ownership requires the same complete original source');
  if(typeof sentence!=='string'||!sentence.length)return false;
  const ranges=verification.provenValueSources||[];
  if(!ranges.length)return false;
  let found=false,from=0,at;
  while((at=source.indexOf(sentence,from))!==-1){
    found=true;
    const end=at+sentence.length;
    if(!ranges.some(item=>{
      const property=item.property;
      if(at>=property.start&&end<=property.end)return true;
      // Compact JSON leaves object/array delimiters next to a single property
      // in the legacy sentence splitter. Admit only those parsed-span wrappers,
      // never adjacent properties, outside prose or a whole-block quotation.
      if(at<item.json.start||end>item.json.end||at>=property.end||end<=property.start
        ||at===item.json.start&&end===item.json.end)return false;
      const prefix=at<property.start?source.slice(at,property.start):'';
      const suffix=end>property.end?source.slice(property.end,end):'';
      return (!prefix||/^(?:\[\s*)?\{\s*$/u.test(prefix))
        &&(!suffix||/^\s*\}(?:\s*\])?$/u.test(suffix));
    }))return false;
    from=at+1;
  }
  return found;
}
