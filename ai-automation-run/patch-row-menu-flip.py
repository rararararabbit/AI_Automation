#!/usr/bin/env python3
"""行内「···」菜单：视口下方空间不足时向上翻转，并夹紧在视口内。"""
import io, sys

SRC = "ai-workflow-page.src.html"
MARK = "/*ROW-MENU-FLIP-APPLIED*/"

OLD = """    if (button && menu) {
      var rect = button.getBoundingClientRect();
      var hostRect = host.getBoundingClientRect();
      menu.style.top = (rect.bottom - hostRect.top + 4) + 'px';
      menu.style.right = (hostRect.right - rect.right) + 'px';
    }
"""

NEW = """    if (button && menu) {
      /*ROW-MENU-FLIP-APPLIED*/
      var rect = button.getBoundingClientRect();
      var hostRect = host.getBoundingClientRect();
      var vh = window.innerHeight || document.documentElement.clientHeight;
      var gap = 4, edge = 8;
      var menuH = menu.offsetHeight;
      var roomBelow = vh - rect.bottom - gap - edge;
      var roomAbove = rect.top - gap - edge;
      var top = (menuH <= roomBelow || roomBelow >= roomAbove)
        ? rect.bottom - hostRect.top + gap
        : rect.top - hostRect.top - gap - menuH;
      var topInView = top + hostRect.top;
      if (topInView + menuH > vh - edge) { top -= (topInView + menuH) - (vh - edge); }
      else if (topInView < edge) { top += edge - topInView; }
      menu.style.top = Math.round(top) + 'px';
      menu.style.right = (hostRect.right - rect.right) + 'px';
    }
"""

text = io.open(SRC, encoding="utf-8").read()
if MARK in text:
    sys.exit("already applied")
if OLD not in text:
    sys.exit("anchor not found")
io.open(SRC, "w", encoding="utf-8").write(text.replace(OLD, NEW, 1))
print("ROW_MENU_FLIP_APPLIED")
