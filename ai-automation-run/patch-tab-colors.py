#!/usr/bin/env python3
"""页签文字颜色：选中黑色、未选中灰色。

只改 ai-workflow-page.src.html，重复执行会直接报错退出。
"""
import pathlib
import sys

SRC = pathlib.Path(__file__).with_name('ai-workflow-page.src.html')
text = SRC.read_text(encoding='utf-8')


def replace_once(old, new, label):
    global text
    count = text.count(old)
    if count != 1:
        sys.exit(f'「{label}」匹配 {count} 次，期望 1 次（可能已打过补丁）')
    text = text.replace(old, new)


if '--wui-tabs-color-text-trapezoid,#6b7280' in text:
    sys.exit('页签颜色补丁已应用，无需重复执行')

replace_once(
    'color:var(--wui-tabs-color-text-trapezoid,#111827);',
    'color:var(--wui-tabs-color-text-trapezoid,#6b7280);',
    '未选中文字颜色',
)

replace_once(
    'color:var(--wui-tabs-color-text-trapezoid-selected,#4b5563);',
    'color:var(--wui-tabs-color-text-trapezoid-selected,#111827);',
    '选中文字颜色',
)

SRC.write_text(text, encoding='utf-8')
print('已写入 ' + str(SRC))
