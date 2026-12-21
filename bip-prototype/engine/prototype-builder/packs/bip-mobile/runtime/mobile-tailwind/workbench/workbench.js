const config = window.mobileWorkbench || JSON.parse(document.getElementById('workbench-data').textContent);
const {workspaces, organization, demo} = config;
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const $ = id => document.getElementById(id);
const icon = name => `<svg class="icon" viewBox="0 0 1024 1024" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
const appIcon = name => name.startsWith('wb-')
  ? `<svg class="icon" viewBox="0 0 35 35" aria-hidden="true"><use href="#${name}"></use></svg>`
  : icon(name.replace(/^icon-/, ''));
const next = icon('arcchevron-right');
const categories = config.order || ['销售', '采购', '财税', '卖家服务', '员工服务'];
const control = (target, className, name, content, attributes = '') => target
  ? `<a class="${className}" href="${escape(target)}.html" ${name} ${attributes}>${content}</a>`
  : `<button class="${className}" type="button" ${name} ${attributes} aria-haspopup="dialog">${content}</button>`;
const allApps = categories.flatMap(category => workspaces[category].apps.map(([name, , , , target]) => [category, name, target]));
const sheet = $('sheet');
const sheetContent = $('sheet-content');
const appPages = $('app-pages');
let active = categories[0];
let employeeTab = 0;

if (!demo) {
  $('organization-name').textContent = organization;
  $('bottom-nav').hidden = true;
}
$('topbar-actions').innerHTML = [['search', '搜索应用', 'arcsearch'], ['apps', '全部应用', 'arcgrid'], ['quick', '快捷操作', 'arcplus-circle']]
  .filter(() => demo || allApps.length)
  .map(([panel, label, glyph]) => `<button class="icon-button" type="button" data-sheet="${panel}" ${panel === 'search' ? 'data-action="workbench-search"' : panel === 'apps' && !demo ? 'data-action="navigate"' : ''} aria-label="${label}" aria-haspopup="dialog">${icon(glyph)}</button>`).join('');
$('bottom-nav').innerHTML = [['消息', 'arcmessage-circle'], ['AI', 'arcmic'], ['工作圈', 'arcpeople'], ['工作台', 'arcgrid'], ['通讯录', 'arcperson'], ['更多', 'arcmore-horizontal']]
  .map(([label, glyph]) => `
    <button class="nav-button" type="button" data-nav="${label}" ${label === '工作台' ? 'aria-current="page"' : 'aria-haspopup="dialog"'}>
      <span class="nav-glyph">${icon(glyph)}${label === '消息' ? '<span class="message-count" aria-label="9 条未读">9</span>' : ''}</span>
      ${label}
    </button>`).join('');
$('category-menu').innerHTML = icon('arcmenu');
$('category-menu').dataset.sheet = 'categories';
$('sheet-close').innerHTML = icon('arcclose');

function render() {
  const workspace = workspaces[active];
  document.querySelector('.workbench').dataset.theme = workspace.theme || '';
  $('workspace-intro').hidden = !workspace.title;
  $('workspace-title').textContent = workspace.title || '';
  $('workspace-description').textContent = workspace.description || '';
  $('purchase-promo').hidden = !workspace.promo;
  $('purchase-promo').textContent = workspace.promo || '';
  $('categories').innerHTML = categories.map(name => `<button class="category" type="button" data-category="${escape(name)}" data-action="switch-tab" aria-pressed="${name === active}">${escape(name)}</button>`).join('');

  const opportunities = workspace.opportunities || [];
  $('opportunities').hidden = !opportunities.length;
  $('opportunities').innerHTML = opportunities.length ? `
    <div class="opportunity-heading">
      <h2>客户公开商机</h2>
      <button class="icon-button" type="button" data-sheet="opportunityFilter" aria-label="筛选公开商机">${icon('arcfunnel')}</button>
      <button class="icon-button" type="button" data-sheet="opportunities" aria-label="查看客户公开商机">${next}</button>
    </div>
    ${opportunities.map(([name, deadline, target], index) => control(target, 'opportunity-row', `data-opportunity="${index}"`, `
        <span class="opportunity-title">${demo ? '<span class="opportunity-status">进行中</span>' : ''}<strong>${demo ? '【询价公告】' : ''}${escape(name)}</strong></span>
        <span class="opportunity-meta"><span>采购方：${escape(organization)}</span><span>截止时间：<time>${escape(deadline)}</time></span></span>`)).join('')}` : '';

  const notices = workspace.notices || [];
  $('employee-notices').hidden = !notices.length;
  $('employee-notices').innerHTML = notices.map(([label, count, glyph, target], index) =>
    control(target, 'employee-notice', `data-employee-notice="${index}"`, `${appIcon(glyph)}<span>${escape(label)}</span><strong>${escape(count)}</strong>`)).join('');
  $('employee-inbox').hidden = !workspace.inbox;
  if (workspace.inbox) renderEmployeeInbox(workspace.inbox);

  const appsTitle = workspace.appsTitle ?? '常用应用';
  $('applications').hidden = !workspace.apps.length;
  $('applications').setAttribute('aria-label', appsTitle || '业务应用');
  $('applications').classList.toggle('single-row', workspace.appsRows === 1);
  $('apps-title').parentNode.hidden = !appsTitle;
  $('apps-title').textContent = appsTitle;
  const appButton = ([name, glyph, tone = '', badge, target]) => control(target, 'app-button',
    `data-app="${escape(name)}" data-domain="${escape(active)}"`,
    `<span class="app-icon" data-tone="${escape(tone || '')}">${appIcon(glyph)}${badge ? `<span class="app-icon-badge">${appIcon(badge)}</span>` : ''}</span>${escape(name)}`,
    target ? 'data-workbench-route data-action="navigate"' : '');
  const appsPerPage = (workspace.appsRows || 2) * 4;
  const pages = Array.from({length: Math.ceil(workspace.apps.length / appsPerPage)}, (_, index) => workspace.apps.slice(index * appsPerPage, (index + 1) * appsPerPage));
  appPages.innerHTML = pages.map(page => `<div class="app-page">${page.map(appButton).join('')}</div>`).join('');
  appPages.scrollLeft = 0;
  $('app-page-controls').innerHTML = pages.length > 1 ? pages.map((_, index) => `<button class="page-dot" type="button" data-page="${index}" aria-label="应用第 ${index + 1} 页" aria-current="${index === 0}"></button>`).join('') : '';

  const financeOverview = $('finance-overview');
  financeOverview.hidden = !workspace.finance;
  financeOverview.innerHTML = workspace.finance ? renderFinanceOverview(workspace.finance) : '';

  const compactTasks = Boolean(workspace.tasksTitle);
  $('task-panel').hidden = !workspace.tasks.length;
  $('tasks-title').textContent = workspace.tasksTitle || '待办与跟进';
  $('tasks').classList.toggle('compact', compactTasks);
  $('tasks').innerHTML = workspace.tasks.map(([name, value, target], index) =>
    control(target, 'metric' + (index === 0 && !compactTasks ? ' featured' : ''), `data-task="${index}"`, `<span>${escape(name)}</span><strong>${escape(value)}</strong>`)).join('');
  $('analytics').hidden = !workspace.analytics.length;
  $('analytics').innerHTML = workspace.analytics.map(([name, metrics, target, columns], index) => `
    <article class="panel analysis-group">
      ${index === 0 ? '<div class="panel-heading"><h2 id="analytics-title">分析看板</h2></div>' : ''}
      ${control(target,'analysis-button',`data-analysis="${index}"`,escape(name) + next)}
      <div class="stats ${columns ? 'configured-stats' : metrics.length === 3 ? 'receivables' : 'overview'}"${columns ? ` style="--metric-columns:${columns}"` : ''}>
        ${metrics.map(([label, value, share, options]) => {
          const content=`<div class="stat-value">${columns!==4&&options?.icon?appIcon(options.icon):''}<span>${escape(label)}</span><strong>${escape(value)}</strong></div>`+
            (share?`<span class="share-ring" style="--share:${share}" aria-label="占比 ${escape(share)}">${escape(share)}</span>`:'');
          return options?.target?`<a class="stat" data-workbench-route data-action="navigate" href="${escape(options.target)}.html">${content}</a>`:`<div class="stat">${content}</div>`;
        }).join('')}
      </div>
    </article>`).join('');
}

function renderFinanceOverview({title = demo ? '中端日版看板（万）' : '经营日报', metrics, daily}) {
  return `
    <div class="finance-metrics" aria-label="财税关键指标">
      ${metrics.map(([label, value, notes, target], index) => control(target, 'finance-metric', `data-finance-metric="${index}"`, `
          <span>${escape(label)}</span>
          <strong>${escape(value)}</strong>
          <span class="finance-metric-notes">${notes.map(([note, tone = '']) => `<small class="${escape(tone)}">${escape(note)}</small>`).join('')}</span>`)).join('')}
    </div>
    <section class="finance-daily" aria-labelledby="finance-daily-title">
      <header><h2 id="finance-daily-title">${escape(title)}</h2><span class="finance-daily-icon">${icon('arccheckmark-circle')}</span></header>
      <dl>${daily.map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    </section>`;
}

function renderEmployeeInbox(inbox) {
  const [, items] = inbox[employeeTab];
  $('employee-inbox').innerHTML = `
    <nav class="employee-inbox-tabs" aria-label="事项状态">
      ${inbox.map(([label], index) => `<button type="button" data-employee-tab="${index}" aria-pressed="${index === employeeTab}">${escape(label)}</button>`).join('')}
    </nav>
    <div class="employee-inbox-items">
      ${items.map(([title, description, date, unread, target], index) => control(target, 'employee-item', `data-employee-item="${index}"`, `
          <span class="employee-item-title"><strong>${escape(title)}</strong>${unread ? '<span class="unread-dot" aria-label="未读"></span>' : ''}</span>
          <span class="employee-item-meta"><span>${escape(description)}</span><time>${escape(date)}</time></span>`)).join('')}
    </div>
    <button class="employee-list-link" type="button" data-sheet="employeeList" aria-haspopup="dialog">进入列表</button>`;
}

function openSheet(title, content) {
  $('sheet-title').textContent = title;
  sheetContent.innerHTML = content;
  if (!sheet.open) sheet.showModal();
  (sheetContent.querySelector('input') || $('sheet-close')).focus();
}

const rows = content => `<div class="sheet-list">${content.join('')}</div>`;
const row = (label, detail) => `<div class="sheet-row"><span>${escape(label)}</span><small>${escape(detail)}</small></div>`;
const appRow = ([domain, label, target]) => control(target, 'sheet-row',
  `data-app="${escape(label)}" data-domain="${escape(domain)}"`, `${escape(label)}<small>${escape(domain)}</small>`,
  target ? 'data-workbench-route data-action="navigate"' : '');

function openApps(search) {
  openSheet(search ? '搜索应用' : '全部应用', `${search ? '<input type="search" placeholder="输入应用名称或业务分类" aria-label="应用名称或业务分类">' : ''}<div id="app-results" aria-live="polite">${rows(allApps.map(appRow))}</div>`);
}

sheetContent.addEventListener('input', event => {
  const query = event.target.value.trim().toLowerCase();
  const matches = allApps.filter(app => app.slice(0, 2).some(value => value.toLowerCase().includes(query)));
  $('app-results').innerHTML = matches.length ? rows(matches.map(appRow)) : '<p>没有找到相关应用。</p>';
});

const panels = {
  employeeList: () => {
    const [label, items] = workspaces[active].inbox[employeeTab];
    openSheet(label, rows(items.map(([title, , date]) => row(title, date))));
  },
  opportunities: () => openSheet('客户公开商机', rows(workspaces[active].opportunities.map(([name, deadline]) => row(name, deadline)))),
  opportunityFilter: () => openSheet('商机筛选', rows([row('当前状态', '进行中')])),
  organization: () => openSheet('所属组织', rows([row(organization, '当前组织')])),
  search: () => openApps(true),
  apps: () => openApps(false),
  quick: () => openSheet('快捷操作', rows(workspaces[active].apps.slice(0, 3).map(([label, , , , target]) => appRow([active, label, target])))),
  categories: () => openSheet('全部分类', rows(categories.map(name => `<button class="sheet-row" type="button" data-category="${escape(name)}">${escape(name)}${name === active ? '<small>当前分类</small>' : ''}</button>`)))
};

const navPanels = {
  消息: () => openSheet('消息', rows([row('本周销售简报', '今天'), row('订单处理提醒', '昨天')])),
  AI: () => openSheet('AI', rows([row('订单处理摘要', '示例'), row('回款趋势解读', '示例')])),
  工作圈: () => openSheet('工作圈', rows([row('销售协同', '业务群组'), row('运营月报', '团队动态')])),
  通讯录: () => openSheet('通讯录', rows([row('销售运营组', '示例部门'), row('客户服务组', '示例部门')])),
  更多: panels.apps
};

document.addEventListener('click', event => {
  if (event.target === sheet) sheet.close();
  const button = event.target.closest('button');
  if (!button) return;
  const {category, page, sheet: panel, app, domain, task, analysis, nav, opportunity, employeeNotice, employeeItem} = button.dataset;
  const workspace = workspaces[active];
  if (category) {
    if (sheet.open) sheet.close();
    active = category;
    employeeTab = 0;
    render();
    $('workspace').scrollTop = 0;
    const selected = $('categories').querySelector('[aria-pressed="true"]');
    selected.focus({preventScroll: true});
    selected.scrollIntoView({block: 'nearest', inline: 'nearest'});
  } else if (page !== undefined) {
    appPages.scrollTo({left: Number(page) * appPages.clientWidth, behavior: 'instant'});
  } else if (panel) {
    panels[panel]();
  } else if (button.dataset.employeeTab !== undefined) {
    employeeTab = Number(button.dataset.employeeTab);
    renderEmployeeInbox(workspace.inbox);
    $('employee-inbox').querySelector('[aria-pressed="true"]').focus();
  } else if (employeeItem !== undefined) {
    const [title, description, date] = workspace.inbox[employeeTab][1][employeeItem];
    openSheet(title, rows([row('事项说明', description), row('时间', date)]));
  } else if (employeeNotice !== undefined) {
    const [title, count] = workspace.notices[employeeNotice];
    openSheet(title, demo ? (count ? rows([row('IT 办公设备盘点通知', '11-12'), row('办公用品申领安排', '11-10')]) : '<p>暂无通知。</p>') : rows([row('通知数量', count)]));
  } else if (button.dataset.financeMetric !== undefined) {
    const [label, value, notes] = workspace.finance.metrics[button.dataset.financeMetric];
    openSheet(label, rows([row('当前数值', value), ...notes.map(([note]) => row(note, ''))]));
  } else if (opportunity !== undefined) {
    const [name, deadline] = workspace.opportunities[opportunity];
    openSheet(name, rows([...(demo ? [row('状态', '进行中')] : []), row('采购方', organization), row('截止时间', deadline)]));
  } else if (app) {
    openSheet(app, rows([row('业务分类', domain), row('当前入口', '应用预览'), row('数据环境', '演示数据')]));
  } else if (task !== undefined) {
    const [name, count] = workspace.tasks[task];
    const content = demo && count ? rows([row('示例记录 01', name), row('示例记录 02', name)]) : '<p>暂无记录。</p>';
    openSheet(name, demo ? `<p>演示待办总数 ${count} 项</p>${content}` : rows([row('待办总数', count)]));
  } else if (analysis !== undefined) {
    const [name, metrics] = workspace.analytics[analysis];
    openSheet(name, rows(metrics.map(([label, value, share]) => row(label, share ? `${value} · ${share}` : value))));
  } else if (nav === '工作台') {
    $('workspace').scrollTop = 0;
  } else if (nav) {
    navPanels[nav]();
  }
});

appPages.addEventListener('scroll', () => {
  if (!appPages.clientWidth) return;
  const page = Math.round(appPages.scrollLeft / appPages.clientWidth);
  $('app-page-controls').querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-current', Number(button.dataset.page) === page));
}, {passive: true});

render();
