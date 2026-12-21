#!/usr/bin/env python3
"""我的自动化列表：停用行收窄、启用开关、筛选计数、排序、批量选择与批量操作。"""
import io, sys

SRC = "ai-workflow-page.src.html"
MARK = "/*LIST-INTERACTIONS-APPLIED*/"

NEW_CSS = """/*LIST-INTERACTIONS-APPLIED*/
.aw-row-check{width:16px;height:16px;margin:0;cursor:pointer;accent-color:var(--yw-brand)}
.aw-row[data-selected=true]{box-shadow:inset 3px 0 0 var(--yw-brand)}
.aw-row[data-paused=true] .aw-row-name{color:var(--yw-text-secondary)}
.aw-row[data-paused=true] .aw-row-desc,.aw-row[data-paused=true] .aw-row-meta,.aw-row[data-paused=true] .aw-row-cell{opacity:.72}
.aw-switch{position:relative;flex:none;width:32px;height:18px;padding:0;border:0;border-radius:9px;background:var(--yw-border-strong);cursor:pointer;transition:background .12s ease}
.aw-switch::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#ffffff;box-shadow:0 1px 2px rgba(15,23,42,.25);transition:transform .12s ease}
.aw-switch[aria-checked=true]{background:var(--yw-brand)}
.aw-switch[aria-checked=true]::after{transform:translateX(14px)}
.aw-switch:focus-visible{outline:2px solid var(--yw-border-focus);outline-offset:2px}
.aw-filter-count{margin-left:4px;color:var(--yw-text-disabled);font-weight:400}
.aw-filters button[aria-pressed=true] .aw-filter-count{color:var(--yw-text-secondary)}
.aw-sort{height:32px;padding:0 8px;border:1px solid var(--yw-border-default);border-radius:8px;background:#ffffff;color:var(--yw-text-secondary);font:inherit;font-size:var(--wui-text-sm,13px)}
.aw-bulk{display:flex;align-items:center;gap:12px;margin-bottom:10px;padding:8px 12px;border:1px solid var(--yw-border-subtle);border-radius:10px;background:var(--yw-bg-hover);font-size:var(--wui-text-sm,13px);color:var(--yw-text-secondary)}
.aw-bulk b{color:var(--yw-text-primary)}
.aw-bulk-actions{display:flex;gap:8px;margin-left:auto}
.aw-bulk[data-tone=danger]{border-color:#fca5a5;background:#fef2f2;color:#b91c1c}
"""

OLD_STATE = """    welcomeFilter: 'all',
    welcomeKeyword: '',
"""
NEW_STATE = """    welcomeFilter: 'all',
    welcomeKeyword: '',
    welcomeSort: 'default',
    welcomeSel: {},
    welcomeBulkConfirm: false,
"""

OLD_FILTERS = """  var WELCOME_FILTERS = ['all', '已发布', '草稿', '异常'];

  function statusTone(status) {
"""
NEW_FILTERS = """  /*LIST-INTERACTIONS-APPLIED*/
  var WELCOME_FILTERS = ['all', '已发布', '运行中', '草稿', '异常', '已停用'];
  var WELCOME_SORTS = [
    { value: 'default', label: '默认排序' },
    { value: 'recent', label: '按最近运行' },
    { value: 'runs', label: '按累计运行' },
    { value: 'rate', label: '按成功率' },
    { value: 'name', label: '按名称' }
  ];

  function flowFilterMatch(f, filter) {
    if (filter === 'all') return true;
    if (filter === '已停用') return !!f.paused;
    if (f.paused) return false;
    return f.status === filter;
  }

  function flowCount(filter) {
    return Object.keys(FLOWS).map(function (key) { return FLOWS[key]; })
      .filter(function (f) { return flowFilterMatch(f, filter); }).length;
  }

  function lastRunRank(f) {
    if (f.status === '运行中') return Number.MAX_SAFE_INTEGER;
    var m = /(\\d+)\\/(\\d+)\\s+(\\d+):(\\d+)/.exec(f.lastRun || '');
    if (!m) return -1;
    return ((Number(m[1]) * 100 + Number(m[2])) * 100 + Number(m[3])) * 100 + Number(m[4]);
  }

  function rateRank(f) {
    var m = /(\\d+(?:\\.\\d+)?)/.exec(f.okRate || '');
    return m ? Number(m[1]) : -1;
  }

  function sortFlows(list) {
    var sort = state.welcomeSort || 'default';
    if (sort === 'default') return list;
    var sorted = list.slice();
    sorted.sort(function (a, b) {
      if (sort === 'recent') return lastRunRank(b) - lastRunRank(a);
      if (sort === 'runs') return (b.runCount || 0) - (a.runCount || 0);
      if (sort === 'rate') return rateRank(b) - rateRank(a);
      if (sort === 'name') return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
      return 0;
    });
    return sorted;
  }

  function statusTone(status) {
"""

