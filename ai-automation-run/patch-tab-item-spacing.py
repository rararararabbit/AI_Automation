#!/usr/bin/env python3
"""trapezoid 页签项间距调整：上下 padding 6px、去掉下 margin、左右 margin 6px。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*TAB-ITEM-SPACING-APPLIED*/'

OLD = '.aw-welcome-tabs .wui-tabs-tab-item{position:relative;margin:0 6px 6px;padding:8px 10px}'
NEW = '.aw-welcome-tabs .wui-tabs-tab-item{position:relative;margin:0 6px;padding:6px 10px}'

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('页签项间距补丁已应用，跳过')
if OLD not in text:
    sys.exit('未找到 .wui-tabs-tab-item 间距声明')

patched = text.replace(OLD, NEW, 1).replace('<style>\n', '<style>\n' + MARK + '\n', 1)
PAGE.write_text(patched, encoding='utf-8')
print('页签项间距已调整：margin:0 6px; padding:6px 10px')
