#!/usr/bin/env python3
"""行内操作随状态变化 + 丰富已有任务的信息与操作。

- 异常行主操作「查看失败步骤」，运行中行主操作「停止」，草稿行「继续完善」
- 每行补负责人 / 线上版本 / 累计运行 / 成功率，以及下次运行
- 每行加「更多」菜单：自动化契约与边界、复制为草稿、停用/恢复触发、删除（二次确认）

菜单渲染在 .aw-rows 之外的宿主里，避免被列表容器的 overflow 裁掉。

不可重复执行：已打过补丁时直接退出。必须在 patch-welcome-todo.py 之后执行。
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*ROW-ACTIONS-APPLIED*/'

NEW_ROWS = """  var NEXT_RUN = { 'flow-4': '01/01 10:00', 'flow-6': '12/21 09:00' };

  function rowStatusText(f) { return f.paused ? '已停用' : f.status; }

  function rowActionBtn(act, key, label, opts) {
    opts = opts || {};
    return '<button type="button" class="bip-button aw-mini' + (opts.primary ? ' bip-primary' : '') + (opts.danger ? ' aw-danger' : '') + '"' +
      ' data-act="' + act + '" data-key="' + esc(key) + '"' + (opts.open ? ' data-open="' + opts.open + '"' : '') + '>' + esc(label) + '</button>';
  }

  function rowMoreHtml(f) {
    var s = ywState();
    if (s.menuKey !== f.key) return '';
    if (s.confirmDelete === f.key) {
      return '<div class="aw-menu aw-row-menu">' +
        '<div class="aw-row-menu-confirm">删除后不可恢复，确认删除「' + esc(f.name) + '」？</div>' +
        '<div class="aw-row-menu-confirm-actions">' +
          rowActionBtn('welcome-delete-confirm', f.key, '确认删除', { danger: true }) +
          rowActionBtn('welcome-delete-cancel', f.key, '取消') +
        '</div>' +
        '</div>';
    }
    return '<div class="aw-menu aw-row-menu">' +
      '<button type="button" class="aw-menu-item" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="ai"><strong>自动化契约与边界</strong><span>运行身份、数据范围、写操作与边界取值</span></button>' +
      '<button type="button" class="aw-menu-item" data-act="welcome-duplicate" data-key="' + esc(f.key) + '"><strong>复制为草稿</strong><span>在原流程基础上改，不影响线上版本</span></button>' +
      '<button type="button" class="aw-menu-item" data-act="welcome-toggle" data-key="' + esc(f.key) + '"><strong>' + (f.paused ? '恢复触发' : '停用') + '</strong><span>' + (f.paused ? '重新开始监听触发条件' : '停止监听触发条件，保留历史运行') + '</span></button>' +
      '<button type="button" class="aw-menu-item aw-menu-danger" data-act="welcome-delete" data-key="' + esc(f.key) + '"><strong>删除</strong><span>从我的自动化中移除</span></button>' +
      '</div>';
  }

  function renderRowMenu() {
    var host = root.querySelector('[data-region=welcome-row-menu]');
    if (!host) return;
    var s = ywState();
    var f = s.menuKey ? FLOWS[s.menuKey] : null;
    if (!f) { host.innerHTML = ''; return; }
    host.innerHTML = rowMoreHtml(f);
    var button = root.querySelector('.aw-more-btn[data-key="' + s.menuKey + '"]');
    var menu = host.querySelector('.aw-row-menu');
    if (button && menu) {
      var rect = button.getBoundingClientRect();
      var hostRect = host.getBoundingClientRect();
      menu.style.top = (rect.bottom - hostRect.top + 4) + 'px';
      menu.style.right = (hostRect.right - rect.right) + 'px';
    }
  }

  function welcomeRowsHtml() {
    var list = flowList();
    if (!list.length) return '<div class="aw-empty">没有匹配的自动化</div>';
    var s = ywState();
    return list.map(function (f) {
      var running = f.status === '运行中';
      var key = esc(f.key);
      var meta = ['负责人 ' + (f.owner || '—'), f.online ? '线上 ' + f.online : '未发布', '累计 ' + (f.runCount || 0) + ' 次', '成功率 ' + (f.okRate || '—')];
      var nextRun = f.paused ? '已暂停触发' : (NEXT_RUN[f.key] || '事件触发');
      var actions = '';
      if (f.status === '异常') {
        actions = rowActionBtn('welcome-failstep', f.key, '查看失败步骤', { primary: true }) +
          rowActionBtn('welcome-open', f.key, '流程预览', { open: 'canvas' });
      } else if (running) {
        actions = rowActionBtn('welcome-stop', f.key, '停止', { danger: true }) +
          rowActionBtn('welcome-open', f.key, '运行日志', { open: 'logs' });
      } else if (f.status === '草稿') {
        actions = rowActionBtn('welcome-open', f.key, '继续完善', { primary: true, open: 'ai' }) +
          rowActionBtn('welcome-open', f.key, '流程预览', { open: 'canvas' });
      } else {
        actions = rowActionBtn('welcome-open', f.key, 'AI 设计', { primary: true, open: 'ai' }) +
          rowActionBtn('welcome-open', f.key, '流程预览', { open: 'canvas' }) +
          rowActionBtn('welcome-open', f.key, '运行日志', { open: 'logs' });
      }
      actions += '<button type="button" class="bip-button aw-mini aw-more-btn" data-act="welcome-more" data-key="' + key + '" aria-label="更多操作" aria-expanded="' + (s.menuKey === f.key) + '">···</button>';
      return '<div class="aw-row" data-act="welcome-open" data-key="' + key + '" data-open="ai">' +
        '<div class="aw-row-ico" data-tone="' + esc(f.iconTone || 'info') + '">' + esc(f.icon || f.name.slice(0, 1)) + '</div>' +
        '<div class="aw-row-main"><div class="aw-row-name">' + esc(f.name) + '</div>' +
          '<div class="aw-row-desc">' + esc(f.desc || '') + '</div>' +
          '<div class="aw-row-meta">' + esc(meta.join(' · ')) + '</div></div>' +
        '<div class="aw-row-cell"><span>触发</span>' + esc(f.trigger) + '<em>' + esc(nextRun) + '</em></div>' +
        '<div class="aw-row-status"><span class="yd-tag" data-tone="' + statusTone(rowStatusText(f)) + '">' + esc(rowStatusText(f)) + '</span></div>' +
        '<div class="aw-row-cell"><span>最近运行</span>' + esc(running ? '正在运行' : (f.lastRun || '—')) + '</div>' +
        '<div class="aw-row-actions">' + actions + '</div>' +
        '</div>';
    }).join('');
  }