OLD_FLOWLIST = """  function flowList() {
    var keyword = (state.welcomeKeyword || '').trim();
    return Object.keys(FLOWS).map(function (key) { return FLOWS[key]; }).filter(function (f) {
      var passFilter = state.welcomeFilter === 'all' || f.status === state.welcomeFilter;
      var passKeyword = !keyword || (f.name + (f.desc || '')).indexOf(keyword) >= 0;
      return passFilter && passKeyword;
    });
  }
"""
NEW_FLOWLIST = """  function flowList() {
    var keyword = (state.welcomeKeyword || '').trim();
    var list = Object.keys(FLOWS).map(function (key) { return FLOWS[key]; }).filter(function (f) {
      var passFilter = flowFilterMatch(f, state.welcomeFilter);
      var passKeyword = !keyword || (f.name + (f.desc || '')).indexOf(keyword) >= 0;
      return passFilter && passKeyword;
    });
    return sortFlows(list);
  }

  function selectedKeys() {
    var sel = state.welcomeSel || {};
    return Object.keys(sel).filter(function (key) { return sel[key] && FLOWS[key]; });
  }

  function bulkBtn(act, label, cls) {
    return '<button type="button" class="bip-button aw-mini' + (cls || '') + '" data-act="' + act + '">' + label + '</button>';
  }

  function bulkBarHtml() {
    var keys = selectedKeys();
    if (!keys.length) return '';
    var n = keys.length;
    if (state.welcomeBulkConfirm) {
      return '<div class="aw-bulk" data-tone="danger"><span>删除后不可恢复，确认删除选中的 <b>' + n + '</b> 条自动化？</span>' +
        '<div class="aw-bulk-actions">' + bulkBtn('welcome-bulk-delete-confirm', '确认删除 ' + n + ' 条', ' aw-danger') +
        bulkBtn('welcome-bulk-cancel', '取消') + '</div></div>';
    }
    var canPause = keys.filter(function (key) { return FLOWS[key].status !== '草稿' && !FLOWS[key].paused; }).length;
    var canResume = keys.filter(function (key) { return !!FLOWS[key].paused; }).length;
    var allSelected = flowList().every(function (f) { return keys.indexOf(f.key) >= 0; });
    return '<div class="aw-bulk"><span>已选 <b>' + n + '</b> 项</span><div class="aw-bulk-actions">' +
      (allSelected ? '' : bulkBtn('welcome-select-all', '全选当前列表')) +
      (canResume ? bulkBtn('welcome-bulk-resume', '恢复触发') : '') +
      (canPause ? bulkBtn('welcome-bulk-pause', '停用') : '') +
      bulkBtn('welcome-bulk-delete', '删除', ' aw-danger') +
      bulkBtn('welcome-bulk-clear', '取消选择') + '</div></div>';
  }

  function bulkToggle(mode) {
    var changed = 0, skipped = 0;
    selectedKeys().forEach(function (key) {
      var f = FLOWS[key];
      if (mode === 'pause') {
        if (f.status === '草稿') { skipped++; return; }
        if (f.paused) return;
        f.paused = true; changed++;
      } else {
        if (!f.paused) return;
        f.paused = false; changed++;
      }
    });
    state.welcomeBulkConfirm = false;
    refreshWelcome();
    var msg = mode === 'pause' ? '已停用 ' + changed + ' 条自动化' : '已恢复触发 ' + changed + ' 条自动化';
    if (skipped) msg += '，' + skipped + ' 条草稿未发布，已跳过';
    toast(msg);
  }

  function bulkDelete() {
    var keys = selectedKeys();
    keys.forEach(function (key) { delete FLOWS[key]; delete state.chats[key]; });
    state.welcomeSel = {};
    state.welcomeBulkConfirm = false;
    ywState().menuKey = null;
    ywState().confirmDelete = null;
    refreshWelcome();
    toast('已删除 ' + keys.length + ' 条自动化');
  }
"""

