#!/usr/bin/env python3
"""Composer 文案调整：描述语改为文本域 placeholder。

原先输入框里有一行独立描述 `<p class="yw-composer-desc">`，文本域 placeholder 是
「您可在此输入任何您想问的问题，使用回车发送，⌘+Enter 换行」。改为：描述语直接作为
placeholder，独立描述行与其样式一并删除，避免同一句话出现两次。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*COMPOSER-PLACEHOLDER-APPLIED*/'

OLD_CSS = '.yw-composer-desc{margin:0 0 6px;padding:0 2px;font-size:var(--wui-text-sm,13px);line-height:1.5;color:var(--yw-text-tertiary)}\n'
OLD_DESC = "          '<p class=\"yw-composer-desc\">描述业务规则即可，我来生成流程、试跑验证、并持续帮你维护</p>' +\n"
OLD_PLACEHOLDER = 'placeholder="您可在此输入任何您想问的问题，使用回车发送，⌘+Enter 换行"'
NEW_PLACEHOLDER = 'placeholder="描述业务规则即可，我来生成流程、试跑验证、并持续帮你维护"'

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('Composer placeholder 补丁已应用，跳过')
for anchor in (OLD_CSS, OLD_DESC, OLD_PLACEHOLDER):
    if anchor not in text:
        sys.exit('未找到待替换内容：' + anchor[:60])

patched = text.replace(OLD_CSS, MARK + '\n', 1)
patched = patched.replace(OLD_DESC, '', 1)
patched = patched.replace(OLD_PLACEHOLDER, NEW_PLACEHOLDER, 1)
PAGE.write_text(patched, encoding='utf-8')
print('Composer 描述语已改为 placeholder，独立描述行已删除')
