#!/usr/bin/env python3
"""Composer 聚焦态修正：去掉文本域自身的红色 focus-visible 描边。

tailwind.css 的全局 `textarea:focus-visible{outline:2px solid var(--yd-primary)}`
特异性高于 `.yw-composer-area{outline:0}`，聚焦时文本域会出现一圈红框；
YonWork Composer 聚焦态只有外壳的完整七色边 + 软投影，文本域本身不应有描边。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*COMPOSER-FOCUS-RING-APPLIED*/'

ANCHOR = '.yw-composer-area::placeholder{color:var(--yw-text-disabled)}'
RULE = (
    MARK + '\n'
    '.yw-composer-area:focus,.yw-composer-area:focus-visible{outline:none;box-shadow:none}\n'
)

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('Composer 聚焦描边补丁已应用，跳过')
if ANCHOR not in text:
    sys.exit('未找到 .yw-composer-area::placeholder 规则')

patched = text.replace(ANCHOR, RULE + ANCHOR, 1)
PAGE.write_text(patched, encoding='utf-8')
print('Composer 文本域聚焦描边已关闭')