OLD_ACTIONS = """      var actions = '';
      if (f.status === '异常') {
"""
NEW_ACTIONS = """      var actions = '';
      if (f.paused) {
        actions = rowActionBtn('welcome-toggle', f.key, '恢复触发', { primary: true });
      } else if (f.status === '异常') {
"""

OLD_ROW_OPEN = """      return '<div class="aw-row" data-act="welcome-open" data-key="' + key + '" data-open="ai">' +
        '<div class="aw-row-ico" data-tone="' + esc(f.iconTone || 'info') + '">' + esc(f.icon || f.name.slice(0, 1)) + '</div>' +
"""
NEW_ROW_OPEN = """      var selected = !!(state.welcomeSel || {})[f.key];
      var switchHtml = f.status === '草稿' ? '' :
        '<button type="button" class="aw-switch" role="switch" aria-checked="' + (!f.paused) + '" data-act="welcome-toggle" data-key="' + key + '"' +
        ' aria-label="' + (f.paused ? '恢复触发 ' : '停用 ') + esc(f.name) + '" title="' + (f.paused ? '恢复触发' : '停用') + '"></button>';
      return '<div class="aw-row" data-act="welcome-open" data-key="' + key + '" data-open="ai"' +
        (f.paused ? ' data-paused="true"' : '') + (selected ? ' data-selected="true"' : '') + '>' +
        '<input type="checkbox" class="aw-row-check" data-act="welcome-select" data-key="' + key + '" aria-label="选择 ' + esc(f.name) + '"' + (selected ? ' checked' : '') + '>' +
        '<div class="aw-row-ico" data-tone="' + esc(f.paused ? 'muted' : (f.iconTone || 'info')) + '">' + esc(f.icon || f.name.slice(0, 1)) + '</div>' +
"""

OLD_STATUS_CELL = """        '<div class="aw-row-status"><span class="yd-tag" data-tone="' + statusTone(rowStatusText(f)) + '">' + esc(rowStatusText(f)) + '</span></div>' +
"""
NEW_STATUS_CELL = """        '<div class="aw-row-status"><span class="yd-tag" data-tone="' + statusTone(rowStatusText(f)) + '">' + esc(rowStatusText(f)) + '</span>' + switchHtml + '</div>' +
"""

OLD_HEAD = """            '<div class="aw-filters" role="group" aria-label="状态筛选">' + WELCOME_FILTERS.map(function (filter) {
              return '<button type="button" data-act="welcome-filter" data-filter="' + esc(filter) + '" aria-pressed="' + (state.welcomeFilter === filter) + '">' + esc(filter === 'all' ? '全部' : filter) + '</button>';
            }).join('') + '</div>' +
            '<input class="aw-search" data-region="welcome-search" placeholder="搜索自动化" aria-label="搜索自动化" value="' + esc(state.welcomeKeyword) + '">' +
          '</div>' +
        '</div>' +
        '<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +
"""
NEW_HEAD = """            '<div class="aw-filters" role="group" aria-label="状态筛选">' + WELCOME_FILTERS.map(function (filter) {
              return '<button type="button" data-act="welcome-filter" data-filter="' + esc(filter) + '" aria-pressed="' + (state.welcomeFilter === filter) + '">' + esc(filter === 'all' ? '全部' : filter) + '<span class="aw-filter-count">' + flowCount(filter) + '</span></button>';
            }).join('') + '</div>' +
            '<select class="aw-sort" data-region="welcome-sort" aria-label="排序">' + WELCOME_SORTS.map(function (opt) {
              return '<option value="' + opt.value + '"' + (state.welcomeSort === opt.value ? ' selected' : '') + '>' + esc(opt.label) + '</option>';
            }).join('') + '</select>' +
            '<input class="aw-search" data-region="welcome-search" placeholder="搜索自动化" aria-label="搜索自动化" value="' + esc(state.welcomeKeyword) + '">' +
          '</div>' +
        '</div>' +
        '<div data-region="welcome-bulk-host">' + bulkBarHtml() + '</div>' +
        '<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +
"""