"""

NEW_HELPERS = """  function refreshWelcome() {
    updateWelcomeList();
    renderWelcomeTodo();
    var count = root.querySelector('.aw-list-head .aw-count');
    if (count) count.textContent = String(Object.keys(FLOWS).length);
  }

  function openFailedStep(key) {
    var f = FLOWS[key];
    if (!f) return;
    var failedRun = (f.runs || []).filter(function (run) { return run.status === '失败'; })[0];
    if (!failedRun) { toast('这条自动化最近没有失败运行'); return; }
    var badLog = failedRun.logs.filter(function (log) { return log.status === '失败'; })[0];
    state.flowKey = key;
    state.view = 'workspace';
    state.canvasReset = true;
    state.flowMenuOpen = false;
    state.publishOpen = false;
    state.viewVersion = null;
    state.mode = 'executions';
    state.sideTab = 'test';
    state.drawerOpen = true;
    state.runNo = failedRun.no;
    var node = badLog ? f.nodes.filter(function (n) { return n.name === badLog.name; })[0] : null;
    state.selectedNode = node ? node.id : f.nodes[0].id;
    ywState().menuKey = null;
    ywState().confirmDelete = null;
    renderAll();
    if (node) revealNode(node.id);
    toast('已定位到失败步骤：' + (badLog ? badLog.name : failedRun.no));
  }

  function stopRun(key) {
    var f = FLOWS[key];
    if (!f || f.status !== '运行中') return;
    var run = (f.runs || []).filter(function (r) { return r.status === '运行中'; })[0];
    if (run) { run.status = '已停止'; run.duration = '已停止'; }
    f.status = '已发布';
    f.lastRun = '12/20 10:02 已停止';
    ywState().menuKey = null;
    refreshWelcome();
    toast('已停止 ' + (run ? run.no : '本次运行') + '，自动化保持已发布');
  }

  function duplicateFlow(key) {
    var f = FLOWS[key];
    if (!f) return;
    var newKey = 'flow-copy-' + Date.now().toString(36);
    var copy;
    try { copy = JSON.parse(JSON.stringify(f)); } catch (err) { toast('这条自动化包含无法复制的内容'); return; }
    copy.key = newKey;
    copy.name = f.name + '（副本）';
    copy.status = '草稿';
    copy.online = null;
    copy.draft = true;
    copy.runCount = 0;
    copy.okRate = '—';
    copy.lastRun = '—';
    copy.runs = [];
    copy.contractConfirmed = false;
    copy.paused = false;
    FLOWS[newKey] = copy;
    state.chats[newKey] = [];
    ywState().menuKey = null;
    refreshWelcome();
    toast('已复制为草稿「' + copy.name + '」');
  }

  function toggleFlow(key) {
    var f = FLOWS[key];
    if (!f) return;
    if (f.status === '草稿') { toast('草稿还没有发布，无需停用'); return; }
    f.paused = !f.paused;
    ywState().menuKey = null;
    refreshWelcome();
    toast(f.paused ? '已停用「' + f.name + '」，不再监听触发条件' : '已恢复触发「' + f.name + '」');
  }

  function deleteFlow(key) {
    var f = FLOWS[key];
    if (!f) return;
    var name = f.name;
    delete FLOWS[key];
    delete state.chats[key];
    ywState().menuKey = null;
    ywState().confirmDelete = null;
    refreshWelcome();
    toast('已删除「' + name + '」');
  }

  function openFlow(key, open) {"""

NEW_HANDLERS = """    if (act === 'welcome-open') {
      ywState().menuKey = null;
      ywState().confirmDelete = null;
      openFlow(target.dataset.key, target.dataset.open);
      return;
    }
    if (act === 'welcome-more') {
      var moreState = ywState();
      var moreKey = target.dataset.key;
      moreState.menuKey = moreState.menuKey === moreKey ? null : moreKey;
      moreState.confirmDelete = null;
      updateWelcomeList();
      renderRowMenu();
      return;
    }
    if (act === 'welcome-stop') { stopRun(target.dataset.key); return; }
    if (act === 'welcome-failstep') { openFailedStep(target.dataset.key); return; }
    if (act === 'welcome-duplicate') { duplicateFlow(target.dataset.key); return; }
    if (act === 'welcome-toggle') { toggleFlow(target.dataset.key); return; }
    if (act === 'welcome-delete') { ywState().confirmDelete = target.dataset.key; updateWelcomeList(); renderRowMenu(); return; }
    if (act === 'welcome-delete-cancel') { ywState().confirmDelete = null; updateWelcomeList(); renderRowMenu(); return; }
    if (act === 'welcome-delete-confirm') { deleteFlow(target.dataset.key); return; }"""

CSS = MARK + """
.aw-row-meta{margin-top:3px;font-size:var(--wui-text-xs,12px);color:var(--yw-text-disabled);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-row-cell em{display:block;margin-top:2px;font-style:normal;font-size:var(--wui-text-xs,12px);color:var(--yw-text-disabled)}
.aw-row-actions{align-items:center}
.aw-list .bip-button.aw-mini.aw-more-btn{width:32px;padding:0;justify-content:center;letter-spacing:1px}
.aw-list .bip-button.aw-mini.aw-danger{border-color:#fca5a5;background:#ffffff;color:#dc2626}
.aw-list .bip-button.aw-mini.aw-danger:hover{background:#fef2f2}
.aw-row-menu-host{position:relative}
.aw-row-menu{position:absolute;top:0;right:0;left:auto;min-width:280px;z-index:30}
.aw-menu-item.aw-menu-danger strong{color:#dc2626}
.aw-row-menu-confirm{padding:8px 10px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.aw-row-menu-confirm-actions{display:flex;gap:8px;padding:0 10px 8px}
"""

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('行内操作补丁已应用，跳过')
if 'welcome-todo' not in text:
    sys.exit('请先执行 patch-welcome-todo.py')

# 1) 整段替换 welcomeRowsHtml
pattern = re.compile(r"  function welcomeRowsHtml\(\) \{.*?\n  \}\n", re.S)
if not pattern.search(text):
    sys.exit('未找到 welcomeRowsHtml')
text = pattern.sub(lambda m: NEW_ROWS, text, count=1)

# 2) 状态色调补「已停用」
old_tone = "    return status === '已发布' ? 'success' : status === '草稿' ? 'warning' : status === '异常' ? 'danger' : 'info';"
new_tone = "    return status === '已发布' ? 'success' : status === '草稿' ? 'warning' : status === '异常' ? 'danger' : status === '已停用' ? 'muted' : 'info';"
if old_tone not in text:
    sys.exit('未找到 statusTone')
text = text.replace(old_tone, new_tone, 1)

# 3) 行操作与菜单相关函数，插到 openFlow 之前
old_open = "  function openFlow(key, open) {"
if old_open not in text:
    sys.exit('未找到 openFlow')
text = text.replace(old_open, NEW_HELPERS, 1)

# 4) 列表重绘后同步菜单
old_update = "    if (rows) rows.innerHTML = welcomeRowsHtml();"
if old_update not in text:
    sys.exit('未找到 updateWelcomeList')
text = text.replace(old_update, old_update + "\n    renderRowMenu();", 1)

# 5) 菜单宿主放在 .aw-rows 之外，避免被 overflow 裁掉
old_rows_div = """'<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +"""
new_rows_div = """'<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +
        '<div class="aw-row-menu-host" data-region="welcome-row-menu"></div>' +"""
if old_rows_div not in text:
    sys.exit('未找到 .aw-rows 容器')
text = text.replace(old_rows_div, new_rows_div, 1)

# 6) 欢迎页重绘后同步菜单
old_tail = """    ywHydrate(box);
    box.scrollTop = keep;
    ywSyncSend();"""
if old_tail not in text:
    sys.exit('未找到 renderWelcome 尾部')
text = text.replace(old_tail, old_tail + "\n    renderRowMenu();", 1)

# 7) 点击菜单外部时收起菜单
old_head = """  function onClick(event) {
    var target = event.target.closest('[data-act]');
    if (!target || !root.contains(target)) {"""
new_head = """  function onClick(event) {
    var target = event.target.closest('[data-act]');
    if (state.yw && state.yw.menuKey && !event.target.closest('.aw-row-menu') && !event.target.closest('.aw-more-btn')) {
      state.yw.menuKey = null;
      state.yw.confirmDelete = null;
      var menuHost = root.querySelector('[data-region=welcome-row-menu]');
      if (menuHost) menuHost.innerHTML = '';
      var openButton = root.querySelector('.aw-more-btn[aria-expanded=true]');
      if (openButton) openButton.setAttribute('aria-expanded', 'false');
    }
    if (!target || !root.contains(target)) {"""
if old_head not in text:
    sys.exit('未找到 onClick 头部')
text = text.replace(old_head, new_head, 1)

# 8) 行内动作分支
old_open_branch = "    if (act === 'welcome-open') { openFlow(target.dataset.key, target.dataset.open); return; }"
if old_open_branch not in text:
    sys.exit('未找到 welcome-open 分支')
text = text.replace(old_open_branch, NEW_HANDLERS, 1)

text = text.replace('</style>', CSS + '</style>', 1)
PAGE.write_text(text, encoding='utf-8')
print('行内操作补丁已应用：状态相关主操作 + 更多菜单 + 行信息丰富')
