#!/usr/bin/env python3
"""trapezoid 页签改为 14px 字号 / 22px 行高（字号仍接入 --wui-text-base 标准变量）。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*TAB-FONT-14-22-APPLIED*/'

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('页签字号补丁已应用，跳过')

pairs = [
    (
        '.aw-welcome-tabs .wui-tabs-nav-container{box-sizing:border-box;position:relative;background:#eff6ff;'
        'font-size:var(--wui-text-xs,12px);line-height:1.5;',
        '.aw-welcome-tabs .wui-tabs-nav-container{box-sizing:border-box;position:relative;background:#eff6ff;'
        'font-size:var(--wui-text-base,14px);line-height:var(--wui-tabs-line-height-trapezoid,22px);',
    ),
    (
        'font-size:var(--wui-tabs-font-size-trapezoid,var(--wui-text-xs,12px));'
        'font-weight:var(--wui-tabs-font-weight-trapezoid,600);line-height:1;',
        'font-size:var(--wui-tabs-font-size-trapezoid,var(--wui-text-base,14px));'
        'font-weight:var(--wui-tabs-font-weight-trapezoid,600);'
        'line-height:var(--wui-tabs-line-height-trapezoid,22px);',
    ),
]

patched = text
for old, new in pairs:
    if old not in patched:
        sys.exit('未找到预期声明：' + old[:60])
    patched = patched.replace(old, new, 1)

patched = patched.replace('<style>\n', '<style>\n' + MARK + '\n', 1)
PAGE.write_text(patched, encoding='utf-8')
print('页签已改为 14px / 22px 行高')
