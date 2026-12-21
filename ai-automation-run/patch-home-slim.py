#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""首页减字：能力边界默认折叠、待我处理压成两行文字链、未发布行去掉空统计。
一次性补丁，重复执行会直接退出。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*HOME-SLIM-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

PAIRS = []


def pair(old, new, count=1):
    PAIRS.append((old, new, count))


# ---------- CSS：能力边界头部 ----------
pair(
    """.yw-cap-sum{font-size:var(--wui-text-sm,13px);color:var(--yw-text-tertiary)}
.yw-cap-tip{margin-left:auto;font-size:var(--wui-text-xs,12px);color:var(--yw-text-tertiary)}""",
    """.yw-cap-toggle{margin-left:auto;border:0;padding:0;background:transparent;color:var(--yd-list-link);font-size:var(--wui-text-sm,13px);line-height:22px;cursor:pointer}
.yw-cap-toggle:hover{text-decoration:underline}""",
)

# ---------- CSS：待我处理卡片 ----------
pair(
    """.aw-todo-card{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.aw-todo-kind{display:flex;align-items:center;gap:6px;font-size:var(--wui-text-xs,12px);font-weight:500;color:var(--yw-text-tertiary)}
.aw-todo-kind i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.aw-todo-card[data-tone=danger] .aw-todo-kind{color:#dc2626}
.aw-todo-card[data-tone=danger] .aw-todo-kind i{background:#dc2626}
.aw-todo-card[data-tone=warning] .aw-todo-kind{color:#b45309}
.aw-todo-card[data-tone=warning] .aw-todo-kind i{background:#f59e0b}
.aw-todo-card[data-tone=info] .aw-todo-kind i{background:#2563eb}
.aw-todo-title{font-size:var(--wui-text-base,14px);font-weight:500;color:var(--yw-text-primary)}
.aw-todo-desc{flex:1 1 auto;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.aw-todo-card .bip-button.aw-mini{align-self:flex-start;height:32px;padding:0 12px;border-radius:8px;border-color:var(--yw-border-strong);background:#ffffff;color:var(--yw-text-secondary);font-size:var(--wui-text-sm,13px);font-weight:500}""",
    """/*HOME-SLIM-APPLIED*/
.aw-todo-card{display:flex;flex-direction:column;gap:4px;padding:10px 14px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.aw-todo-line{display:flex;align-items:center;gap:6px;min-width:0}
.aw-todo-line i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.aw-todo-kind{flex:none;font-size:var(--wui-text-xs,12px);font-weight:500;color:var(--yw-text-tertiary)}
.aw-todo-card[data-tone=danger] .aw-todo-kind{color:var(--yd-danger)}
.aw-todo-card[data-tone=danger] .aw-todo-line i{background:var(--yd-danger)}
.aw-todo-card[data-tone=warning] .aw-todo-kind{color:var(--yd-tag-warning)}
.aw-todo-card[data-tone=warning] .aw-todo-line i{background:var(--yd-tag-warning)}
.aw-todo-card[data-tone=info] .aw-todo-line i{background:var(--yd-tag-blue)}
.aw-todo-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--wui-text-base,14px);font-weight:500;color:var(--yw-text-primary)}
.aw-todo-cta{flex:none;margin-left:auto;border:0;padding:0;background:transparent;color:var(--yd-list-link);font-size:var(--wui-text-sm,13px);line-height:20px;cursor:pointer}
.aw-todo-cta:hover{text-decoration:underline}
.aw-todo-desc{font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}""",
)

# ---------- JS：折叠状态 ----------
pair(
    "if (!state.yw) state.yw = { chipOffset: 0, example: null, menuKey: null, confirmDelete: null };",
    "if (!state.yw) state.yw = { chipOffset: 0, example: null, menuKey: null, confirmDelete: null, capExpanded: false };",
)

# ---------- JS：能力边界默认每栏 2 条 ----------
pair(
    """  function ywCapabilityHtml() {
    return '<div class="yw-cap" data-region="welcome-cap">' +
      '<div class="yw-cap-head"><span class="yw-cap-label">能力边界</span>' +
        '<span class="yw-cap-sum">能直接做的、要你点头的、现在做不了的</span>' +
        '<span class="yw-cap-tip">点示例回填到输入框</span></div>' +
      '<div class="yw-cap-body">' + YW_CAPABILITY.map(function (col) {
        var rows = col.items.map(function (item) {""",
    """  function ywCapabilityHtml() {
    var expanded = !!ywState().capExpanded;
    return '<div class="yw-cap" data-region="welcome-cap">' +
      '<div class="yw-cap-head"><span class="yw-cap-label">能力边界</span>' +
        '<button type="button" class="yw-cap-toggle" data-act="welcome-cap-toggle" aria-expanded="' + expanded + '">' + (expanded ? '收起' : '展开全部') + '</button></div>' +
      '<div class="yw-cap-body">' + YW_CAPABILITY.map(function (col) {
        var rows = (expanded ? col.items : col.items.slice(0, 2)).map(function (item) {""",
)

# ---------- JS：展开 / 收起 ----------
pair(
    """    if (act === 'welcome-cap-fill') {""",
    """    if (act === 'welcome-cap-toggle') {
      var capState = ywState();
      capState.capExpanded = !capState.capExpanded;
      renderWelcomeCap();
      return;
    }
    if (act === 'welcome-cap-fill') {""",
)

# ---------- JS：待我处理两行 + 文字链 ----------
pair(
    """        return '<div class="aw-todo-card" data-tone="' + item.tone + '">' +
          '<div class="aw-todo-kind"><i></i>' + esc(item.kind) + '</div>' +
          '<div class="aw-todo-title">' + esc(item.title) + '</div>' +
          '<div class="aw-todo-desc">' + esc(item.desc) + '</div>' +
          '<button type="button" class="bip-button aw-mini" data-act="' + item.act + '" data-key="' + esc(item.key) + '"' +
            (item.open ? ' data-open="' + item.open + '"' : '') + '>' + esc(item.cta) + '</button>' +
          '</div>';""",
    """        return '<div class="aw-todo-card" data-tone="' + item.tone + '">' +
          '<div class="aw-todo-line"><i></i><span class="aw-todo-kind">' + esc(item.kind) + '</span>' +
            '<span class="aw-todo-title">' + esc(item.title) + '</span>' +
            '<button type="button" class="aw-todo-cta" data-act="' + item.act + '" data-key="' + esc(item.key) + '"' +
              (item.open ? ' data-open="' + item.open + '"' : '') + '>' + esc(item.cta) + '</button></div>' +
          '<div class="aw-todo-desc">' + esc(item.desc) + '</div>' +
          '</div>';""",
)

# ---------- JS：未发布行去掉空统计 ----------
pair(
    "      var meta = ['负责人 ' + (f.owner || '—'), f.online ? '线上 ' + f.online : '未发布', '累计 ' + (f.runCount || 0) + ' 次', '成功率 ' + (f.okRate || '—')];",
    """      var meta = f.online
        ? ['负责人 ' + (f.owner || '—'), '线上 ' + f.online, '累计 ' + (f.runCount || 0) + ' 次', '成功率 ' + (f.okRate || '—')]
        : ['负责人 ' + (f.owner || '—'), '未发布'];""",
)

missing = []
for old, new, count in PAIRS:
    if text.count(old) != count:
        missing.append((text.count(old), count, old[:80]))
        continue
    text = text.replace(old, new)

if missing:
    for got, want, snippet in missing:
        print('MISS(got=%d want=%d): %s' % (got, want, snippet))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text)
print('applied %d replacements' % len(PAIRS))
