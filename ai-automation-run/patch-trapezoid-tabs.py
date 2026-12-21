#!/usr/bin/env python3
"""把欢迎页页签改成 tinper Tabs 的 type="trapezoid" 样式。

真源：references/design-draft-generator/Tinper-UI-Kit/references/wui-tabs/api.md
     packs/bip-web/runtime/bip-tailwind/vendor/tinper-query/tinper-next.css（.wui-tabs-trapezoid）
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


if 'wui-tabs-trapezoid' in text:
    sys.exit('trapezoid 补丁已应用，无需重复执行')

# ---------------------------------------------------------------- 1. 样式
replace_once(
    '.aw-tabs{display:flex;flex:1 1 auto;flex-direction:column;min-height:100%}\n'
    '.aw-tablist{position:sticky;top:0;z-index:6;display:flex;flex:0 0 auto;align-items:center;'
    'padding:0 24px;background:var(--yd-surface,#fff);'
    'border-bottom:1px solid var(--yw-border-subtle,#e8eaed)}',
    '.aw-welcome-tabs{display:flex;flex:1 1 auto;flex-direction:column;min-height:100%}\n'
    '.aw-welcome-tabs .wui-tabs-bar{position:sticky;top:0;z-index:6;flex:0 0 auto;'
    'background:#eff6ff;border:0;padding-top:6px}\n'
    '.aw-welcome-tabs .wui-tabs-nav-container{box-sizing:border-box;position:relative;'
    'background:#eff6ff;font-size:12px;line-height:1.5;outline:none;overflow:hidden;white-space:nowrap}\n'
    '.aw-welcome-tabs .wui-tabs-nav-wrap{overflow:hidden;padding-left:10px}\n'
    '.aw-welcome-tabs .wui-tabs-nav{display:flex;align-items:flex-start;margin:0;padding:0;list-style:none}\n'
    '.aw-welcome-tabs .wui-tabs-tab{box-sizing:border-box;position:relative;display:block;min-width:56px;'
    'margin-right:0;padding:0;color:var(--wui-tabs-color-text-trapezoid,#111827);'
    'font-size:var(--wui-tabs-font-size-trapezoid,12px);'
    'font-weight:var(--wui-tabs-font-weight-trapezoid,600);line-height:1;text-align:center;'
    'white-space:nowrap;cursor:pointer;z-index:1}\n'
    '.aw-welcome-tabs .wui-tabs-tab-item{position:relative;margin:0 6px 6px;padding:8px 10px}\n'
    '.aw-welcome-tabs .wui-tabs-tab-item:before{content:"";position:absolute;top:4px;left:-6px;'
    'width:var(--wui-tabs-border-width-card-tabs,1px);height:20px;'
    'background:var(--wui-tabs-color-border-card-tabs,#e5e7eb)}\n'
    '.aw-welcome-tabs .wui-tabs-tab:hover .wui-tabs-tab-item{'
    'background:var(--wui-tabs-color-bg-trapezoid-tabs-hover,#dbeafe);border-radius:6px;'
    'color:var(--wui-tabs-color-text-trapezoid-hover,#374151)}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true]{z-index:10;'
    'background:var(--wui-tabs-color-bg-trapezoid-tabs-selected,#fff);'
    'border-top-left-radius:var(--wui-tabs-border-radius-fill,8px);'
    'border-top-right-radius:var(--wui-tabs-border-radius-fill,8px);'
    'box-shadow:inset 0 2px 0 #d1d5db;'
    'color:var(--wui-tabs-color-text-trapezoid-selected,#4b5563);'
    'font-weight:var(--wui-tabs-font-weight-trapezoid-selected,600)}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true]:before{content:"";position:absolute;bottom:0;'
    'left:-10px;width:10px;height:10px;background:radial-gradient(20px at left top,transparent 50%,#fff 0)}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true]:after{content:"";position:absolute;bottom:0;'
    'right:-10px;width:10px;height:10px;z-index:10;'
    'background:radial-gradient(20px at right top,transparent 50%,#fff 0)}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true]:hover .wui-tabs-tab-item{background:unset}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true] .wui-tabs-tab-item:before{display:none}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-selected=true]+.wui-tabs-tab .wui-tabs-tab-item:before{display:none}\n'
    '.aw-welcome-tabs .wui-tabs-tab:first-child .wui-tabs-tab-item:before{display:none}\n'
    '.aw-welcome-tabs .wui-tabs-tab[aria-disabled=true]{color:var(--wui-base-text-color-disabled,#9ca3af);'
    'cursor:not-allowed}',
    '页签样式',
)

# ---------------------------------------------------------------- 2. 页签按钮
replace_once(
    """  function welcomeTabButton(key, label) {
    return '<button type="button" id="aw-tab-' + key + '" role="tab" class="yd-tab" data-action="tab" data-keydown="tab-key" data-tab="' + key + '" aria-controls="aw-panel-' + key + '">' + esc(label) + '</button>';
  }""",
    """  function welcomeTabButton(key, label) {
    return '<div id="aw-tab-' + key + '" role="tab" class="wui-tabs-tab" data-action="tab" data-keydown="tab-key" data-tab="' + key + '" aria-controls="aw-panel-' + key + '"><div class="wui-tabs-tab-item">' + esc(label) + '</div></div>';
  }""",
    '页签按钮',
)

# ---------------------------------------------------------------- 3. 页签栏结构
replace_once(
    """      '<div class="aw-tabs" data-ui="tabs" data-active="' + tab + '">' +
        '<div class="aw-tablist" role="tablist" aria-label="AI 工作流">' +
          welcomeTabButton('tasks', '自动化任务') + welcomeTabButton('runs', '运行记录') +
        '</div>' +""",
    """      '<div class="aw-welcome-tabs wui-tabs wui-tabs-trapezoid" data-ui="tabs" data-active="' + tab + '">' +
        '<div class="wui-tabs-bar wui-tabs-trapezoid-bar" role="tablist" aria-label="AI 工作流">' +
          '<div class="wui-tabs-nav-container"><div class="wui-tabs-nav-wrap"><div class="wui-tabs-nav">' +
            welcomeTabButton('tasks', '自动化任务') + welcomeTabButton('runs', '运行记录') +
          '</div></div></div>' +
        '</div>' +""",
    '页签栏结构',
)

SRC.write_text(text, encoding='utf-8')
print('已写入 ' + str(SRC))