OLD_UPDATE = """  function updateWelcomeList() {
    var rows = root.querySelector('[data-region=welcome-rows]');
    if (rows) rows.innerHTML = welcomeRowsHtml();
    renderRowMenu();
    $$('.aw-filters button', root).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === state.welcomeFilter));
    });
  }
"""
NEW_UPDATE = """  function updateWelcomeList() {
    var rows = root.querySelector('[data-region=welcome-rows]');
    if (rows) rows.innerHTML = welcomeRowsHtml();
    renderRowMenu();
    $$('.aw-filters button', root).forEach(function (button) {
      var filter = button.dataset.filter;
      button.setAttribute('aria-pressed', String(state.welcomeFilter === filter));
      var countEl = button.querySelector('.aw-filter-count');
      if (countEl) countEl.textContent = String(flowCount(filter));
    });
    var bulkHost = root.querySelector('[data-region=welcome-bulk-host]');
    if (bulkHost) bulkHost.innerHTML = bulkBarHtml();
    var headCount = root.querySelector('.aw-list-head .aw-count');
    if (headCount) headCount.textContent = String(Object.keys(FLOWS).length);
  }
"""

OLD_DELETE = """    delete FLOWS[key];
    delete state.chats[key];
    ywState().menuKey = null;
"""
NEW_DELETE = """    delete FLOWS[key];
    delete state.chats[key];
    if (state.welcomeSel) delete state.welcomeSel[key];
    ywState().menuKey = null;
"""

OLD_FILTER_HANDLER = """    if (act === 'welcome-filter') { state.welcomeFilter = target.dataset.filter; updateWelcomeList(); return; }
"""
NEW_FILTER_HANDLER = """    if (act === 'welcome-filter') {
      state.welcomeFilter = target.dataset.filter;
      state.welcomeSel = {};
      state.welcomeBulkConfirm = false;
      updateWelcomeList();
      return;
    }
"""

OLD_AFTER_DELETE = """    if (act === 'welcome-delete-confirm') { deleteFlow(target.dataset.key); return; }
"""
NEW_AFTER_DELETE = """    if (act === 'welcome-delete-confirm') { deleteFlow(target.dataset.key); return; }
    if (act === 'welcome-select') {
      var selKey = target.dataset.key;
      state.welcomeSel = state.welcomeSel || {};
      state.welcomeSel[selKey] = !state.welcomeSel[selKey];
      state.welcomeBulkConfirm = false;
      updateWelcomeList();
      return;
    }
    if (act === 'welcome-select-all') {
      state.welcomeSel = state.welcomeSel || {};
      flowList().forEach(function (f) { state.welcomeSel[f.key] = true; });
      state.welcomeBulkConfirm = false;
      updateWelcomeList();
      return;
    }
    if (act === 'welcome-bulk-pause') { bulkToggle('pause'); return; }
    if (act === 'welcome-bulk-resume') { bulkToggle('resume'); return; }
    if (act === 'welcome-bulk-delete') { state.welcomeBulkConfirm = true; updateWelcomeList(); return; }
    if (act === 'welcome-bulk-cancel') { state.welcomeBulkConfirm = false; updateWelcomeList(); return; }
    if (act === 'welcome-bulk-delete-confirm') { bulkDelete(); return; }
    if (act === 'welcome-bulk-clear') { state.welcomeSel = {}; state.welcomeBulkConfirm = false; updateWelcomeList(); return; }
"""

