#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把「我的自动化」列表的行内视觉换成 BIP 规范组件（文字链行操作 / bip-state-tag / yd-switch）。
一次性补丁，重复执行会直接退出。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*ROW-SPEC-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

PAIRS = []


def pair(old, new, count=1):
    PAIRS.append((old, new, count))


# ---------- CSS：行栅格 ----------
pair(
    '.aw-row{display:grid;grid-template-columns:24px 40px minmax(200px,1fr) 132px 96px 96px 310px;',
    '.aw-row{display:grid;grid-template-columns:24px 40px minmax(200px,1fr) 132px 112px 96px 248px;',
)

# ---------- CSS：行操作换成规范文字链 ----------
pair(
    """/*ROW-ALIGN-APPLIED*/
.aw-row-actions{display:grid;grid-template-columns:102px 76px 76px 32px;gap:8px;align-items:center;justify-content:start}
.aw-row-actions .bip-button{width:100%;justify-content:center}
.aw-row-actions .aw-more-btn{grid-column:4}
.aw-list .bip-button.aw-mini{height:32px;padding:0 12px;border-radius:8px;font-size:var(--wui-text-sm,13px);font-weight:500}
.aw-list .bip-button.aw-mini:not(.bip-primary){border-color:var(--yw-border-strong);background:#ffffff;color:var(--yw-text-secondary)}
.aw-list .bip-button.aw-mini.bip-primary{border-color:transparent;background:var(--yw-brand);color:#ffffff}
.aw-list .bip-button.aw-mini.bip-primary:hover{background:var(--yw-brand-hover)}
""",
    """/*ROW-SPEC-APPLIED*/
.aw-row-actions{display:inline-flex;flex-shrink:0;align-items:center;justify-content:flex-end;gap:8px;height:38px;white-space:nowrap}
.aw-row-actions .bip-row-link{flex-shrink:0;white-space:nowrap;border:0;padding:0;background:transparent;color:var(--yd-list-link);font-size:var(--wui-text-sm,13px);font-weight:400;line-height:18px;cursor:pointer}
.aw-row-actions .bip-row-link:hover{text-decoration:underline}
.aw-row-actions .bip-row-link.aw-row-link-danger{color:var(--yd-danger)}
.aw-row-actions .bip-row-more-trigger{display:inline-flex;align-items:center;gap:2px;height:20px;padding:0 6px;border:1px solid var(--yd-control-line-subtle);border-radius:3px;background:transparent;color:var(--yd-control-text);font-size:var(--wui-text-xs,12px);font-weight:400;line-height:18px;cursor:pointer;transform:translateY(1px)}
.aw-row-actions .bip-row-more-trigger:hover,.aw-row-actions .bip-row-more-trigger[aria-expanded=true]{border-color:var(--yd-control-line-hover);background:var(--yd-surface)}
.aw-row-actions .bip-row-more-trigger .bip-glyph{font-size:var(--wui-text-xs,12px);line-height:18px}
.aw-row-status .bip-state-tag[data-tone=danger]{color:var(--yd-danger);border-color:var(--yd-danger);background:var(--yd-surface)}
""",
)

# ---------- CSS：开关换成 yd-switch ----------
pair(
    """.aw-switch{position:relative;flex:none;width:32px;height:18px;padding:0;border:0;border-radius:9px;background:var(--yw-border-strong);cursor:pointer;transition:background .12s ease}
.aw-switch::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#ffffff;box-shadow:0 1px 2px rgba(15,23,42,.25);transition:transform .12s ease}
.aw-switch[aria-checked=true]{background:var(--yw-brand)}
.aw-switch[aria-checked=true]::after{transform:translateX(14px)}
.aw-switch:focus-visible{outline:2px solid var(--yw-border-focus);outline-offset:2px}
""",
    """.aw-row-status button.yd-switch{flex:none;border:0;cursor:pointer;transition:background-color .12s ease}
.aw-row-status button.yd-switch:focus-visible{outline:2px solid var(--yd-control-focus,#3b82f6);outline-offset:2px}
""",
)

# ---------- CSS：窄屏 ----------
pair(
    '  .aw-row-actions{grid-column:2 / 5;grid-template-columns:repeat(3,minmax(0,1fr)) 32px}',
    '  .aw-row-actions{grid-column:2 / 5;justify-content:flex-start}',
    2,
)

