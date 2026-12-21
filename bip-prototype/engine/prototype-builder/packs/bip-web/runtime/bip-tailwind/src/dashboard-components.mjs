import {escape as e} from './components.mjs';

/** Shared six-dashboard shell. Business values only come from a local versioned dataset. */
export function sourceDashboardPage(model) {
  const kpis = model.dashboard.kpis.map(k => `<article class="dash-kpi"><span class="dash-kpi-label">${e(k.label)}</span><strong data-dash-kpi="${e(k.field)}">—</strong><small>${e(k.unit)}</small></article>`).join('');
  return `<main class="dash-page" data-ui="dashboard" aria-label="${e(model.title)}">
    <div class="dash-head"><div><div class="dash-eyebrow">YONDESIGN · 数据分析 / 1.5</div><h1>${e(model.title)}</h1><p>本地模拟数据 · 可离线操作 · 非实时业务结果</p></div><div class="dash-actions"><button type="button" data-action="dash-export">导出 JSON</button><button type="button" data-action="dash-csv">导出 CSV</button><button type="button" data-action="dash-import">导入 JSON</button><input data-dash-upload type="file" hidden accept=".json,application/json" aria-label="导入看板数据"></div></div>
    <section class="dash-filterbar" aria-label="看板筛选"><label>业务组织<select data-dash-filter="org"><option value="">全部组织</option></select></label><label>统计月份<select data-dash-filter="period"><option value="">全部月份</option></select></label><label>风险等级<select data-dash-filter="level"><option value="">全部等级</option></select></label><label class="dash-search-label">关键字<input data-dash-filter="search" type="search" placeholder="搜索组织或记录名称"></label><button type="button" data-action="dash-query" class="dash-search-btn">查询</button><button type="button" data-action="dash-reset">重置</button></section>
    <section class="dash-kpis" aria-label="核心指标">${kpis}</section>
    <div class="dash-panels">${model.dashboard.chartTitles.map((title,index)=>`<section class="dash-panel"><div class="dash-panel-title"><h2>${e(title)}</h2><span>${index===0?'结构分析':'趋势分析'}</span></div><div class="dash-chart" data-dash-chart="${index}" role="img" aria-label="${e(title)}"></div></section>`).join('')}</div>
    <section class="dash-panel dash-details"><div class="dash-panel-title"><h2>${e(model.dashboard.tableTitle)}</h2><span data-dash-total></span></div><div class="dash-tablewrap"><table><thead><tr><th>记录名称</th><th>业务组织</th><th>统计月份</th><th>风险等级</th><th>指标值</th><th>风险事件</th><th>状态</th></tr></thead><tbody data-dash-rows></tbody></table></div><div class="dash-tablebottom"><span data-dash-range></span><div><button type="button" data-action="dash-prev">上一页</button><span data-dash-page></span><button type="button" data-action="dash-next">下一页</button></div></div></section>
    <p class="dash-footnote" role="note">数据说明：仅使用页面内嵌演示记录；导入替换当前看板的数据，导出仅输出本地记录。未连接审批、权限、实时分析或远程服务。</p>
  </main>`;
}