OLD_SEARCH_INPUT = """    if (target.dataset.region === 'welcome-search') {
      state.welcomeKeyword = target.value;
      updateWelcomeList();
      return;
    }
"""
NEW_SEARCH_INPUT = """    if (target.dataset.region === 'welcome-search') {
      state.welcomeKeyword = target.value;
      state.welcomeSel = {};
      state.welcomeBulkConfirm = false;
      updateWelcomeList();
      return;
    }
"""

OLD_CHANGE = """    if (!target || !target.dataset) return;
    if (target.dataset.act === 'version') {
"""
NEW_CHANGE = """    if (!target || !target.dataset) return;
    if (target.dataset.region === 'welcome-sort') {
      state.welcomeSort = target.value;
      state.welcomeSel = {};
      state.welcomeBulkConfirm = false;
      updateWelcomeList();
      return;
    }
    if (target.dataset.act === 'version') {
"""

OLD_ROW_GRID = ".aw-row{display:grid;grid-template-columns:40px minmax(180px,1fr) 140px 84px 110px auto;"
NEW_ROW_GRID = ".aw-row{display:grid;grid-template-columns:28px 40px minmax(180px,1fr) 140px 124px 110px auto;"

OLD_STATUS_CSS = ".aw-row-status{display:flex}"
NEW_STATUS_CSS = ".aw-row-status{display:flex;align-items:center;gap:8px}"

OLD_NARROW_GRID = "grid-template-columns:40px minmax(0,1fr) auto"
NEW_NARROW_GRID = "grid-template-columns:28px 40px minmax(0,1fr) auto"

OLD_NARROW_ACTIONS = ".aw-row-actions{grid-column:2 / 4;justify-content:flex-start}"
NEW_NARROW_ACTIONS = ".aw-row-actions{grid-column:2 / 5;justify-content:flex-start}"

text = io.open(SRC, encoding="utf-8").read()
if MARK in text:
    sys.exit("already applied")

# CSS：整块插入到 .aw-list-foot 之后
lines = text.split("\n")
idx = next((i for i, l in enumerate(lines) if l.startswith(".aw-list-foot{")), None)
if idx is None:
    sys.exit("list-foot css anchor not found")
lines[idx + 1:idx + 1] = NEW_CSS.rstrip("\n").split("\n")
text = "\n".join(lines)

pairs = [
    (OLD_STATE, NEW_STATE, "state init"),
    (OLD_FILTERS, NEW_FILTERS, "filters"),
    (OLD_FLOWLIST, NEW_FLOWLIST, "flowList"),
    (OLD_ACTIONS, NEW_ACTIONS, "row actions"),
    (OLD_ROW_OPEN, NEW_ROW_OPEN, "row open"),
    (OLD_STATUS_CELL, NEW_STATUS_CELL, "status cell"),
    (OLD_HEAD, NEW_HEAD, "list head"),
    (OLD_UPDATE, NEW_UPDATE, "updateWelcomeList"),
    (OLD_DELETE, NEW_DELETE, "deleteFlow"),
    (OLD_FILTER_HANDLER, NEW_FILTER_HANDLER, "filter handler"),
    (OLD_AFTER_DELETE, NEW_AFTER_DELETE, "bulk handlers"),
    (OLD_SEARCH_INPUT, NEW_SEARCH_INPUT, "search input"),
    (OLD_CHANGE, NEW_CHANGE, "sort change"),
    (OLD_ROW_GRID, NEW_ROW_GRID, "row grid"),
    (OLD_STATUS_CSS, NEW_STATUS_CSS, "status css"),
]
for old, new, label in pairs:
    if old not in text:
        sys.exit("anchor not found: " + label)
    text = text.replace(old, new, 1)

if text.count(OLD_NARROW_GRID) != 2:
    sys.exit("narrow grid occurrences: %d" % text.count(OLD_NARROW_GRID))
text = text.replace(OLD_NARROW_GRID, NEW_NARROW_GRID)
if text.count(OLD_NARROW_ACTIONS) != 2:
    sys.exit("narrow actions occurrences: %d" % text.count(OLD_NARROW_ACTIONS))
text = text.replace(OLD_NARROW_ACTIONS, NEW_NARROW_ACTIONS)

io.open(SRC, "w", encoding="utf-8").write(text)
print("LIST_INTERACTIONS_APPLIED")