# ---------- CSS：行菜单 ----------
pair(
    """.aw-row-actions{align-items:center}
.aw-list .bip-button.aw-mini.aw-more-btn{width:32px;padding:0;justify-content:center;letter-spacing:1px}
.aw-list .bip-button.aw-mini.aw-danger{border-color:#fca5a5;background:#ffffff;color:#dc2626}
.aw-list .bip-button.aw-mini.aw-danger:hover{background:#fef2f2}
.aw-row-menu-host{position:relative}
.aw-row-menu{position:absolute;top:0;right:0;left:auto;min-width:280px;z-index:30}
.aw-menu-item.aw-menu-danger strong{color:#dc2626}
.aw-row-menu-confirm{padding:8px 10px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.aw-row-menu-confirm-actions{display:flex;gap:8px;padding:0 10px 8px}
""",
    """.aw-row-menu-host{position:relative}
.aw-row-menu{position:absolute;top:0;right:0;left:auto;z-index:30;min-width:132px;width:max-content;padding:4px 0}
.aw-row-menu.bip-row-action-menu button[data-act=welcome-delete]{color:var(--yd-danger)}
.aw-row-menu.bip-row-action-menu button[data-act=welcome-delete]:hover{color:var(--yd-danger)}
.aw-row-menu-confirm{max-width:240px;padding:8px 12px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yd-control-text)}
.aw-row-menu-confirm-actions{display:flex;gap:8px;padding:4px 12px 8px}
""",
)

# ---------- CSS：批量条危险态 ----------
pair(
    '.aw-bulk[data-tone=danger]{border-color:#fca5a5;background:#fef2f2;color:#b91c1c}',
    '.aw-bulk[data-tone=danger]{border-color:var(--yd-danger);background:var(--yd-surface);color:var(--yd-danger)}',
)

# ---------- JS：行状态标签色调 ----------
pair(
    """  function flowList() {""",
    """  function stateTone(status) {
    return status === '已发布' ? 'success' : status === '运行中' ? 'blue' : status === '草稿' ? 'warning' : status === '异常' ? 'danger' : status === '已停用' ? 'invalid' : 'blue';
  }

  function flowList() {""",
)

# ---------- JS：批量条按钮回到基线 ----------
pair(
    """  function bulkBtn(act, label, cls) {
    return '<button type="button" class="bip-button aw-mini' + (cls || '') + '" data-act="' + act + '">' + label + '</button>';
  }""",
    """  function bulkBtn(act, label, cls) {
    return '<button type="button" class="bip-button' + (cls || '') + '" data-act="' + act + '">' + label + '</button>';
  }""",
)
pair("bulkBtn('welcome-bulk-delete-confirm', '确认删除 ' + n + ' 条', ' aw-danger')",
     "bulkBtn('welcome-bulk-delete-confirm', '确认删除 ' + n + ' 条', ' bip-danger')")
pair("bulkBtn('welcome-bulk-delete', '删除', ' aw-danger')",
     "bulkBtn('welcome-bulk-delete', '删除', ' bip-danger')")

# ---------- JS：行操作改文字链 ----------
pair(
    """  function rowActionBtn(act, key, label, opts) {
    opts = opts || {};
    return '<button type="button" class="bip-button aw-mini' + (opts.primary ? ' bip-primary' : '') + (opts.danger ? ' aw-danger' : '') + '"' +
      ' data-act="' + act + '" data-key="' + esc(key) + '"' + (opts.open ? ' data-open="' + opts.open + '"' : '') + '>' + esc(label) + '</button>';
  }""",
    """  function rowActionBtn(act, key, label, opts) {
    opts = opts || {};
    return '<button type="button" class="bip-row-link' + (opts.danger ? ' aw-row-link-danger' : '') + '"' +
      ' data-act="' + act + '" data-key="' + esc(key) + '"' + (opts.open ? ' data-open="' + opts.open + '"' : '') + '>' + esc(label) + '</button>';
  }

  function menuActionBtn(act, key, label, opts) {
    opts = opts || {};
    return '<button type="button" class="bip-button' + (opts.danger ? ' bip-danger' : '') + '"' +
      ' data-act="' + act + '" data-key="' + esc(key) + '">' + esc(label) + '</button>';
  }""",
)

