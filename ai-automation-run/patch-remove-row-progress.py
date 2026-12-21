#!/usr/bin/env python3
"""去掉「运行中」行底部的循环进度条。

运行中的行原先在底部画一条无限循环滑动的进度条（.aw-row-bar + @keyframes aw-slide）。
运行中状态已由「运行中」标签和「最近运行：正在运行」表达，不再需要常驻进度条，
删除进度条结构、样式与关键帧。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*ROW-PROGRESS-REMOVED*/'

OLD_CSS = (
    '.aw-row-bar{grid-column:1/-1;height:2px;margin-top:-4px;border-radius:2px;background:#eef1f6;overflow:hidden}\n'
    '.aw-row-bar i{display:block;width:38%;height:100%;border-radius:2px;background:#2563eb;animation:aw-slide 1.6s ease-in-out infinite}\n'
    '@keyframes aw-slide{0%{margin-left:-30%}100%{margin-left:100%}}\n'
)
OLD_MARKUP = "        (running ? '<div class=\"aw-row-bar\"><i></i></div>' : '') +\n"

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('运行中进度条补丁已应用，跳过')
for anchor in (OLD_CSS, OLD_MARKUP):
    if anchor not in text:
        sys.exit('未找到待删除内容：' + anchor[:60])

patched = text.replace(OLD_CSS, MARK + '\n', 1).replace(OLD_MARKUP, '', 1)
PAGE.write_text(patched, encoding='utf-8')
print('运行中行的循环进度条已移除')
