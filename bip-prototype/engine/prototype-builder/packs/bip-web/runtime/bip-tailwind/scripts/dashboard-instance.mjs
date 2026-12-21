import '../src/js/core/dashboard-data.js';

export const dashboardActions = ['search','switch-tab','switch-card','drill','detail','definitions','thresholds','refresh','fullscreen','export','sort','paginate','local-action'];
export const blockTypes = ['metric','chart','table','heatmap','funnel','organization','ledger','notice','text','summary'];
export const chartTypes = ['line','area','bar','stacked','combo','pie','donut','scatter','pareto'];
const key = x => typeof x === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(x) && !['constructor','prototype','__proto__'].includes(x);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (ok, message) => {if(!ok) throw Error('Dashboard: '+message);};
function only(o, keys, where) {fail(object(o),where+' must be an object');for(const k of Object.keys(o))fail(keys.includes(k),'unsupported '+where+'.'+k);}
function unique(list,where) {fail(Array.isArray(list),where+' must be an array');const ids=list.map(x=>x?.key);fail(ids.every(key)&&new Set(ids).size===ids.length,'duplicate/invalid '+where+' key');}
const text = x => typeof x === 'string' && x.trim();
const dataDisclosure = /(?:演示|模拟|样例|虚构)\s*数据(?:说明|声明)|(?:数据|页面).{0,20}(?:仅用于|只用于|用于验证|为离线(?:模拟|演示)|不连接生产系统)|仅用于.{0,12}(?:样式|交互)(?:与|和).{0,8}(?:验证|演示)|(?:不连接|未连接|不接入|未接入).{0,8}(?:生产|真实)(?:环境|系统)?/i;
function assertNoDataDisclosure(config) {
  const copy = [
    ...(config.filters||[]).flatMap(f=>[f.label,...(f.options||[]).map(o=>o.label),...(f.presets||[]).map(p=>p.label)]),
    ...(config.queries||[]).map(q=>q.note),
    ...(config.definitions||[]).flatMap(d=>[d.title,d.text]),
    ...(config.views||[]).flatMap(v=>[v.title,...(v.blocks||[]).flatMap(b=>[
      b.title,b.description,b.text,b.action?.label,b.link?.label,
      ...(b.columns||[]).map(c=>c.label),...(b.variants||[]).map(x=>x.label)
    ])])
  ];
  fail(!copy.some(value=>typeof value==='string'&&dataDisclosure.test(value)),'看板页面不得显示演示/模拟数据说明；请将数据来源信息保留在交付或验证资料中');
}
function expr(e,fields,depth=0) {
  fail(depth<12,'expression is too deep');
  if(typeof e==='number'){fail(Number.isFinite(e),'nonfinite expression');return;}
  if(typeof e==='string'){fail(fields.has(e),'unknown expression field '+e);return;}
  only(e,['op','args'],'expression');fail(['add','subtract','multiply','divide'].includes(e.op)&&Array.isArray(e.args)&&e.args.length===2,'expression needs two operands');
  e.args.forEach(arg=>expr(arg,fields,depth+1));
}
export function dashboardFields(config) {
  return Object.entries(config.sources).flatMap(([name,fields])=>Object.keys(fields).map(field=>name+'.'+field)).sort();
}
export function validateDashboardEvidence(config,source) {
  for(const view of config.views)for(const block of view.blocks)fail(text(block.sourceQuote)&&source.includes(block.sourceQuote),'missing block source quote: '+block.key);
  for(const filter of config.filters)if(filter.optionsPending)fail(text(filter.optionsPending.sourceQuote)&&source.includes(filter.optionsPending.sourceQuote),'missing pending filter source quote: '+filter.key);
}
export function prepareDashboard(config, datasets, actions) {
  only(config,['sources','filters','queries','views','definitions','thresholds','initialView','comparison'],'config');
  assertNoDataDisclosure(config);
  fail(object(config.sources)&&Object.keys(config.sources).length>0,'sources required');
  for(const[name,fields]of Object.entries(config.sources)) {
    fail(key(name)&&Object.hasOwn(datasets,name)&&object(fields),'unknown source '+name);
    fail(Object.keys(fields).length>0,'empty source fields');
    for(const[field,type]of Object.entries(fields))fail(key(field)&&['text','number','date'].includes(type),'invalid source field '+name+'.'+field);
    for(const row of datasets[name].records)for(const[field,type]of Object.entries(fields)) {
      const value=Object.hasOwn(row,field)?row[field]:null;
      if(value==null)continue;
      fail(type==='number'?typeof value==='number'&&Number.isFinite(value):type==='date'?globalThis.DashboardData.day(value):typeof value==='string','invalid '+name+'.'+field+' value');
    }
  }
  if(config.comparison){only(config.comparison,['default'],'comparison');fail(['period','year','off'].includes(config.comparison.default),'invalid comparison mode');}
  unique(config.filters,'filters');unique(config.queries,'queries');unique(config.views,'views');
  unique(config.definitions,'definitions');unique(config.thresholds,'thresholds');
  fail(config.views.length>0&&config.views.some(v=>v.key===(config.initialView||config.views[0].key)),'missing initial view');
  fail(actions.every(a=>dashboardActions.includes(a)),'unsupported action');
  const requireAction = a => fail(actions.includes(a),'requiredActions missing '+a);
  if(config.views.length>1)requireAction('switch-tab');
  if(config.filters.length)requireAction('search');
  if(config.definitions.length)requireAction('definitions');
  if(config.thresholds.length)requireAction('thresholds');
  for(const f of config.filters) {
    only(f,['key','label','type','default','options','presets','optionsPending','scope'],'filter');fail(text(f.label)&&['select','organization','dateRange'].includes(f.type),'invalid filter');
    if(f.scope){
      only(f.scope,['blocks'],'filter scope');
      fail(Array.isArray(f.scope.blocks)&&f.scope.blocks.length&&new Set(f.scope.blocks).size===f.scope.blocks.length&&f.scope.blocks.every(k=>config.views.some(view=>view.blocks?.some(block=>block.key===k))),'filter scope requires distinct existing block keys');
    }
    if(f.type==='dateRange'){fail(f.optionsPending===undefined,'pending options require a selection filter');fail(Array.isArray(f.default)&&f.default.length===2&&f.default.every(globalThis.DashboardData.day)&&f.default[0]<=f.default[1],'ordered date range required');}
    else {
      fail(Array.isArray(f.options),'filter options required');
      if(f.optionsPending!==undefined){
        const pending=f.optionsPending;only(pending,['code','field','sourceQuote','source'],'pending filter');
        fail(f.options.length===0&&pending.code==='FILTER_OPTIONS_MISSING'&&text(pending.sourceQuote)&&(pending.source==null||object(pending.source)),'invalid pending filter domain');
        fail(key(pending.field)&&Object.values(config.sources).some(fields=>Object.hasOwn(fields,pending.field)),'unknown pending filter field');
      }else fail(f.options.length>0,'empty filter options require pending source metadata');
      const values=f.options.map(o=>o.value);fail(values.every(v=>typeof v==='string'&&v)&&new Set(values).size===values.length,'unique string filter options required');
      f.options.forEach(o=>{only(o,['value','label','parent'],'option');fail(text(o.label),'option label required');if(o.parent)fail(values.includes(o.parent)&&o.parent!==o.value,'invalid organization parent');});
      for(const o of f.options){const seen=new Set();let node=o;while(node?.parent){fail(!seen.has(node.value),'organization cycle');seen.add(node.value);node=f.options.find(n=>n.value===node.parent);}}
      fail(f.default===''||values.includes(f.default),'invalid filter default');
    }
  }
  for(const f of config.filters)if(f.presets){fail(f.type==='dateRange'&&Array.isArray(f.presets),'presets require date filter');for(const p of f.presets){only(p,['label','value'],'preset');fail(text(p.label)&&Array.isArray(p.value)&&p.value.length===2&&p.value.every(globalThis.DashboardData.day)&&p.value[0]<=p.value[1],'invalid date preset');}}
  function requireConfiguredThreshold(name, usage) {
    const threshold = config.thresholds.find(item => item.key === name);
    fail(threshold, 'unknown threshold '+name);
    fail(threshold.nullable !== true, 'nullable threshold '+name+' is not supported by '+usage);
    return threshold;
  }
  const outputs=new Map();
  for(const q of config.queries) {
    only(q,['key','dataset','filters','where','groupBy','metrics','select','calculate','orderBy','limit','cumulative','window','note','lastDays','bucket','windows','factPolicy'],'query');
    fail(Object.hasOwn(config.sources,q.dataset),'query source not declared');const fields={...config.sources[q.dataset]};
    if(q.bucket){const b=q.bucket;only(b,['key','field','minimum','threshold','labels'],'bucket');requireConfiguredThreshold(b.threshold,'bucket');fail(key(b.key)&&!Object.hasOwn(fields,b.key)&&fields[b.field]==='number'&&Number.isFinite(b.minimum)&&config.thresholds.some(t=>t.key===b.threshold&&t.min>=b.minimum)&&Array.isArray(b.labels)&&b.labels.length===3&&b.labels.every(text),'invalid bucket');fields[b.key]='text';}
    const field=name=>fail(Object.hasOwn(fields,name),'unknown source field '+q.dataset+'.'+name);
    if (q.factPolicy) {
      const policy=q.factPolicy;
      only(policy,['identity','kindField','excludeKinds','unitFields','missingValues'],'factPolicy');
      if(policy.missingValues!=null)fail(['propagate','ignore'].includes(policy.missingValues),'invalid factPolicy missingValues');
      for(const name of ['identity','unitFields']) if(policy[name]!=null) {
        fail(Array.isArray(policy[name])&&policy[name].length&&new Set(policy[name]).size===policy[name].length,'invalid factPolicy '+name);
        policy[name].forEach(field);
      }
      if(policy.kindField!=null) {
        field(policy.kindField);
        fail(Array.isArray(policy.excludeKinds)&&policy.excludeKinds.length&&policy.excludeKinds.every(v=>typeof v==='string'),'factPolicy kindField requires explicit excludeKinds');
      }
      if(policy.excludeKinds!=null)fail(policy.kindField,'factPolicy excludeKinds requires kindField');
    }
    fail(object(q.filters)&&config.filters.every(f=>Object.hasOwn(q.filters,f.key)),'every query must declare each filter mapping or false');
    for(const[name,binding]of Object.entries(q.filters)) {
      const filter=config.filters.find(f=>f.key===name);fail(filter,'unknown query filter');if(binding!==false){field(binding);if(filter.optionsPending)fail(binding===filter.optionsPending.field,'pending filter field must match query binding');if(filter.type==='dateRange'&&!q.window)fail(fields[binding]==='date','date filter must bind date field');}
    }
    if(Object.values(q.filters).includes(false))fail(text(q.note),'filter-independent query requires visible note');
    if(q.windows){fail(!q.window&&!q.lastDays&&Array.isArray(q.windows)&&q.windows.length>0,'explicit windows cannot combine with window/lastDays');for(const w of q.windows){only(w,['start','end'],'window');fail(globalThis.DashboardData.day(w.start)&&globalThis.DashboardData.day(w.end)&&w.start<=w.end,'invalid explicit window');}fail(text(q.note),'explicit windows require note');fail(config.filters.some(f=>f.type==='dateRange'&&fields[q.filters[f.key]]==='date'),'explicit windows require mapped date field');}
    if(q.window){only(q.window,['start','end'],'window');fail(globalThis.DashboardData.day(q.window.start)&&globalThis.DashboardData.day(q.window.end)&&q.window.start<=q.window.end,'invalid precomputed window');fail(config.filters.some(f=>f.type==='dateRange'&&q.filters[f.key]),'precomputed window requires date filter');fail(text(q.note),'precomputed query requires window note');}
    if(q.lastDays!=null)fail(Number.isInteger(q.lastDays)&&q.lastDays>0&&!q.window&&config.filters.some(f=>f.type==='dateRange'&&q.filters[f.key]),'lastDays requires mapped date filter and no fixed window');
    for(const rule of q.where||[]) {only(rule,['field','op','value'],'predicate');field(rule.field);fail(['eq','in','gte','lte'].includes(rule.op),'unknown predicate');if(object(rule.value)){only(rule.value,['threshold'],'predicate parameter');requireConfiguredThreshold(rule.value.threshold,'query predicate');fail(config.thresholds.some(t=>t.key===rule.value.threshold)&&['gte','lte'].includes(rule.op),'invalid threshold predicate');}else fail(rule.op==='in'?Array.isArray(rule.value)&&rule.value.every(x=>['string','number'].includes(typeof x)):rule.value===null||['string','number'].includes(typeof rule.value),'invalid predicate value');}
    let names;
    if(q.select){fail(!q.metrics&&!q.groupBy&&!q.cumulative,'select cannot aggregate');fail(Array.isArray(q.select)&&q.select.length&&new Set(q.select).size===q.select.length,'invalid select');q.select.forEach(field);names=new Set(q.select);}
    else {
      fail(Array.isArray(q.groupBy)&&new Set(q.groupBy).size===q.groupBy.length,'groupBy required');q.groupBy.forEach(field);unique(q.metrics,'metrics');fail(q.metrics.length,'metrics required');names=new Set(q.groupBy);
      for(const m of q.metrics) {only(m,['key','op','field','where'],'metric');fail(!names.has(m.key),'metric collision');fail(['sum','count','distinct','avg','min','max'].includes(m.op),'unknown aggregate');if(m.field)field(m.field);else fail(m.op==='count','metric field required');if(!['count','distinct'].includes(m.op))fail(fields[m.field]==='number','numeric aggregate requires number field');for(const rule of m.where||[]){only(rule,['field','op','value'],'metric predicate');field(rule.field);fail(['eq','in','gte','lte'].includes(rule.op),'invalid metric predicate');if(object(rule.value)){only(rule.value,['threshold'],'parameter');requireConfiguredThreshold(rule.value.threshold,'metric predicate');fail(config.thresholds.some(t=>t.key===rule.value.threshold)&&['gte','lte'].includes(rule.op),'unknown threshold');}else fail(rule.op==='in'?Array.isArray(rule.value)&&rule.value.every(v=>['number','string'].includes(typeof v)):rule.value===null||['number','string'].includes(typeof rule.value),'invalid metric predicate value');}names.add(m.key);}
    }
    unique(q.calculate||[],'calculate');for(const c of q.calculate||[]){only(c,['key','expression'],'calculation');fail(!names.has(c.key),'calculation collision');expr(c.expression,names);names.add(c.key);}
    for(const o of q.orderBy||[]){only(o,['field','direction'],'sort');fail(names.has(o.field)&&['asc','desc'].includes(o.direction),'invalid query sort');}
    if(q.cumulative){only(q.cumulative,['field','key'],'cumulative');fail(q.orderBy?.length&&names.has(q.cumulative.field)&&key(q.cumulative.key)&&!names.has(q.cumulative.key),'invalid cumulative');names.add(q.cumulative.key);}
    if(q.limit!=null)fail(Number.isInteger(q.limit)&&q.limit>0,'invalid limit');
    outputs.set(q.key,names);
  }
  for(const d of config.definitions){only(d,['key','title','text'],'definition');fail(text(d.title)&&text(d.text),'empty definition');}
  for(const t of config.thresholds) {
    only(t,['key','label','default','min','max','unit','nullable'],'threshold');
    const nullable = t.nullable === true;
    const validFlag = !Object.hasOwn(t,'nullable') || typeof t.nullable === 'boolean';
    const validBounds = ['min','max'].every(name => !Object.hasOwn(t,name) || Number.isFinite(t[name]));
    fail(text(t.label) && validFlag && validBounds && Object.hasOwn(t,'default') &&
      (nullable || [t.default,t.min,t.max].every(Number.isFinite)) &&
      globalThis.DashboardData.thresholdValueAccepted(t,t.default),'invalid threshold');
  }
  const ids=new Set();
  function action(a,fields) {
    only(a,['type','target','filter','field','value','label'],'action');fail(['view','filter','detail','local'].includes(a.type),'invalid block action');
    if(a.value!==undefined || a.filter!==undefined || a.field!==undefined){
      fail(['view','filter'].includes(a.type)&&typeof a.filter==='string','only view/filter actions may pass a filter');
      const def=config.filters.find(f=>f.key===a.filter&&f.type!=='dateRange');
      fail(def&&((a.value===undefined&&fields.has(a.field))||(a.field===undefined&&def.options.some(o=>o.value===a.value))),'action needs a known row field or an explicitly declared filter option');
    }
    if(a.type==='view'){
      const destination=config.views.find(v=>v.key===a.target);
      fail(destination,'unknown target view');
      const scope=config.filters.find(f=>f.key===a.filter)?.scope;
      if(scope)fail(destination.blocks.some(block=>scope.blocks.includes(block.key)),'view action must pass its filter to a subscribing destination');
      requireAction('drill');
    }
    if(a.type==='filter'){fail(config.filters.some(f=>f.key===a.filter&&f.type!=='dateRange')&&(fields.has(a.field)||typeof a.value==='string'),'invalid filter action');requireAction('drill');}
    if(a.type==='detail')requireAction('detail');
    if(a.type==='local'){fail(text(a.label),'local action needs label');requireAction('local-action');}
  }
  for(const v of config.views){
    only(v,['key','title','blocks'],'view');fail(text(v.title)&&Array.isArray(v.blocks)&&v.blocks.length,'view title/blocks required');
    for(const b of v.blocks){
      only(b,['key','type','title','query','span','sourceQuote','description','definition','field','unit','precision','scale','comparison','trend','chart','columns','labelField','valueField','rowField','columnField','variants','action','threshold','text','pageSize','steps','icon','tone','sparkline','support','comparisonMode','notePlacement','bindings','link','ranked','ring','height','maximizable','drill','linkage','pointAction'],'block');
      fail(key(b.key)&&!ids.has(b.key),'duplicate block key');ids.add(b.key);fail(blockTypes.includes(b.type)&&text(b.title),'invalid block');fail([1,2,3,4,undefined].includes(b.span),'span must be 1..4');
      if(b.maximizable!==undefined)fail(b.type==='chart'&&typeof b.maximizable==='boolean','maximizable requires a chart and a boolean');
      if(b.drill||b.linkage||b.pointAction)fail(b.type==='chart','drill, linkage and pointAction belong to charts');
      if(b.drill){
        only(b.drill,['levels'],'drill');unique(b.drill.levels,'drill levels');
        fail(b.drill.levels.length>=2,'drill requires at least two levels');
        for(const level of b.drill.levels){only(level,['key','label'],'drill level');fail(text(level.label),'drill level label required');}
        requireAction('drill');
      }
      if(b.linkage){
        fail(!b.pointAction&&!b.action,'linkage owns the point action; use a separate header or legend link');
        only(b.linkage,['field','targets'],'linkage');
        fail(key(b.linkage.field)&&Array.isArray(b.linkage.targets)&&b.linkage.targets.length&&new Set(b.linkage.targets.map(t=>t.block)).size===b.linkage.targets.length,'linkage requires distinct target blocks');
        for(const t of b.linkage.targets){
          only(t,['block','field'],'link target');
          const target=v.blocks.find(item=>item.key===t.block&&item!==b);
          fail(target&&!['text','summary','funnel'].includes(target.type),'link target must be a data block in the same view');
          for(const presentation of target.variants||[target]){
            const query=config.queries.find(q=>q.key===presentation.query);
            fail(query&&Object.hasOwn(config.sources[query.dataset],t.field),'link target needs a declared source field');
          }
        }
        requireAction('drill');
      }
      fail(!b.variants||b.type==='chart','variants require a chart');
      fail(!b.chart||b.type==='chart','chart config on non-chart block');
      if(b.height!=null)fail(b.type!=='metric'&&Number.isInteger(b.height)&&b.height>=260&&b.height<=800,'card height must be 260..800px and cannot be set on metric cards');
      if(b.type==='chart')fail(Number.isInteger(b.height)&&b.height>=260&&b.height<=800,'chart cards require total height 260..800px');
      fail(!b.columns||['table','ledger','notice'].includes(b.type),'columns on non-tabular block');
      fail(!b.text||['text','summary'].includes(b.type),'text on non-text block');
      fail(!(b.comparison||b.trend||b.threshold)||b.type==='metric','metric behavior on non-metric block');
      if(b.ranked!=null)fail(b.type==='table'&&typeof b.ranked==='boolean','ranked requires table');
      if(b.notePlacement==='definition')fail(b.definition,'definition note placement requires definition');
      if(b.notePlacement)fail(['card','definition'].includes(b.notePlacement),'invalid note placement');
      if(b.type==='metric')fail(b.notePlacement!=='card','metric cards do not display query notes on the card');
      if(b.comparisonMode)fail(b.type==='metric'&&b.comparisonMode==='points','points comparison requires metric');
      if(b.tone)fail(['orange','green','blue','purple','gold','cyan','teal','rose'].includes(b.tone),'invalid metric tone');
      if(b.icon)fail(key(b.icon),'invalid icon');
      if(b.ring!=null)fail(b.type==='metric'&&b.ring===true&&b.unit==='%','ring requires ring:true on a percentage metric');
      if(b.link){fail(b.link.type==='view','header link must target a view');action(b.link,new Set());}
      for(const item of [b.sparkline,b.support].filter(Boolean)){only(item,['query','field','label','unit','precision',...(item===b.sparkline?['tone']:[])],'metric decoration');fail(b.type==='metric'&&outputs.get(item.query)?.has(item.field),'invalid metric decoration');if(item.tone)fail(item===b.sparkline&&['orange','green','blue','purple','gold','cyan','teal','rose'].includes(item.tone),'invalid sparkline tone');}
      if(b.definition)fail(config.definitions.some(d=>d.key===b.definition),'unknown definition');
      if(b.type==='summary'){for(const match of b.text?.matchAll(/\{([A-Za-z][A-Za-z0-9_-]*)\}/g)||[])fail(Object.hasOwn(b.bindings||{},match[1]),'missing summary binding');if(b.action)action(b.action,new Set());fail(text(b.text)&&object(b.bindings),'summary text/bindings required');for(const [key,item]of Object.entries(b.bindings)){only(item,['query','field','unit','precision','scale'],'summary binding');fail(outputs.get(item.query)?.has(item.field),'unknown summary binding');}continue;}
      if(b.definition)fail(config.definitions.some(d=>d.key===b.definition),'unknown definition');
      if(b.threshold){only(b.threshold,['key','direction'],'threshold binding');fail(config.thresholds.some(t=>t.key===b.threshold.key)&&['above','below'].includes(b.threshold.direction),'invalid threshold binding');}
      if(b.precision!=null)fail(Number.isInteger(b.precision)&&b.precision>=0&&b.precision<=6,'invalid precision');
      if(b.scale!=null)fail(Number.isFinite(b.scale)&&b.scale>0,'invalid scale');
      if(b.comparison)fail(['period','year'].includes(b.comparison),'unknown comparison');
      if(b.trend)fail(['higher','lower','neutral'].includes(b.trend),'unknown trend meaning');
      if(b.type==='text'){fail(text(b.text)&&!b.query,'text block needs text only');continue;}
      if(b.steps){fail(b.type==='funnel'&&!b.query&&!b.variants&&!b.action&&Array.isArray(b.steps)&&b.steps.length>0,'steps require funnel without query/action');for(const step of b.steps){only(step,['label','query','field'],'funnel step');fail(text(step.label)&&outputs.get(step.query)?.has(step.field),'unknown funnel step source');}fail(b.labelField==='label'&&b.valueField==='value','step funnel uses label/value fields');continue;}
      const variants=b.variants||[{key:'default',label:b.title,query:b.query,chart:b.chart}];unique(variants,'variants');
      if(b.variants){fail(!b.query&&!b.chart,'variants own query/chart');requireAction('switch-card');}
      for(const variant of variants){
        only(variant,['key','label','query','chart'],'variant');fail(text(variant.label)&&outputs.has(variant.query),'unknown block query');const fields=outputs.get(variant.query);
        if(b.notePlacement==='card')fail(text(config.queries.find(q=>q.key===variant.query)?.note),'card note placement requires query note');
        const field=f=>fail(fields.has(f),'unknown output field '+b.key+'.'+f);
        if(b.action)action(b.action,fields);
        if(b.pointAction)action(b.pointAction,fields);
        if(b.linkage){
          field(b.linkage.field);
          const sourceQuery=config.queries.find(q=>q.key===variant.query);
          const sourceType=config.sources[sourceQuery.dataset][b.linkage.field];
          fail(sourceType&&(sourceQuery.groupBy||sourceQuery.select||[]).includes(b.linkage.field),'linkage needs an original fact dimension');
          for(const target of b.linkage.targets){
            const receiver=v.blocks.find(other=>other.key===target.block);
            for(const part of receiver.variants||[receiver]){
              const targetQuery=config.queries.find(q=>q.key===part.query);
              fail(config.sources[targetQuery.dataset][target.field]===sourceType,'link dimensions must have matching types');
            }
          }
        }
        if(b.drill){
          const query=config.queries.find(q=>q.key===variant.query),first=b.drill.levels[0].key;
          fail(query.metrics?.length&&query.groupBy?.length===1&&query.groupBy[0]===first&&variant.chart?.x===first,'drill chart must group and label by its first level');
          fail(!query.cumulative&&!['scatter','pareto'].includes(variant.chart.type),'drill needs a categorical grouped chart');
          fail(!b.linkage&&!b.pointAction&&!b.action,'drill owns the point action; configure linkage or navigation on another chart');
          for(const level of b.drill.levels)fail(config.sources[query.dataset][level.key]==='text'&&!query.metrics.some(m=>m.key===level.key)&&!query.calculate?.some(c=>c.key===level.key),'drill level must name a distinct source dimension');
        }
        if(b.type==='metric'){field(b.field);fail(!variant.chart,'metric cannot have chart');if(b.comparison)fail(config.filters.some(f=>f.type==='dateRange'&&config.queries.find(q=>q.key===variant.query).filters[f.key]),'comparison requires mapped date range');}
        if(b.type==='chart') {
          const c=variant.chart;only(c,['type','x','series','size','labelField','target','xTarget','yTarget','xLabel','yLabel','y2Label','horizontal','scaleAxes','legendAction'],'chart');fail(chartTypes.includes(c.type),'unknown chart type');field(c.x);
          if(c.legendAction){fail(['pie','donut'].includes(c.type)&&c.legendAction.type==='view','category legend action requires a pie chart and a view destination');action(c.legendAction,fields);}
          fail(Array.isArray(c.series)&&c.series.length>0,'series required');
          for(const s of c.series){only(s,['field','label','kind','axis','unit','precision','scale','legendAction'],'series');field(s.field);if(s.legendAction){fail(!['pie','donut'].includes(c.type)&&s.legendAction.type==='view','series legend action must target a view on a Cartesian chart');action(s.legendAction,new Set());}fail(text(s.label)&&[0,1,undefined].includes(s.axis)&&['bar','line',undefined].includes(s.kind),'invalid series');}
          if(c.series.some(v=>v.legendAction))fail(new Set(c.series.map(s=>s.label)).size===c.series.length,'linked legends require distinct labels');
          fail(!['pie','donut','scatter'].includes(c.type)||c.series.length===1,'this chart type requires exactly one series');
          fail(!c.size||c.type==='scatter','size requires scatter');
          fail(!c.labelField||c.type==='scatter','labelField requires scatter');
          if(c.labelField)field(c.labelField);
          if(c.xTarget||c.yTarget)fail(c.type==='scatter'&&c.xTarget&&c.yTarget&&c.labelField,'quadrant scatter requires xTarget, yTarget and labelField');
          fail(!c.horizontal||!c.series.some(s=>s.axis===1),'horizontal charts do not support a secondary axis');
          for(const s of c.series)if(s.precision!=null)fail(Number.isInteger(s.precision)&&s.precision>=0&&s.precision<=6,'invalid series precision');
          if(c.scaleAxes!=null)fail(typeof c.scaleAxes==='boolean','invalid axis scaling');
          for(const s of c.series)if(s.scale!=null)fail(Number.isFinite(s.scale)&&s.scale>0,'invalid series scale');
          if(c.size)field(c.size);
          for(const key of [c.target,c.xTarget,c.yTarget].filter(Boolean)){fail(config.thresholds.some(t=>t.key===key),'unknown target threshold '+key);requireConfiguredThreshold(key,'chart target');}
        }
        if(['table','ledger','notice'].includes(b.type)){
          fail(Array.isArray(b.columns)&&b.columns.length,'columns required');unique(b.columns,'columns');
          for(const c of b.columns){only(c,['key','label','unit','precision','scale','secondaryField','format','action'],'column');field(c.key);if(c.action){fail(b.type==='table','column action requires table');action(c.action,fields);}if(c.secondaryField)field(c.secondaryField);if(c.format)fail(['rank','growth','status'].includes(c.format),'invalid column format');fail(text(c.label),'column label required');if(c.precision!=null)fail(Number.isInteger(c.precision)&&c.precision>=0&&c.precision<=6,'invalid column precision');if(c.scale!=null)fail(Number.isFinite(c.scale)&&c.scale>0,'invalid column scale');}
          if(b.type==='table'){requireAction('sort');requireAction('paginate');}
        }
        if(['funnel','organization','heatmap'].includes(b.type)){field(b.labelField||b.rowField);field(b.valueField);}
        if(b.type==='heatmap')field(b.columnField);
      }
      if(b.pageSize!=null)fail(b.type==='table'&&Number.isInteger(b.pageSize)&&b.pageSize>0&&b.pageSize<=100,'invalid table page size');
    }
  }
  for(const filter of config.filters.filter(f=>f.scope)){
    for(const key of filter.scope.blocks){
      const block=config.views.flatMap(v=>v.blocks).find(b=>b.key===key);
      const names=[block.query,block.support?.query,block.sparkline?.query,...(block.variants||[]).map(v=>v.query),...(block.steps||[]).map(s=>s.query),...Object.values(block.bindings||{}).map(b=>b.query)];
      fail(config.queries.some(q=>names.includes(q.key)&&typeof q.filters[filter.key]==='string'),'scoped filter has no declared query binding on '+key);
    }
  }
  return structuredClone(config);
}
