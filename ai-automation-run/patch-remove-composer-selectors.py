#!/usr/bin/env python3
"""去掉欢迎页 Composer 底栏的智能体 / 技能 / 模型三个选择器。

删除范围（只删这三个选择器独占的东西，不动其它功能）：
- 标记：分隔线 `<i class="yw-divider">`、三个 `.yw-select` 触发按钮、三个 `.yw-pop` 浮层。
- 样式：`.yw-divider`、`.yw-select*`、`.yw-avatar`、`.yw-pop*`、`.yw-opt-*`。
- 脚本：`ywAvatar` / `ywTrigger` / `ywOptions` / `ywPopHtml` / `ywOpenPop` / `ywClosePops`、
  `welcome-select` / `welcome-select-option` / `welcome-select-search` 三处事件分支、
  点击外部关闭浮层的 document 监听、Esc 里的 `ywClosePops()` 调用。
- 数据：`YW_AGENTS` / `YW_SKILLS` / `YW_MODELS` / `YW_SMARTPAL` / `YW_CARET` / `YW_PICK` /
  `YW_SEARCH` / `YW_CHECK`，以及 `state.yw` 里的 agent / skill / model / open 字段。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*COMPOSER-SELECTORS-REMOVED*/'

CSS_PREFIXES = [
    '.yw-divider{', '.yw-select{', '.yw-select:hover,', '.yw-select .yw-label{',
    '.yw-select .yw-caret{', '.yw-select[data-select=model] .yw-caret{',
    '.yw-select img,', '.yw-select .yw-skill-ico{', '.yw-avatar{',
    '.yw-pop{', '.yw-pop[data-select=model]{', '.yw-pop[hidden]{', '.yw-pop-head{',
    '.yw-pop-search{', '.yw-pop-search svg{', '.yw-pop-search input{',
    '.yw-pop-search input::placeholder{',
    '.yw-opt-row{', '.yw-opt-row:hover{', '.yw-opt-row[aria-selected=true]{',
    '.yw-opt-row img,', '.yw-opt-row .yw-opt-name{', '.yw-opt-row .yw-check{',
    '.yw-opt-row .yw-check svg{', '.yw-opt-empty{',
]

VAR_PREFIXES = [
    '  var YW_SMARTPAL = ', '  var YW_SEARCH = ', '  var YW_CHECK = ',
    '  var YW_PICK = ', '  var YW_CARET = ', '  var YW_SKILLS = ',
    '  var YW_MODELS = ',
]

FUNCTIONS = ['ywAvatar', 'ywTrigger', 'ywOptions', 'ywPopHtml', 'ywClosePops', 'ywOpenPop']

BLOCK_STARTS = [
    ('  var YW_AGENTS = [', '  ];'),
    ("    if (act === 'welcome-select-option') {", '    }'),
    ("    if (target.dataset.region === 'welcome-select-search') {", '    }'),
    ("  document.addEventListener('click', function (event) {", '  });'),
]

LINE_PREFIXES = [
    "              '<i class=\"yw-divider\" aria-hidden=\"true\"></i>' +",
    "              '<button type=\"button\" class=\"yw-select\"",
    "          ywPopHtml('agent', '智能体')",
    "    if (act === 'welcome-select') { ywOpenPop(target.dataset.select); return; }",
    '      ywClosePops();',
    "    $$('img[data-yw-agent-icon]', scope)",
]

STATE_OLD = "{ chipOffset: 0, agent: 'workflow', skill: '', model: 'default', open: '' }"
STATE_NEW = '{ chipOffset: 0 }'

lines = PAGE.read_text(encoding='utf-8').split('\n')
if any(MARK in line for line in lines):
    sys.exit('选择器移除补丁已应用，跳过')

out = []
i = 0
removed = {'css': 0, 'var': 0, 'func': 0, 'block': 0, 'line': 0}
while i < len(lines):
    line = lines[i]

    if any(line.startswith(p) for p in CSS_PREFIXES):
        removed['css'] += 1
        i += 1
        continue

    if any(line.startswith(p) for p in VAR_PREFIXES):
        removed['var'] += 1
        i += 1
        continue

    func_hit = [name for name in FUNCTIONS if line.startswith('  function ' + name + '(')]
    if func_hit:
        j = i
        while j < len(lines) and lines[j] != '  }':
            j += 1
        if j >= len(lines):
            sys.exit('函数未闭合：' + func_hit[0])
        removed['func'] += 1
        i = j + 1
        continue

    block_hit = [b for b in BLOCK_STARTS if line == b[0]]
    if block_hit:
        end = block_hit[0][1]
        j = i
        while j < len(lines) and lines[j] != end:
            j += 1
        if j >= len(lines):
            sys.exit('代码块未闭合：' + block_hit[0][0])
        removed['block'] += 1
        i = j + 1
        continue

    if any(line.startswith(p) for p in LINE_PREFIXES):
        removed['line'] += 1
        i += 1
        continue

    out.append(line)
    i += 1

text = '\n'.join(out)
if STATE_OLD not in text:
    sys.exit('未找到 state.yw 初始值')
text = text.replace(STATE_OLD, STATE_NEW, 1)

leftovers = [s for s in (
    'yw-select', 'yw-pop', 'yw-opt-', 'yw-divider', 'yw-avatar', 'ywTrigger', 'ywOptions',
    'ywPopHtml', 'ywOpenPop', 'ywClosePops', 'ywAvatar', 'welcome-select',
    'YW_AGENTS', 'YW_SKILLS', 'YW_MODELS', 'YW_SMARTPAL', 'YW_CARET', 'YW_PICK',
    'YW_SEARCH', 'YW_CHECK',
) if s in text]
if leftovers:
    sys.exit('仍有残留引用：' + ', '.join(leftovers))

# 标记写在第一条被替换掉的样式位置：插到 .yw-send 之前
anchor = '.yw-send{'
if anchor not in text:
    sys.exit('未找到 .yw-send 规则')
text = text.replace(anchor, MARK + '\n' + anchor, 1)

PAGE.write_text(text, encoding='utf-8')
print('已移除三个选择器：', removed)
