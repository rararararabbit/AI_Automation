#!/usr/bin/env python3
"""欢迎页：去掉 logo、标题改为「告诉我想自动完成什么」、输入框内增加描述文本。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*WELCOME-HERO-COPY-APPLIED*/'

DESC = '描述业务规则即可，我来生成流程、试跑验证、并持续帮你维护'

OLD_HERO = '\'<div class="yw-hero"><img data-yw-brand alt="" aria-hidden="true"><h1 class="yw-title">你定目标，YonWork 来执行</h1></div>\' +'
NEW_HERO = '\'<div class="yw-hero"><h1 class="yw-title">告诉我想自动完成什么</h1></div>\' +'

OLD_IMG_CSS = '.yw-hero img{display:block;width:80px;height:80px;margin:0 auto 18px;object-fit:contain}\n'
NEW_DESC_CSS = '.yw-composer-desc{margin:0 0 6px;padding:0 2px;font-size:var(--wui-text-sm,13px);line-height:1.5;color:var(--yw-text-tertiary)}\n'

OLD_TEXTAREA = '\'<textarea class="yw-composer-area" data-region="welcome-input"'
NEW_TEXTAREA = '\'<p class="yw-composer-desc">' + DESC + '</p>\' +\n          \'<textarea class="yw-composer-area" data-region="welcome-input"'

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('欢迎页文案补丁已应用，跳过')

for old in (OLD_HERO, OLD_IMG_CSS, OLD_TEXTAREA):
    if old not in text:
        sys.exit('未找到预期片段：' + old[:60])

patched = text.replace(OLD_HERO, NEW_HERO, 1)
patched = patched.replace(OLD_IMG_CSS, NEW_DESC_CSS, 1)
patched = patched.replace(OLD_TEXTAREA, NEW_TEXTAREA, 1)
patched = patched.replace('<style>\n', '<style>\n' + MARK + '\n', 1)
PAGE.write_text(patched, encoding='utf-8')
print('欢迎页已改：去掉 logo、标题改为「告诉我想自动完成什么」、输入框内增加描述文本')
