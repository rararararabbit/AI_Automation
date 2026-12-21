#!/usr/bin/env python3
"""Composer 三态对齐 YonWork 规范站「会话空首页」实测：

- 默认 stopped-weak：弱化七色边（280%/40%）+ 极淡红环 + 软投影（保持现状）
- hover：完整七色边（100%/0%），无红环、无软投影
- 聚焦 brand-focus：完整七色边 + 软投影、无红环（保持现状）

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*COMPOSER-HOVER-APPLIED*/'

ANCHOR = '.yw-composer:focus-within:not([data-flow=true]){'
HOVER_RULE = (
    '.yw-composer:hover:not(:focus-within):not([data-flow=true]){'
    'background:linear-gradient(#ffffff,#ffffff) padding-box,var(--yw-edge-full) border-box;'
    'background-size:100% 100%,100% 100%;background-position:0 0,0% 50%;box-shadow:none}\n'
)

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('Composer hover 补丁已应用，跳过')
if ANCHOR not in text:
    sys.exit('未找到 Composer 聚焦态规则')

patched = text.replace(ANCHOR, MARK + '\n' + HOVER_RULE + ANCHOR, 1)
PAGE.write_text(patched, encoding='utf-8')
print('Composer hover 态已补充：完整七色边、无红环、无软投影')
