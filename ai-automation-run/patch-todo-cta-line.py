#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""待我处理：操作链移到描述行右侧，避免长标题被截断。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*TODO-CTA-LINE-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

PAIRS = []


def pair(old, new):
    PAIRS.append((old, new))


pair(
    """.aw-todo-cta{flex:none;margin-left:auto;border:0;padding:0;background:transparent;color:var(--yd-list-link);font-size:var(--wui-text-sm,13px);line-height:20px;cursor:pointer}
.aw-todo-cta:hover{text-decoration:underline}
.aw-todo-desc{font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}""",
    """/*TODO-CTA-LINE-APPLIED*/
.aw-todo-foot{display:flex;align-items:flex-start;gap:8px}
.aw-todo-cta{flex:none;border:0;padding:0;background:transparent;color:var(--yd-list-link);font-size:var(--wui-text-sm,13px);line-height:20px;cursor:pointer}
.aw-todo-cta:hover{text-decoration:underline}
.aw-todo-desc{flex:1 1 auto;min-width:0;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}""",
)

pair(
    """          '<div class="aw-todo-line"><i></i><span class="aw-todo-kind">' + esc(item.kind) + '</span>' +
            '<span class="aw-todo-title">' + esc(item.title) + '</span>' +
            '<button type="button" class="aw-todo-cta" data-act="' + item.act + '" data-key="' + esc(item.key) + '"' +
              (item.open ? ' data-open="' + item.open + '"' : '') + '>' + esc(item.cta) + '</button></div>' +
          '<div class="aw-todo-desc">' + esc(item.desc) + '</div>' +""",
    """          '<div class="aw-todo-line"><i></i><span class="aw-todo-kind">' + esc(item.kind) + '</span>' +
            '<span class="aw-todo-title">' + esc(item.title) + '</span></div>' +
          '<div class="aw-todo-foot"><div class="aw-todo-desc">' + esc(item.desc) + '</div>' +
            '<button type="button" class="aw-todo-cta" data-act="' + item.act + '" data-key="' + esc(item.key) + '"' +
              (item.open ? ' data-open="' + item.open + '"' : '') + '>' + esc(item.cta) + '</button></div>' +""",
)

missing = []
for old, new in PAIRS:
    if text.count(old) != 1:
        missing.append((text.count(old), old[:80]))
        continue
    text = text.replace(old, new, 1)

if missing:
    for got, snippet in missing:
        print('MISS(%d): %s' % (got, snippet))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text)
print('applied %d replacements' % len(PAIRS))
