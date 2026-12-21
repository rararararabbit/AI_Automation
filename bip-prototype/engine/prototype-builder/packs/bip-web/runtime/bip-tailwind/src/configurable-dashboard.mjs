import './js/core/dashboard-data.js';
import './js/core/dashboard-content.js';
import {escape as esc} from './components.mjs';
import {sourceIcon as icon,sourceAction as action,sourceAnalyticsPageHeader,sourceQueryArea} from './list-components.mjs';
import {enterpriseAiExportIcon,enterpriseAiFullscreenIcon} from './dashboard-toolbar-icons.mjs';

export function sourceDashboardPage(model,datasets) {
  const c=model.dashboard,{content}=globalThis.DashboardContent;
  const filters=Object.fromEntries(c.filters.map(f=>[f.key,f.default]));
  const thresholds=Object.fromEntries(c.thresholds.map(t=>[t.key,t.default]));
  const globalResults=globalThis.DashboardData.evaluate(c,datasets,filters,false,thresholds);
  const initial=c.initialView||c.views[0].key;
  const definitionIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.2"/></svg>';
  const tool=(name,label,attrs)=>action(name==='info'?definitionIcon:icon(name),'dashboard-tool','bip-icon bip-borderless',`aria-label="${esc(label)}" title="${esc(label)}" ${attrs}`);
  const block=b=>{
    const defs=globalThis.DashboardData.filtersFor(c,b.key);
    const results=defs.some(f=>f.scope)?globalThis.DashboardData.evaluate(c,datasets,filters,false,thresholds,b.key):globalResults;
    const variant=b.variants?.[0]||b;
    const q=c.queries.find(q=>q.key===variant.query),rows=globalThis.DashboardData.blockRows(b,results,variant);
    const comparison=c.comparison?.default==='off'?undefined:b.comparison?(c.comparison?.default||b.comparison):undefined;
    const previous=comparison?globalThis.DashboardData.execute(q,datasets,filters,defs,comparison,thresholds):null;
    const jump=b.link||(b.action?.type==='view'?b.action:null);
    const hasThreshold=b.type==='metric'&&b.threshold;
    const metricValue=b.type==='metric'?rows[0]?.[b.field]:null;
    const metricLimit=hasThreshold?thresholds[b.threshold.key]:null;
    const metricHealth=hasThreshold?globalThis.DashboardData.thresholdIndicator(metricValue,metricLimit,b.threshold.direction):null;
    const actions=`<div class="db-card-actions">${b.variants?`<select class="bip-input" data-db-variant aria-label="${esc(b.title)}维度">${b.variants.map(v=>`<option value="${esc(v.key)}">${esc(v.label)}</option>`).join('')}</select>`:''}${b.maximizable?tool('maximize',b.title+'最大化','data-db-maximize aria-expanded="false"'):''}${b.definition?tool('info',b.title+'口径',`data-db-definition="${esc(b.definition)}"`):''}${jump?tool('arrow-right',jump.label||'查看详情',`data-db-jump="${esc(jump.target)}"`):''}</div>`;
    const heading=b.type==='summary'?'':b.type==='metric'
      ?`<header class="db-metric-head"><div class="db-metric-title">${b.icon?`<span class="db-metric-icon" aria-hidden="true">${icon(b.icon)}</span>`:''}<h2>${esc(b.title)}</h2>${hasThreshold?`<span class="db-health${metricHealth.warning?' is-warning':''}${metricHealth.neutral?' is-empty':''}" data-db-health data-db-threshold-state="${metricHealth.state}"><i aria-hidden="true"></i>${metricHealth.label}</span>`:''}</div>${actions}</header>`
      :`<header class="db-card-head"><div class="db-card-heading"><h2>${esc(b.title)}</h2>${b.description?`<p class="db-description">${esc(b.description)}</p>`:''}</div>${actions}</header>`;
    const span=b.type==='metric'?(b.span||1)*6:(b.span||2);
    const visual=b.type==='metric'?(b.sparkline?'spark':b.ring?'ring':'none'):null;
    return `<article class="db-card db-${b.type}-card" data-db-block="${esc(b.key)}"${b.tone?` data-tone="${esc(b.tone)}"`:''}${b.sparkline?.tone?` data-spark-tone="${esc(b.sparkline.tone)}"`:''}${visual?` data-metric-visual="${visual}"`:''}${b.height?` data-card-height="${b.height}"`:''} style="--db-span:${span}${b.height?`;--db-card-height:${b.height}px`:''}">${heading}<p class="db-query-note" data-db-query-note ${globalThis.DashboardData.queryNoteVisible(q,b.notePlacement,b.type)?'':'hidden'}>${esc(q?.note||'')}</p><div data-db-content>${content({...b,comparison},rows,previous,thresholds,{results})}</div></article>`;
  };
  const renderBlocks=items=>{
    const output=[];let metrics=[];
    const flushMetrics=()=>{if(!metrics.length)return;output.push(`<div class="db-metric-grid" data-count="${metrics.length}">${metrics.map(block).join('')}</div>`);metrics=[];};
    for(const item of items){if(item.type==='metric')metrics.push(item);else{flushMetrics();output.push(block(item));}}
    flushMetrics();return output.join('');
  };
  const dateFields=Object.entries(c.sources).flatMap(([source,fields])=>Object.entries(fields).filter(([,type])=>type==='date').map(([field])=>({source,field})));
  const latestDate=dateFields.flatMap(({source,field})=>(datasets[source]?.records||[]).map(row=>row[field])).filter(globalThis.DashboardData.day).sort().at(-1);
  const asOf=latestDate?`${latestDate.replaceAll('-','.')} 23:59`:'';
  const iconTool=(name,label,attrs)=>action(name==='download'?enterpriseAiExportIcon:name==='maximize'?enterpriseAiFullscreenIcon:icon(name),'dashboard-tool','bip-icon',`aria-label="${esc(label)}" title="${esc(label)}" ${attrs}`);
  const groupedTools=`<span class="bip-button-group" role="group" aria-label="看板操作">${model.requiredActions.includes('fullscreen')?iconTool('maximize','全屏','data-db-fullscreen aria-pressed="false"'):''}${model.requiredActions.includes('refresh')?iconTool('refresh','刷新','data-db-refresh'):''}</span>`;
  const tools=(asOf?`<span class="bip-analytics-data-asof" aria-label="数据截至 ${esc(asOf)}">${icon('refresh')}<span>数据截至 ${esc(asOf)}</span></span>`:'')+(c.thresholds.length?action('目标与阈值','dashboard-tool','','data-db-settings'):'')+(c.definitions.length?action('指标口径','dashboard-tool','','data-db-definitions'):'')+(model.requiredActions.includes('export')?iconTool('download','导出','data-db-export'):'')+groupedTools;
  const header=sourceAnalyticsPageHeader(model.title,tools);
  const query=(c.filters.some(f=>!f.scope)||c.comparison)?sourceQueryArea({formMarkup:'<div class="bip-query-form db-query-form"><div class="db-query-fields" data-dashboard-query-mount></div></div>',footer:action('返回上一级','dashboard-tool','','data-db-back hidden')}):action('返回上一级','dashboard-tool','','data-db-back hidden');
  function renderScopedFilters(view){
    const local=c.filters.filter(f=>f.scope?.blocks.some(key=>view.blocks.some(b=>b.key===key)));
    if(!local.length)return '';
    return '<div class="db-scoped-filters">'+local.map(f=>{
      const input=f.type==='dateRange'?f.default.map((v,i)=>`<input type="date" data-db-local-filter="${esc(f.key)}" data-bound="${i}" aria-label="${esc(f.label)}${i?'截止':'起始'}" value="${esc(v)}">`).join('—'):
        `<select data-db-local-filter="${esc(f.key)}" aria-label="${esc(f.label)}"${f.optionsPending?' disabled':''}><option value="">全部</option>${f.options.map(o=>`<option value="${esc(o.value)}"${o.value===f.default?' selected':''}>${esc(o.label)}</option>`).join('')}</select>`;
      return `<div><span>${esc(f.label)}</span>${input}<button type="button" class="db-link" data-db-reset-local="${esc(f.key)}" aria-label="重置${esc(f.label)}">重置</button></div>`;
    }).join('')+'</div>';
  }
  const tabSeeds=c.views.map(v=>`<section data-dashboard-tab-seed="${esc(v.key)}" data-tab-label="${esc(v.title)}" class="db-grid">${renderScopedFilters(v)}${renderBlocks(v.blocks)}</section>`).join('');
  return `<main class="db-board" data-ui="dashboard" aria-label="${esc(model.title)}">${header}${query}<div class="db-status-line" data-db-status role="status" aria-live="polite"></div><div data-dashboard-tabs-mount data-initial-view="${esc(initial)}" data-hide-navigation="${c.views.length<2}">${tabSeeds}</div></main>`;
}
