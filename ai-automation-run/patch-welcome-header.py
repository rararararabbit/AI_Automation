#!/usr/bin/env python3
"""欢迎页不再显示页面标题条（AI 工作流 + 副标题 + 运行身份）。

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


if '.aw-top[hidden]' in text:
    sys.exit('标题条补丁已应用，无需重复执行')

replace_once(
    '.aw-work[hidden],.aw-drawer[hidden]{display:none}',
    '.aw-work[hidden],.aw-drawer[hidden],.aw-top[hidden]{display:none}',
    '隐藏样式',
)

replace_once(
    """  function renderTop() {
    if (state.view === 'welcome') {
      root.querySelector('[data-region=top]').innerHTML =
        '<div class="aw-top-left"><div class="aw-top-title"><strong>AI 工作流</strong><span>用一句话描述业务规则，我来生成流程、试跑验证并持续维护</span></div></div>' +
        '<div class="aw-top-mid"></div>' +
        '<div class="aw-top-right"><span class="aw-code">运行身份 · 周敏</span></div>';
      return;
    }""",
    """  function renderTop() {
    var topBox = root.querySelector('[data-region=top]');
    if (state.view === 'welcome') {
      topBox.innerHTML = '';
      topBox.hidden = true;
      return;
    }
    topBox.hidden = false;""",
    '欢迎页标题条',
)

SRC.write_text(text, encoding='utf-8')
print('已写入 ' + str(SRC))
