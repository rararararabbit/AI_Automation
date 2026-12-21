#!/usr/bin/env python3
"""待我处理：列表上方一排卡片，由流程数据推导，不是写死的清单。

- 异常流程 → 异常待修复，给出失败运行与失败节点，主操作「查看失败步骤」
- 草稿且契约未确认 → 待确认契约
- 草稿且有未处理问题 → 草稿待补全
- 草稿且都干净 → 待发布

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*WELCOME-TODO-APPLIED*/'

OLD_LIST = """      '<div class="aw-list">' +"""
NEW_LIST = """      '<div class="aw-todo" data-region="welcome-todo">' + todoHtml() + '</div>' +
      '<div class="aw-list">' +"""

OLD_ROWS = """  function welcomeRowsHtml() {"""
NEW_ROWS = """  function todoItems() {
    var items = [];
    Object.keys(FLOWS).forEach(function (key) {
      var f = FLOWS[key];
      var pending = (f.issues || []).filter(function (issue) { return issue.status === '待处理'; });
      var failedRun = (f.runs || []).filter(function (run) { return run.status === '失败'; })[0];
      var badLog = failedRun ? failedRun.logs.filter(function (log) { return log.status === '失败'; })[0] : null;
      if (f.status === '异常') {
        items.push({ kind: '异常待修复', tone: 'danger', key: key, title: f.name, act: 'welcome-failstep', cta: '查看失败步骤',
          desc: failedRun
            ? failedRun.no + ' · ' + (badLog ? badLog.name : '未知节点') + '：' + (badLog ? badLog.error : '原因待查')
            : '最近一次运行失败，原因待查' });
      } else if (f.status === '草稿') {
        if (!f.contractConfirmed) {
          items.push({ kind: '待确认契约', tone: 'warning', key: key, title: f.name, act: 'welcome-open', open: 'ai', cta: '去确认',
            desc: '运行身份、数据范围与 ' + f.writeCount + ' 处写操作尚未确认' });
        } else if (pending.length) {
          items.push({ kind: '草稿待补全', tone: 'warning', key: key, title: f.name, act: 'welcome-open', open: 'ai', cta: '继续完善',
            desc: pending.length + ' 个待处理问题：' + pending[0].desc });
        } else {
          items.push({ kind: '待发布', tone: 'info', key: key, title: f.name, act: 'welcome-open', open: 'ai', cta: '去发布',
            desc: '试跑已通过，可以发布上线' });
        }
      }
    });
    return items;
  }

  function todoHtml() {
    var items = todoItems();
    if (!items.length) return '';
    return '<div class="aw-todo-head"><h2>待我处理<span class="aw-count">' + items.length + '</span></h2>' +
      '<span class="aw-todo-tip">这一排清空，自动化才算真正在跑</span></div>' +
      '<div class="aw-todo-cards">' + items.map(function (item) {
        return '<div class="aw-todo-card" data-tone="' + item.tone + '">' +
          '<div class="aw-todo-kind"><i></i>' + esc(item.kind) + '</div>' +
          '<div class="aw-todo-title">' + esc(item.title) + '</div>' +
          '<div class="aw-todo-desc">' + esc(item.desc) + '</div>' +
          '<button type="button" class="bip-button aw-mini" data-act="' + item.act + '" data-key="' + esc(item.key) + '"' +
            (item.open ? ' data-open="' + item.open + '"' : '') + '>' + esc(item.cta) + '</button>' +
          '</div>';
      }).join('') + '</div>';
  }

  function renderWelcomeTodo() {
    var host = root.querySelector('[data-region=welcome-todo]');
    if (host) host.innerHTML = todoHtml();
  }

  function welcomeRowsHtml() {"""

CSS = MARK + """
.aw-todo{width:100%;max-width:1120px;margin:0 auto 4px}
.aw-todo-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.aw-todo-head h2{display:flex;align-items:center;gap:8px;margin:0;font-size:var(--wui-text-md,16px);font-weight:600;color:var(--yw-text-primary)}
.aw-todo-tip{font-size:var(--wui-text-xs,12px);color:var(--yw-text-disabled)}
.aw-todo-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.aw-todo-card{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.aw-todo-kind{display:flex;align-items:center;gap:6px;font-size:var(--wui-text-xs,12px);font-weight:500;color:var(--yw-text-tertiary)}
.aw-todo-kind i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.aw-todo-card[data-tone=danger] .aw-todo-kind{color:#dc2626}
.aw-todo-card[data-tone=danger] .aw-todo-kind i{background:#dc2626}
.aw-todo-card[data-tone=warning] .aw-todo-kind{color:#b45309}
.aw-todo-card[data-tone=warning] .aw-todo-kind i{background:#f59e0b}
.aw-todo-card[data-tone=info] .aw-todo-kind i{background:#2563eb}
.aw-todo-title{font-size:var(--wui-text-base,14px);font-weight:500;color:var(--yw-text-primary)}
.aw-todo-desc{flex:1 1 auto;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.aw-todo-card .bip-button.aw-mini{align-self:flex-start;height:32px;padding:0 12px;border-radius:8px;border-color:var(--yw-border-strong);background:#ffffff;color:var(--yw-text-secondary);font-size:var(--wui-text-sm,13px);font-weight:500}
@container (max-width:900px){.aw-todo-cards{grid-template-columns:1fr}}
@media (max-width:900px){.aw-todo-cards{grid-template-columns:1fr}}
"""

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('待我处理补丁已应用，跳过')

for name, old, new in [
    ('aw-list', OLD_LIST, NEW_LIST),
    ('welcomeRowsHtml', OLD_ROWS, NEW_ROWS),
]:
    if old not in text:
        sys.exit('未找到锚点：' + name)
    text = text.replace(old, new, 1)

text = text.replace('</style>', CSS + '</style>', 1)
PAGE.write_text(text, encoding='utf-8')
print('待我处理补丁已应用：列表上方卡片区（由流程数据推导）')