# ---------- JS：行菜单改单行菜单项 ----------
pair(
    """    if (s.confirmDelete === f.key) {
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
      '</div>';""",
    """    if (s.confirmDelete === f.key) {
      return '<div class="aw-menu aw-row-menu bip-row-action-menu" role="menu">' +
        '<div class="aw-row-menu-confirm">删除后不可恢复，确认删除「' + esc(f.name) + '」？</div>' +
        '<div class="aw-row-menu-confirm-actions">' +
          menuActionBtn('welcome-delete-confirm', f.key, '确认删除', { danger: true }) +
          menuActionBtn('welcome-delete-cancel', f.key, '取消') +
        '</div>' +
        '</div>';
    }
    return '<div class="aw-menu aw-row-menu bip-row-action-menu" role="menu">' +
      '<button type="button" role="menuitem" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="ai">自动化契约与边界</button>' +
      '<button type="button" role="menuitem" data-act="welcome-duplicate" data-key="' + esc(f.key) + '">复制为草稿</button>' +
      '<button type="button" role="menuitem" data-act="welcome-toggle" data-key="' + esc(f.key) + '">' + (f.paused ? '恢复触发' : '停用') + '</button>' +
      '<button type="button" role="menuitem" data-act="welcome-delete" data-key="' + esc(f.key) + '">删除</button>' +
      '</div>';""",
)

# ---------- JS：行内 actions 去掉 primary ----------
pair("actions = rowActionBtn('welcome-toggle', f.key, '恢复触发', { primary: true });",
     "actions = rowActionBtn('welcome-toggle', f.key, '恢复触发');")
pair("actions = rowActionBtn('welcome-failstep', f.key, '查看失败步骤', { primary: true }) +",
     "actions = rowActionBtn('welcome-failstep', f.key, '查看失败步骤') +")
pair("actions = rowActionBtn('welcome-open', f.key, '继续完善', { primary: true, open: 'ai' }) +",
     "actions = rowActionBtn('welcome-open', f.key, '继续完善', { open: 'ai' }) +")
pair("actions = rowActionBtn('welcome-open', f.key, 'AI 设计', { primary: true, open: 'ai' }) +",
     "actions = rowActionBtn('welcome-open', f.key, 'AI 设计', { open: 'ai' }) +")

# ---------- JS：更多触发器 ----------
pair(
    """      actions += '<button type="button" class="bip-button aw-mini aw-more-btn" data-act="welcome-more" data-key="' + key + '" aria-label="更多操作" aria-expanded="' + (s.menuKey === f.key) + '">···</button>';""",
    """      actions += '<button type="button" class="bip-row-more-trigger aw-more-btn" data-act="welcome-more" data-key="' + key + '" aria-label="更多操作" aria-expanded="' + (s.menuKey === f.key) + '">更多<span class="bip-glyph" aria-hidden="true">&#xe609;</span></button>';""",
)

# ---------- JS：开关 ----------
pair(
    """        '<button type="button" class="aw-switch" role="switch" aria-checked="' + (!f.paused) + '" data-act="welcome-toggle" data-key="' + key + '"' +""",
    """        '<button type="button" class="yd-switch" role="switch" aria-checked="' + (!f.paused) + '" data-act="welcome-toggle" data-key="' + key + '"' +""",
)

# ---------- JS：状态标签 ----------
pair(
    """        '<div class="aw-row-status"><span class="yd-tag" data-tone="' + statusTone(rowStatusText(f)) + '">' + esc(rowStatusText(f)) + '</span>' + switchHtml + '</div>' +""",
    """        '<div class="aw-row-status"><span class="bip-state-tag" data-tone="' + stateTone(rowStatusText(f)) + '">' + esc(rowStatusText(f)) + '</span>' + switchHtml + '</div>' +""",
)

missing = []
for old, new, count in PAIRS:
    if text.count(old) != count:
        missing.append((text.count(old), count, old[:90]))
        continue
    text = text.replace(old, new)

if missing:
    for got, want, snippet in missing:
        print('MISS(got=%d want=%d): %s' % (got, want, snippet))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text)
print('applied %d replacements' % len(PAIRS))
