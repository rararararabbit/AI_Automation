#!/usr/bin/env python3
"""在 AI 工作流欢迎页顶部接入 tinper 页签组件（自动化任务 / 运行记录）。

只改 ai-workflow-page.src.html，重复执行会直接报错退出。
"""
import pathlib
import sys

SRC = pathlib.Path(__file__).with_name('ai-workflow-page.src.html')
text = SRC.read_text(encoding='utf-8')


def replace_once(old, new, label):
    global text
    count = text.count(old)
    if count != 1:
        sys.exit(f'「{label}」匹配 {count} 次，期望 1 次（可能已打过补丁）')
    text = text.replace(old, new)


if 'assets/js/components/tabs.js' in text:
    sys.exit('页签补丁已应用，无需重复执行')

# ---------------------------------------------------------------- 1. 引入页签组件
replace_once(
    '<script defer src="assets/js/core/theme.js"></script>',
    '<script src="assets/js/core/delegate.js"></script>'
    '<script src="assets/js/components/tabs.js"></script>'
    '<script defer src="assets/js/core/theme.js"></script>',
    '页面脚本入口',
)

# ---------------------------------------------------------------- 2. 样式
replace_once(
    'justify-content:safe center;align-items:center;padding:max(32px,12px) 24px 12px;'
    'background:#fbfbfc;container-type:inline-size;',
    'justify-content:flex-start;align-items:stretch;padding:0;'
    'background:#fbfbfc;container-type:inline-size;',
    '欢迎区布局',
)

replace_once(
    '.aw-welcome[hidden]{display:none}',
    '.aw-welcome[hidden]{display:none}\n'
    '.aw-tabs{display:flex;flex:1 1 auto;flex-direction:column;min-height:100%}\n'
    '.aw-tablist{position:sticky;top:0;z-index:6;display:flex;flex:0 0 auto;align-items:center;'
    'padding:0 24px;background:var(--yd-surface,#fff);'
    'border-bottom:1px solid var(--yw-border-subtle,#e8eaed)}\n'
    '.aw-tabpanel{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;'
    'padding:max(32px,12px) 24px 12px}\n'
    '.aw-tabpanel[hidden]{display:none}\n'
    '.aw-tabpanel[data-panel=tasks]{justify-content:safe center}\n'
    '.aw-tabpanel[data-panel=runs]{justify-content:flex-start}\n'
    '.aw-runs{width:100%;max-width:1120px;margin:8px auto 0}\n'
    '.aw-runs-table{border:1px solid var(--yw-border-subtle,#e8eaed);border-radius:12px;'
    'background:#fff;overflow:hidden}\n'
    '.aw-run-row{cursor:pointer}',
    '欢迎区样式锚点',
)

# ---------------------------------------------------------------- 3. 运行记录数据与渲染
replace_once(
    '  function renderWelcome() {',
    """  function allRuns() {
    var rows = [];
    Object.keys(FLOWS).forEach(function (key) {
      var f = FLOWS[key];
      (f.runs || []).forEach(function (run) { rows.push({ key: key, flow: f, run: run }); });
    });
    return rows.sort(function (a, b) {
      return String(b.run.startedAt || '').localeCompare(String(a.run.startedAt || ''));
    });
  }

  function welcomeTabButton(key, label) {
    return '<button type="button" id="aw-tab-' + key + '" role="tab" class="yd-tab" data-action="tab" data-keydown="tab-key" data-tab="' + key + '" aria-controls="aw-panel-' + key + '">' + esc(label) + '</button>';
  }

  function runRowsHtml(list) {
    return list.map(function (item) {
      var run = item.run;
      return '<tr class="aw-run-row" data-act="welcome-open" data-key="' + esc(item.key) + '" data-open="logs">' +
        '<td><strong>' + esc(run.no) + '</strong></td>' +
        '<td>' + esc(item.flow.name) + '</td>' +
        '<td>' + esc(run.source) + '</td>' +
        '<td>' + esc(run.startedAt) + '</td>' +
        '<td>' + esc(run.duration) + '</td>' +
        '<td><span class="yd-tag" data-tone="' + (run.status === '成功' ? 'success' : run.status === '失败' ? 'danger' : 'info') + '">' + esc(run.status) + '</span></td>' +
        '<td><button type="button" class="bip-button aw-mini" data-act="welcome-open" data-key="' + esc(item.key) + '" data-open="logs">查看日志</button></td>' +
        '</tr>';
    }).join('');
  }

  function runPanelHtml() {
    var list = allRuns();
    var body = list.length
      ? '<table class="yd-table"><thead><tr>' +
          '<th>运行编号</th><th>自动化</th><th>触发来源</th><th>开始时间</th><th>耗时</th><th>状态</th><th>操作</th>' +
        '</tr></thead><tbody>' + runRowsHtml(list) + '</tbody></table>'
      : '<div class="aw-empty">还没有运行记录。自动化发布后，每次触发都会在这里留下一条记录。</div>';
    return '<div class="aw-runs">' +
      '<div class="aw-list-head"><h2>运行记录<span class="aw-count">' + list.length + '</span></h2></div>' +
      '<div class="aw-runs-table">' + body + '</div>' +
      '<div class="aw-list-foot">点击任意一行，进入该次运行的节点日志</div>' +
      '</div>';
  }

  function renderWelcome() {""",
    'renderWelcome 定义',
)

# ---------------------------------------------------------------- 4. 欢迎页结构
replace_once(
    """    box.innerHTML =
      '<div class="yw-panel">' +""",
    """    var tab = state.welcomeTab === 'runs' ? 'runs' : 'tasks';
    box.innerHTML =
      '<div class="aw-tabs" data-ui="tabs" data-active="' + tab + '">' +
        '<div class="aw-tablist" role="tablist" aria-label="AI 工作流">' +
          welcomeTabButton('tasks', '自动化任务') + welcomeTabButton('runs', '运行记录') +
        '</div>' +
      '<section class="aw-tabpanel" id="aw-panel-tasks" role="tabpanel" aria-labelledby="aw-tab-tasks" data-panel="tasks">' +
      '<div class="yw-panel">' +""",
    '欢迎页起始结构',
)

replace_once(
    """        '<div class="aw-list-foot">列表只展示结果与状态；新增、修改、排查都通过右侧对话完成</div>' +
      '</div>';""",
    """        '<div class="aw-list-foot">列表只展示结果与状态；新增、修改、排查都通过右侧对话完成</div>' +
      '</div>' +
      '</section>' +
      '<section class="aw-tabpanel" id="aw-panel-runs" role="tabpanel" aria-labelledby="aw-tab-runs" data-panel="runs" hidden>' +
        runPanelHtml() +
      '</section>' +
      '</div>';""",
    '欢迎页结束结构',
)

replace_once(
    """    ywHydrate(box);
    box.scrollTop = keep;
    ywSyncSend();
  }""",
    """    ywHydrate(box);
    box.scrollTop = keep;
    ywSyncSend();
    if (window.DeliveryUI) window.DeliveryUI.mount(box);
  }""",
    '欢迎页挂载',
)

# ---------------------------------------------------------------- 5. 记住当前页签
replace_once(
    "  root.addEventListener('keydown', onKeydown);",
    """  root.addEventListener('keydown', onKeydown);
  root.addEventListener('ui:tab', function (event) {
    if (event.detail && event.detail.key) state.welcomeTab = event.detail.key;
  });""",
    '页签状态监听',
)

SRC.write_text(text, encoding='utf-8')
print('已写入 ' + str(SRC))
