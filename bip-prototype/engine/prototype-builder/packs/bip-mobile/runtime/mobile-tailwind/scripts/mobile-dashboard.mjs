const need=(condition,message)=>{if(!condition)throw Error('Mobile dashboard: '+message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const only=(value,keys)=>object(value)&&Object.keys(value).every(key=>keys.includes(key));
const text=value=>typeof value==='string'&&!!value.trim();
export function validateMobileDashboard(page,pages) {
  const config=page.dashboard;
  need(only(config,['metrics','charts','filters']),'explicit metrics, charts and filters required');
  for(const key of ['filters','metrics','charts']) need(Array.isArray(config[key]),key+' must be an array');
  need(config.metrics.length+config.charts.length>0,'a reviewed metric or chart is required');
  need(Array.isArray(page.fields),'reviewed fields are required');
  const fields=new Map(page.fields.map(field=>[field.key,field])),ids=new Set(),globalKeys=new Set();
  const measure=(aggregation,key)=>aggregation==='count' ? key===undefined||fields.has(key) :
    aggregation==='sum' && fields.get(key)?.type==='number';
  function named(item,label) {
    need(text(item.key)&&item.key!=='global'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(item.key)&&!ids.has(item.key)&&text(label),'unique key and label required');
    ids.add(item.key);
  }
  for(const f of config.filters) {
    need(only(f,['key','label'])&&fields.has(f.key)&&text(f.label)&&!globalKeys.has(f.key),'unknown or duplicate filter field');
    globalKeys.add(f.key);
  }
  for(const m of config.metrics){
    need(only(m,['key','label','field','aggregate'])&&measure(m.aggregate,m.field),'invalid metric measure');
    named(m,m.label);
  }
  for(const c of config.charts){
    need(only(c,['key','title','type','dimension','measure','aggregate','filters','detailPage'])&&['bar','line'].includes(c.type)&&
      fields.has(c.dimension)&&measure(c.aggregate,c.measure),'invalid chart dimensions or measure');
    named(c,c.title);
    need(c.filters===undefined||Array.isArray(c.filters)&&new Set(c.filters).size===c.filters.length&&c.filters.every(key=>fields.has(key)),'invalid local filter fields');
    if(c.detailPage!==undefined)need(pages.some(dest=>dest.key===c.detailPage&&dest.mode==='mobile-list-card'&&dest.dataset===page.dataset),'detail target must be a reviewed list on the same dataset');
  }
  const actions=page.requiredActions||[];
  if(config.filters.length||config.charts.some(c=>c.filters?.length))need(actions.includes('filter'),'filter action must be declared');
  if(config.charts.some(c=>c.detailPage))need(actions.includes('drill'),'drill action must be declared');
}

import '../src/js/core/mobile-analysis.js';
/** Materialize the reviewed labels, choices, totals and group values before the page is opened. */
export function renderDashboard(page,records,escape) {
  const {aggregate,points,format}=globalThis.MobileAnalysis;
  const labels=new Map(page.fields.map(f=>[f.key,f.label]));
  const filter=(key,label,scope)=>{
    const values=[...new Set(records.map(row=>row[key]).filter(v=>['string','number','boolean'].includes(typeof v)))];
    return `<label>${escape(label)} <select aria-label="${escape(label)}" data-filter="${escape(key)}" data-scope="${escape(scope)}"><option value="">全部</option>${values.map(v=>`<option value="${escape(JSON.stringify(v))}">${escape(v)}</option>`).join('')}</select></label>`;
  };
  const config=page.dashboard;
  return {
    title:escape(page.title),
    filters:config.filters.map(f=>filter(f.key,f.label,'global')).join(''),
    metrics:config.metrics.map(m=>`<article data-metric="${escape(m.key)}" data-aggregate="${m.aggregate}" data-measure="${escape(m.field||'')}"><h2>${escape(m.label)}</h2><strong>${records.length?format(aggregate(records,m.aggregate,m.field)):'暂无数据'}</strong></article>`).join(''),
    charts:config.charts.map(c=>`<section data-chart="${escape(c.key)}" data-chart-type="${c.type}" data-dimension="${escape(c.dimension)}" data-aggregate="${c.aggregate}" data-measure="${escape(c.measure||'')}" data-detail="${escape(c.detailPage||'')}"><h2>${escape(c.title)}</h2>${(c.filters||[]).map(k=>filter(k,labels.get(k),c.key)).join('')}<div data-chart-output>${records.length?`<ul aria-label="${escape(c.title)}数据">${points(records,c.dimension,c.aggregate,c.measure).map(p=>`<li>${escape(p.key??'未填写')} ${format(p.value)}</li>`).join('')}</ul>`:'暂无数据'}</div></section>`).join('')
  };
}
