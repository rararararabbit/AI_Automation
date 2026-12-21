#!/usr/bin/env python3
# 我的自动化列表对齐：行内列宽固定、按钮按固定槽位排布，避免每行列宽不同导致整列错位。
import pathlib, shutil, sys

SRC = pathlib.Path('ai-workflow-page.src.html')
BAK = pathlib.Path('/tmp/ai-workflow-page.src.pre-row-align.html')
MARK = '/*ROW-ALIGN-APPLIED*/'

text = SRC.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('已应用过 patch-row-align.py，跳过')
shutil.copyfile(SRC, BAK)

OLD_ROW = ('.aw-row{display:grid;grid-template-columns:28px 40px minmax(180px,1fr) 140px 124px 110px auto;'
           'align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--yw-border-subtle);cursor:pointer}')
NEW_ROW = ('.aw-row{display:grid;grid-template-columns:24px 40px minmax(200px,1fr) 132px 96px 96px 310px;'
           'align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--yw-border-subtle);cursor:pointer}')
if text.count(OLD_ROW) != 1:
    sys.exit('未找到 .aw-row 规则，中止')
text = text.replace(OLD_ROW, NEW_ROW)

OLD_ACTIONS = '.aw-row-actions{display:flex;gap:8px;justify-content:flex-end}'
NEW_ACTIONS = (MARK + '\n'
               '.aw-row-actions{display:grid;grid-template-columns:102px 76px 76px 32px;gap:8px;align-items:center;justify-content:start}\n'
               '.aw-row-actions .bip-button{width:100%;justify-content:center}\n'
               '.aw-row-actions .aw-more-btn{grid-column:4}')
if text.count(OLD_ACTIONS) != 1:
    sys.exit('未找到 .aw-row-actions 规则，中止')
text = text.replace(OLD_ACTIONS, NEW_ACTIONS)

OLD_NARROW = ('.aw-row{grid-template-columns:28px 40px minmax(0,1fr) auto;row-gap:8px}\n'
              '  .aw-row-cell{display:none}\n'
              '  .aw-row-actions{grid-column:2 / 5;justify-content:flex-start}')
NEW_NARROW = ('.aw-row{grid-template-columns:24px 40px minmax(0,1fr) auto;row-gap:8px}\n'
              '  .aw-row-cell{display:none}\n'
              '  .aw-row-actions{grid-column:2 / 5;grid-template-columns:repeat(3,minmax(0,1fr)) 32px}')
if text.count(OLD_NARROW) != 2:
    sys.exit('窄屏规则数量不符（应为 2 处），中止')
text = text.replace(OLD_NARROW, NEW_NARROW)

SRC.write_text(text, encoding='utf-8')
print('ROW_ALIGN_APPLIED')
