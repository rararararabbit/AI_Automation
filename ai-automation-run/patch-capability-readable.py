#!/usr/bin/env python3
# 能力边界重排：把「陈述 + 灰框示例」的堆叠改为「条目块 + 分隔线 + 字号层级」。
import re, shutil, sys, pathlib

SRC = pathlib.Path('ai-workflow-page.src.html')
BAK = pathlib.Path('/tmp/ai-workflow-page.src.pre-cap-readable.html')
MARK = '/*CAP-READABLE-APPLIED*/'

text = SRC.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('已应用过 patch-capability-readable.py，跳过')

shutil.copyfile(SRC, BAK)

NEW_CSS = MARK + """
.yw-cap{margin:14px 0 0}
.yw-cap-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin:0 2px 8px}
.yw-cap-label{font-size:var(--wui-text-base,14px);line-height:22px;font-weight:600;color:var(--yw-text-primary)}
.yw-cap-sum{font-size:var(--wui-text-sm,13px);color:var(--yw-text-tertiary)}
.yw-cap-tip{margin-left:auto;font-size:var(--wui-text-xs,12px);color:var(--yw-text-tertiary)}
.yw-cap-body{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff;overflow:hidden}
.yw-cap-col{min-width:0;padding:12px 8px}
.yw-cap-col + .yw-cap-col{border-left:1px solid var(--yw-border-subtle)}
.yw-cap-col h4{display:flex;align-items:center;gap:6px;margin:0 0 4px;padding:0 8px;font-size:var(--wui-text-base,14px);line-height:22px;font-weight:600;color:var(--yw-text-primary)}
.yw-cap-col h4 i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.yw-cap-col h4 em{margin-left:auto;font-style:normal;font-weight:400;font-size:var(--wui-text-xs,12px);color:var(--yw-text-tertiary)}
.yw-cap-col[data-tone=success] h4 i{background:#16a34a}
.yw-cap-col[data-tone=warning] h4 i{background:#f59e0b}
.yw-cap-col[data-tone=muted] h4 i{background:var(--yw-text-disabled)}
.yw-cap-col ul{margin:0;padding:0;list-style:none}
.yw-cap-col li + li{border-top:1px solid var(--yw-border-subtle)}
.yw-cap-row{display:flex;flex-direction:column;gap:2px;width:100%;padding:8px;border:0;border-radius:8px;background:transparent;font:inherit;text-align:left;color:inherit;cursor:pointer}
.yw-cap-row:hover{background:var(--yw-bg-hover)}
.yw-cap-row:focus-visible{outline:2px solid var(--yw-focus,#2563eb);outline-offset:-2px}
.yw-cap-item{font-size:var(--wui-text-base,14px);line-height:22px;color:var(--yw-text-primary)}
.yw-cap-eg{display:flex;gap:6px;font-size:var(--wui-text-sm,13px);line-height:20px;color:var(--yw-text-secondary)}
.yw-cap-eg em{flex:none;font-style:normal;color:var(--yw-text-tertiary)}
.yw-cap-row:hover .yw-cap-eg{color:var(--yw-text-primary)}
.yw-cap-row-static{cursor:default}
.yw-cap-row-static:hover{background:transparent}
.yw-cap-row-static .yw-cap-item{color:var(--yw-text-secondary)}
.yw-cap-row-static .yw-cap-eg,.yw-cap-row-static .yw-cap-eg em{color:var(--yw-text-tertiary)}"""

OLD_CSS_START = '.yw-cap{margin:14px 0 0}'
OLD_CSS_END = '.yw-cap-eg-static:hover{border-color:var(--yw-border-subtle);background:transparent}'
i = text.find(OLD_CSS_START)
j = text.find(OLD_CSS_END)
if i < 0 or j < 0 or j < i:
    sys.exit('未找到能力边界 CSS 片段，中止')
j += len(OLD_CSS_END)
text = text[:i] + NEW_CSS + text[j:]

OLD_QUERY = '@container (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}\n@media (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}'
NEW_QUERY = ('@container (max-width:900px){.yw-cap-body{grid-template-columns:1fr}.yw-cap-col + .yw-cap-col{border-left:0;border-top:1px solid var(--yw-border-subtle)}}\n'
             '@media (max-width:900px){.yw-cap-body{grid-template-columns:1fr}.yw-cap-col + .yw-cap-col{border-left:0;border-top:1px solid var(--yw-border-subtle)}}')
if text.count(OLD_QUERY) != 1:
    sys.exit('未找到能力边界窄屏规则，中止')
text = text.replace(OLD_QUERY, NEW_QUERY)

NEW_JS = """  function ywCapabilityHtml() {
    return '<div class="yw-cap" data-region="welcome-cap">' +
      '<div class="yw-cap-head"><span class="yw-cap-label">能力边界</span>' +
        '<span class="yw-cap-sum">能直接做的、要你点头的、现在做不了的</span>' +
        '<span class="yw-cap-tip">点示例回填到输入框</span></div>' +
      '<div class="yw-cap-body">' + YW_CAPABILITY.map(function (col) {
        var rows = col.items.map(function (item) {
          var eg = '<span class="yw-cap-eg"><em>' + (item.prompt ? '例' : '✕') + '</em><span>' + esc(item.example) + '</span></span>';
          var head = '<span class="yw-cap-item">' + esc(item.text) + '</span>';
          if (!item.prompt) {
            return '<li><div class="yw-cap-row yw-cap-row-static">' + head + eg + '</div></li>';
          }
          return '<li><button type="button" class="yw-cap-row" data-act="welcome-cap-fill" data-text="' + esc(item.prompt) + '">' + head + eg + '</button></li>';
        }).join('');
        return '<div class="yw-cap-col" data-tone="' + col.tone + '"><h4><i></i>' + esc(col.title) +
          '<em>' + col.items.length + ' 类</em></h4><ul>' + rows + '</ul></div>';
      }).join('') + '</div>' +
      '</div>';
  }

"""

start = text.find('  function ywCapabilityHtml() {')
end = text.find('  function renderWelcomeCap() {')
if start < 0 or end < 0 or end < start:
    sys.exit('未找到 ywCapabilityHtml 函数，中止')
text = text[:start] + NEW_JS + text[end:]

for leftover in ['yw-cap-eg-static', 'yw-cap-col h4 em{margin-left:auto;font-style:normal;font-weight:400;color']:
    if leftover in text:
        sys.exit('残留引用未清理：' + leftover)

SRC.write_text(text, encoding='utf-8')
print('CAP_READABLE_APPLIED')
