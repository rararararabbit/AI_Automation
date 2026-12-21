#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""副驾输入框细节修正：去掉引擎全局 input:focus-visible 的红色描边；免责声明两行均衡。
一次性补丁，重复执行会直接退出。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*COPILOT-FOCUS-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

PAIRS = [
    (
        ".aw-cp-field::placeholder{color:var(--aw-cp-ter)}",
        ".aw-cp-field::placeholder{color:var(--aw-cp-ter)}\n"
        ".aw-cp-field:focus,.aw-cp-field:focus-visible{outline:none;box-shadow:none}\n"
        "/*COPILOT-FOCUS-APPLIED*/",
    ),
    (
        ".aw-cp-disclaimer{margin:8px 0 0;font-size:var(--wui-text-xs,12px);line-height:1.45;text-align:center;color:var(--aw-cp-sec)}",
        ".aw-cp-disclaimer{margin:8px 0 0;font-size:var(--wui-text-xs,12px);line-height:1.45;text-align:center;color:var(--aw-cp-sec);text-wrap:balance}",
    ),
]

missing = []
for old, new in PAIRS:
    if text.count(old) != 1:
        missing.append((text.count(old), old[:70]))
        continue
    text = text.replace(old, new)

if missing:
    for got, snippet in missing:
        print('MISS(got=%d): %s' % (got, snippet))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text)
print('applied %d replacements' % len(PAIRS))
