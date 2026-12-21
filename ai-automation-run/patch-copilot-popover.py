#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""副驾顶栏浮层：点击浮层以外区域时收起（不重渲染，避免把正在点的元素摘掉）。
一次性补丁，重复执行会直接退出。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*COPILOT-POPOVER-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

OLD = """  function onClick(event) {
    var target = event.target.closest('[data-act]');
"""

NEW = """  function onClick(event) {
    var target = event.target.closest('[data-act]');
    /*COPILOT-POPOVER-APPLIED*/
    if ((state.cpInfo || state.cpHistory) && !(event.target.closest && event.target.closest('.aw-cp-head'))) {
      state.cpInfo = false;
      state.cpHistory = false;
      var cpPop = root.querySelector('.aw-cp-pop');
      if (cpPop && cpPop.parentNode) cpPop.parentNode.removeChild(cpPop);
      $$('.aw-cp-head .aw-cp-icon[aria-expanded=true]', root).forEach(function (btn) { btn.setAttribute('aria-expanded', 'false'); });
    }
"""

if text.count(OLD) != 1:
    print('MISS(got=%d): %s' % (text.count(OLD), OLD[:60]))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text.replace(OLD, NEW))
print('applied 1 replacement')
