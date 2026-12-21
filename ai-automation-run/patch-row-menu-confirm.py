#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""删除二次确认面板不再套用 bip-row-action-menu，避免规范菜单项规则把确认按钮拉成整行无边框块。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*ROW-MENU-CONFIRM-FIX*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

old = """      return '<div class="aw-menu aw-row-menu bip-row-action-menu" role="menu">' +
        '<div class="aw-row-menu-confirm">"""
new = """      /*ROW-MENU-CONFIRM-FIX*/
      return '<div class="aw-menu aw-row-menu" role="menu">' +
        '<div class="aw-row-menu-confirm">"""

if text.count(old) != 1:
    print('MISS(%d)' % text.count(old))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text.replace(old, new, 1))
print('applied')
